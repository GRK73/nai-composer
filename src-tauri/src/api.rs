//! NovelAI 이미지 API 요청 빌드·전송·응답 해제.
//!
//! 요청 본문은 프런트엔드 조립 엔진이 만든 JSON(이미지는 base64로 본문 안에)을 받는다.
//! 여기서 웹 클라이언트와 같은 multipart 형태로 바꾼다:
//!   - 이미지 필드 → 캐시 키(HMAC-SHA256) + 별도 파트(`image`, `mask`, `director_ref_N`)
//!   - 이미 보낸 이미지는 캐시 키만 보냄, 서버가 INVALID_CACHE_KEYS(400)면 원본 재전송
//!   - 본문 JSON → `request` 파트
//!
//! 파트 이름·캐시 키 규칙 출처: caru-ini/novelai-sdk (MIT) `src/novelai/_api/client.py`
//! (`multipart_files`, `cache_images`, `invalid_cache_keys`). 코드는 Rust로 새로 작성.

use base64::Engine;
use hmac::{KeyInit, Mac};
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::HashSet;
use std::io::{Cursor, Read};
use std::sync::Mutex;
use std::time::Duration;

pub const IMAGE_HOST: &str = "https://image.novelai.net";

/// 이 앱이 보낼 수 있는 모델 (V5 Full 전용, 명세 0장).
pub const ALLOWED_MODELS: [&str; 2] = ["nai-diffusion-5-full", "nai-diffusion-5-full-inpainting"];

type HmacSha256 = hmac::Hmac<sha2::Sha256>;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("요청 오류(400): {0}")]
    BadRequest(String),
    #[error("토큰이 거부됐습니다(401). 설정에서 토큰을 다시 넣어 주세요.")]
    Unauthorized,
    #[error("Anlas 부족 또는 구독 필요(402). 큐를 멈췄습니다.")]
    PaymentRequired,
    #[error("요청이 몰렸습니다({status}): {body}")]
    Retryable { status: u16, body: String },
    #[error("네트워크 오류: {0}")]
    Network(String),
    #[error("응답을 읽지 못했습니다: {0}")]
    BadResponse(String),
    #[error("{0}")]
    Rejected(String),
}

impl ApiError {
    pub fn is_retryable(&self) -> bool {
        matches!(self, ApiError::Retryable { .. } | ApiError::Network(_))
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct GeneratedImage {
    pub bytes_len: usize,
    /// 응답에 실제로 들어 있던 형식 ("png" | "webp")
    pub format: String,
    #[serde(skip)]
    pub bytes: Vec<u8>,
}

/// 본문 안 이미지에 캐시 키를 붙이고 이미 보낸 이미지는 키만 남긴다.
pub struct ImageCache {
    secret: [u8; 32],
    sent: Mutex<HashSet<String>>,
}

impl Default for ImageCache {
    fn default() -> Self {
        Self { secret: rand::random(), sent: Mutex::new(HashSet::new()) }
    }
}

impl ImageCache {
    fn key(&self, data: &str) -> String {
        let mut mac = HmacSha256::new_from_slice(&self.secret).expect("HMAC 키 길이");
        mac.update(data.as_bytes());
        hex::encode(mac.finalize().into_bytes())
    }

    /// 반환: (이미 서버에 있다고 보는가, 키)
    fn mark(&self, data: &str, new_keys: &mut Vec<String>) -> (bool, String) {
        let k = self.key(data);
        let mut sent = self.sent.lock().unwrap();
        if sent.contains(&k) {
            (true, k)
        } else {
            sent.insert(k.clone());
            new_keys.push(k.clone());
            (false, k)
        }
    }

    pub fn forget(&self, keys: &[String]) {
        let mut sent = self.sent.lock().unwrap();
        for k in keys {
            sent.remove(k);
        }
    }

    /// `parameters` 안의 이미지 필드를 캐시 형태로 바꾼다. 반환: 이번에 처음 보낸 키.
    pub fn apply(&self, parameters: &mut Map<String, Value>) -> Vec<String> {
        let mut new_keys = Vec::new();
        for field in ["image", "mask", "reference_image"] {
            let Some(data) = parameters.get(field).and_then(Value::as_str).map(str::to_owned) else {
                continue;
            };
            if data.is_empty() {
                continue;
            }
            let (cached, k) = self.mark(&data, &mut new_keys);
            parameters.insert(format!("{field}_cache_secret_key"), Value::String(k));
            if cached {
                parameters.remove(field);
            }
        }
        for field in ["reference_image_multiple", "director_reference_images"] {
            let Some(images) = parameters.get(field).and_then(Value::as_array).cloned() else {
                continue;
            };
            let entries: Vec<Value> = images
                .iter()
                .filter_map(Value::as_str)
                .map(|data| {
                    let (cached, k) = self.mark(data, &mut new_keys);
                    let mut e = Map::new();
                    e.insert("cache_secret_key".into(), Value::String(k));
                    if !cached {
                        e.insert("data".into(), Value::String(data.to_owned()));
                    }
                    Value::Object(e)
                })
                .collect();
            parameters.insert(format!("{field}_cached"), Value::Array(entries));
            parameters.remove(field);
        }
        new_keys
    }
}

/// multipart 파트 하나 (이름, 바이트, MIME)
pub struct Part {
    pub name: String,
    pub bytes: Vec<u8>,
    pub mime: &'static str,
}

/// 본문(이미지가 base64로 든 JSON)을 파트 목록으로 바꾼다. 본문은 그 자리에서 파트 이름으로 바뀐다.
pub fn to_parts(mut body: Value) -> Result<Vec<Part>, ApiError> {
    let mut parts: Vec<Part> = Vec::new();
    let mut by_data: Vec<(String, String)> = Vec::new(); // (base64, 파트 이름)

    let mut attach = |data: &str, name: String, parts: &mut Vec<Part>| -> Result<String, ApiError> {
        if let Some((_, n)) = by_data.iter().find(|(d, _)| d == data) {
            return Ok(n.clone());
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data)
            .map_err(|e| ApiError::Rejected(format!("이미지 base64 해석 실패({name}): {e}")))?;
        parts.push(Part { name: name.clone(), bytes, mime: "image/png" });
        by_data.push((data.to_owned(), name.clone()));
        Ok(name)
    };

    let obj = body.as_object_mut().ok_or_else(|| ApiError::Rejected("요청 본문이 객체가 아닙니다".into()))?;
    for field in ["image", "mask"] {
        if let Some(data) = obj.get(field).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_owned) {
            let n = attach(&data, field.to_string(), &mut parts)?;
            obj.insert(field.into(), Value::String(n));
        }
    }
    if let Some(params) = obj.get_mut("parameters").and_then(Value::as_object_mut) {
        for field in ["image", "mask", "reference_image"] {
            if let Some(data) = params.get(field).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_owned) {
                let n = attach(&data, field.to_string(), &mut parts)?;
                params.insert(field.into(), Value::String(n));
            }
        }
        for (field, prefix) in [
            ("reference_image_multiple_cached", "ref_multiple"),
            ("director_reference_images_cached", "director_ref"),
        ] {
            if let Some(entries) = params.get_mut(field).and_then(Value::as_array_mut) {
                for (i, entry) in entries.iter_mut().enumerate() {
                    if let Some(e) = entry.as_object_mut() {
                        if let Some(data) = e.get("data").and_then(Value::as_str).map(str::to_owned) {
                            let n = attach(&data, format!("{prefix}_{i}"), &mut parts)?;
                            e.insert("data".into(), Value::String(n));
                        }
                    }
                }
            }
        }
    }
    let json = serde_json::to_vec(&body).map_err(|e| ApiError::Rejected(e.to_string()))?;
    parts.push(Part { name: "request".into(), bytes: json, mime: "application/json" });
    Ok(parts)
}

/// 앱 정책 검사: V5 Full 계열, 한 번에 1장.
pub fn validate_body(body: &Value) -> Result<(), ApiError> {
    let model = body.get("model").and_then(Value::as_str).unwrap_or_default();
    if !ALLOWED_MODELS.contains(&model) {
        return Err(ApiError::Rejected(format!("이 앱은 V5 Full만 보냅니다. 받은 모델: {model:?}")));
    }
    let action = body.get("action").and_then(Value::as_str).unwrap_or_default();
    match (action, model) {
        ("generate", "nai-diffusion-5-full") | ("infill", "nai-diffusion-5-full-inpainting") => {}
        _ => return Err(ApiError::Rejected(format!("action {action:?}와 모델 {model:?} 조합을 보낼 수 없습니다"))),
    }
    let params = body.get("parameters").and_then(Value::as_object)
        .ok_or_else(|| ApiError::Rejected("parameters가 없습니다".into()))?;
    let n = params.get("n_samples").and_then(Value::as_u64).unwrap_or(1);
    if n != 1 {
        return Err(ApiError::Rejected("한 요청에 1장만 보냅니다 (n_samples = 1)".into()));
    }
    if action == "infill" && params.contains_key("director_reference_images") {
        return Err(ApiError::Rejected("V5 인페인트에는 레퍼런스를 함께 보낼 수 없습니다".into()));
    }
    Ok(())
}

fn short(text: &str) -> String {
    let t = text.trim();
    if t.starts_with('<') {
        return "서버가 HTML 오류 페이지를 돌려줬습니다 (Cloudflare 등)".into();
    }
    let mut s: String = t.chars().take(400).collect();
    if t.chars().count() > 400 {
        s.push('…');
    }
    s
}

/// 400 응답이 캐시 키 만료 때문이면 그 키 목록.
pub fn invalid_cache_keys(body: &str) -> Option<Vec<String>> {
    let v: Value = serde_json::from_str(body).ok()?;
    if v.get("message")?.as_str()? != "INVALID_CACHE_KEYS" {
        return None;
    }
    Some(
        v.get("details")
            .and_then(|d| d.get("invalidKeys"))
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_str).map(str::to_owned).collect())
            .unwrap_or_default(),
    )
}

fn classify(status: u16, body: &str) -> ApiError {
    match status {
        400 => ApiError::BadRequest(short(body)),
        401 => ApiError::Unauthorized,
        402 => ApiError::PaymentRequired,
        409 | 429 | 500..=599 => ApiError::Retryable { status, body: short(body) },
        _ => ApiError::BadResponse(format!("HTTP {status}: {}", short(body))),
    }
}

/// zip(또는 이미지 그대로) 응답에서 첫 이미지를 꺼낸다.
pub fn extract_image(bytes: &[u8]) -> Result<GeneratedImage, ApiError> {
    fn sniff(b: &[u8]) -> Option<&'static str> {
        if b.starts_with(&[0x89, b'P', b'N', b'G']) {
            Some("png")
        } else if b.len() > 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" {
            Some("webp")
        } else {
            None
        }
    }
    if let Some(fmt) = sniff(bytes) {
        return Ok(GeneratedImage { bytes_len: bytes.len(), format: fmt.into(), bytes: bytes.to_vec() });
    }
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes))
        .map_err(|e| ApiError::BadResponse(format!("zip 해제 실패: {e}")))?;
    for i in 0..zip.len() {
        let mut f = zip.by_index(i).map_err(|e| ApiError::BadResponse(e.to_string()))?;
        let mut buf = Vec::new();
        f.read_to_end(&mut buf).map_err(|e| ApiError::BadResponse(e.to_string()))?;
        if let Some(fmt) = sniff(&buf) {
            return Ok(GeneratedImage { bytes_len: buf.len(), format: fmt.into(), bytes: buf });
        }
    }
    Err(ApiError::BadResponse("zip 안에 이미지가 없습니다".into()))
}

pub struct NaiClient {
    http: reqwest::Client,
    pub cache: ImageCache,
}

impl Default for NaiClient {
    fn default() -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(300))
            .connect_timeout(Duration::from_secs(20))
            .build()
            .expect("HTTP 클라이언트");
        Self { http, cache: ImageCache::default() }
    }
}

/// 한 번의 전송 결과. 캐시 키 만료면 재전송이 필요하다는 표시를 따로 돌려준다.
pub enum SendOutcome {
    Image(GeneratedImage),
    StaleCache(Vec<String>),
}

impl NaiClient {
    /// 생성 요청 1회. 재시도·대기는 큐와 문(gate)이 맡는다.
    pub async fn generate_once(&self, token: &str, body: &Value) -> Result<SendOutcome, ApiError> {
        validate_body(body)?;
        let mut sent = body.clone();
        let new_keys = match sent.get_mut("parameters").and_then(Value::as_object_mut) {
            Some(p) => self.cache.apply(p),
            None => Vec::new(),
        };
        let parts = to_parts(sent)?;
        let mut form = reqwest::multipart::Form::new();
        for p in parts {
            let part = reqwest::multipart::Part::bytes(p.bytes)
                .file_name("blob")
                .mime_str(p.mime)
                .map_err(|e| ApiError::Rejected(e.to_string()))?;
            form = form.part(p.name, part);
        }
        let res = self
            .http
            .post(format!("{IMAGE_HOST}/ai/generate-image"))
            .bearer_auth(token)
            .multipart(form)
            .send()
            .await;
        let res = match res {
            Ok(r) => r,
            Err(e) => {
                // 실패한 요청에서 처음 보낸 이미지는 서버에 없다고 본다
                self.cache.forget(&new_keys);
                return Err(ApiError::Network(e.to_string()));
            }
        };
        let status = res.status().as_u16();
        let bytes = res.bytes().await.map_err(|e| ApiError::Network(e.to_string()))?;
        if status == 200 || status == 201 {
            return extract_image(&bytes).map(SendOutcome::Image);
        }
        self.cache.forget(&new_keys);
        let text = String::from_utf8_lossy(&bytes).to_string();
        if status == 400 {
            if let Some(stale) = invalid_cache_keys(&text) {
                self.cache.forget(&stale);
                return Ok(SendOutcome::StaleCache(stale));
            }
        }
        Err(classify(status, &text))
    }

    /// `GET /user/subscription` 원본 JSON (토큰 같은 비밀은 들어 있지 않다).
    pub async fn subscription(&self, token: &str) -> Result<Value, ApiError> {
        let res = self
            .http
            .get(format!("{IMAGE_HOST}/user/subscription"))
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| ApiError::Network(e.to_string()))?;
        let status = res.status().as_u16();
        let text = res.text().await.map_err(|e| ApiError::Network(e.to_string()))?;
        if status != 200 {
            return Err(classify(status, &text));
        }
        serde_json::from_str(&text).map_err(|e| ApiError::BadResponse(e.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn b64(bytes: &[u8]) -> String {
        base64::engine::general_purpose::STANDARD.encode(bytes)
    }

    #[test]
    fn rejects_other_models_and_multi_samples() {
        let ok = json!({"action":"generate","model":"nai-diffusion-5-full","parameters":{"n_samples":1}});
        assert!(validate_body(&ok).is_ok());
        let v45 = json!({"action":"generate","model":"nai-diffusion-4-5-full","parameters":{}});
        assert!(validate_body(&v45).is_err());
        let many = json!({"action":"generate","model":"nai-diffusion-5-full","parameters":{"n_samples":4}});
        assert!(validate_body(&many).is_err());
        let infill_ref = json!({"action":"infill","model":"nai-diffusion-5-full-inpainting",
            "parameters":{"director_reference_images":["x"]}});
        assert!(validate_body(&infill_ref).is_err());
    }

    #[test]
    fn cache_sends_image_once_then_key_only() {
        let cache = ImageCache::default();
        let img = b64(b"\x89PNGfake");
        let mut p1 = json!({"director_reference_images":[img.clone()]}).as_object().unwrap().clone();
        let new1 = cache.apply(&mut p1);
        assert_eq!(new1.len(), 1);
        let e1 = &p1["director_reference_images_cached"][0];
        assert!(e1.get("data").is_some());
        assert!(p1.get("director_reference_images").is_none());

        let mut p2 = json!({"director_reference_images":[img]}).as_object().unwrap().clone();
        let new2 = cache.apply(&mut p2);
        assert!(new2.is_empty());
        let e2 = &p2["director_reference_images_cached"][0];
        assert!(e2.get("data").is_none());
        assert_eq!(e1["cache_secret_key"], e2["cache_secret_key"]);

        cache.forget(&new1);
        let mut p3 = json!({"director_reference_images":[b64(b"\x89PNGfake")]}).as_object().unwrap().clone();
        assert_eq!(cache.apply(&mut p3).len(), 1, "잊은 키는 원본을 다시 보냄");
    }

    #[test]
    fn parts_use_web_client_names() {
        let img = b64(b"\x89PNGref");
        let body = json!({"action":"generate","model":"nai-diffusion-5-full","input":"x",
            "parameters":{"director_reference_images_cached":[{"cache_secret_key":"k","data":img}]}});
        let parts = to_parts(body).unwrap();
        let names: Vec<_> = parts.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, vec!["director_ref_0", "request"]);
        let req: Value = serde_json::from_slice(&parts[1].bytes).unwrap();
        assert_eq!(req["parameters"]["director_reference_images_cached"][0]["data"], "director_ref_0");
    }

    #[test]
    fn detects_stale_cache_error() {
        let body = r#"{"statusCode":400,"message":"INVALID_CACHE_KEYS","details":{"invalidKeys":["a","b"]}}"#;
        assert_eq!(invalid_cache_keys(body), Some(vec!["a".into(), "b".into()]));
        assert_eq!(invalid_cache_keys(r#"{"message":"bad"}"#), None);
    }

    #[test]
    fn classifies_status_codes() {
        assert!(matches!(classify(402, ""), ApiError::PaymentRequired));
        assert!(classify(429, "").is_retryable());
        assert!(classify(503, "").is_retryable());
        assert!(!classify(400, "x").is_retryable());
        assert!(short("<html>cf</html>").contains("HTML"));
    }

    #[test]
    fn extracts_png_from_zip() {
        use std::io::Write;
        let mut buf = Vec::new();
        {
            let mut w = zip::ZipWriter::new(Cursor::new(&mut buf));
            w.start_file::<_, ()>("image_0.png", zip::write::FileOptions::default()).unwrap();
            w.write_all(&[0x89, b'P', b'N', b'G', 1, 2, 3]).unwrap();
            w.finish().unwrap();
        }
        let img = extract_image(&buf).unwrap();
        assert_eq!(img.format, "png");
        assert_eq!(img.bytes_len, 7);
    }
}
