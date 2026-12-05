//! 앱이 관리하는 불변 레퍼런스 PNG. 큐에는 식별자만 보관하고 실행할 때 첨부한다.

use crate::api::ApiError;
use crate::error::{AppError, AppResult};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

pub const MAX_REFERENCES: usize = 16;
const MAX_PNG_BYTES: usize = 6 * 1024 * 1024;
const MAX_GENERATED_BYTES: usize = 24 * 1024 * 1024;

fn validate_png(bytes: &[u8]) -> AppResult<()> {
    if bytes.len() < 33 || bytes.len() > MAX_PNG_BYTES || !bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR") {
        return Err(AppError::InvalidInput("레퍼런스 PNG를 읽지 못했습니다.".into()));
    }
    let width = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
    let height = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
    let long = width.max(height);
    let short = width.min(height);
    if !(1024..=4096).contains(&long) || long % 64 != 0
        || short != (1024 * 1024 / long / 64) * 64
    {
        return Err(AppError::InvalidInput("레퍼런스 PNG의 V5 버킷 크기가 올바르지 않습니다.".into()));
    }
    Ok(())
}

fn asset_path(data_dir: &Path, asset: &str) -> AppResult<PathBuf> {
    if asset.len() != 64 || !asset.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)) {
        return Err(AppError::InvalidInput("잘못된 레퍼런스 이미지 식별자입니다.".into()));
    }
    Ok(data_dir.join("references").join(format!("{asset}.png")))
}

fn read_under(root: &Path, path: &Path) -> AppResult<PathBuf> {
    let canonical = path.canonicalize()?;
    if !canonical.starts_with(root.canonicalize()?) || !canonical.is_file() {
        return Err(AppError::InvalidInput("앱 이미지 폴더 안의 파일만 열 수 있습니다.".into()));
    }
    Ok(canonical)
}

pub fn path(data_dir: &Path, asset: &str) -> AppResult<PathBuf> {
    let file = asset_path(data_dir, asset)?;
    read_under(&data_dir.join("references"), &file)?;
    Ok(file)
}

fn read_limited(path: &Path, limit: usize) -> AppResult<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path)?.take((limit + 1) as u64).read_to_end(&mut bytes)?;
    if bytes.len() > limit {
        return Err(AppError::InvalidInput("이미지의 파일 크기 상한을 넘었습니다.".into()));
    }
    Ok(bytes)
}

pub fn save(data_dir: &Path, png: &str) -> AppResult<String> {
    if png.len() > MAX_PNG_BYTES.div_ceil(3) * 4 {
        return Err(AppError::InvalidInput("레퍼런스 PNG의 파일 크기 상한을 넘었습니다.".into()));
    }
    let bytes = STANDARD.decode(png).map_err(|_| AppError::InvalidInput("레퍼런스 PNG 인코딩 오류".into()))?;
    validate_png(&bytes)?;
    let asset = hex::encode(Sha256::digest(&bytes));
    let target = asset_path(data_dir, &asset)?;
    if target.is_file() {
        path(data_dir, &asset)?;
        return Ok(asset);
    }
    let dir = target.parent().unwrap();
    fs::create_dir_all(dir)?;
    let temp = dir.join(format!(".{}-{:016x}.tmp", asset, rand::random::<u64>()));
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&temp)?;
    let written = file.write_all(&bytes).and_then(|_| file.sync_all());
    drop(file);
    let result = written.and_then(|_| fs::rename(&temp, &target));
    if let Err(error) = result {
        let _ = fs::remove_file(&temp);
        if !target.is_file() {
            return Err(error.into());
        }
        path(data_dir, &asset)?;
    }
    Ok(asset)
}

pub fn generated_data(data_dir: &Path, file: &Path) -> AppResult<String> {
    let file = read_under(&data_dir.join("images"), file)?;
    if !matches!(file.extension().and_then(|ext| ext.to_str()), Some("png" | "webp")) {
        return Err(AppError::InvalidInput("생성된 PNG 또는 WebP를 선택해 주세요.".into()));
    }
    Ok(STANDARD.encode(read_limited(&file, MAX_GENERATED_BYTES)?))
}

pub fn validate_job(body: &Value, assets: &[String]) -> Result<(), ApiError> {
    if assets.is_empty() {
        return Ok(());
    }
    if body["action"] != "generate" || assets.len() > MAX_REFERENCES {
        return Err(ApiError::Rejected("V5 생성은 레퍼런스를 최대 16장까지 받습니다.".into()));
    }
    let params = &body["parameters"];
    if params.get("director_reference_images").is_some() || params.get("director_reference_images_cached").is_some()
        || ["director_reference_descriptions", "director_reference_strength_values", "director_reference_secondary_strength_values", "director_reference_information_extracted"]
            .iter().any(|key| params[key].as_array().map(Vec::len) != Some(assets.len()))
    {
        return Err(ApiError::Rejected("레퍼런스 이미지와 설명 배열이 일치하지 않습니다.".into()));
    }
    if params["director_reference_strength_values"].as_array().is_some_and(|values| {
        values.iter().any(|value| !value.as_f64().is_some_and(|strength| (0.0..=5.0).contains(&strength)))
    }) {
        return Err(ApiError::Rejected("레퍼런스 강도는 0에서 5 사이여야 합니다.".into()));
    }
    Ok(())
}

pub fn attach(data_dir: &Path, body: &mut Value, assets: &[String]) -> AppResult<()> {
    if assets.is_empty() {
        return Ok(());
    }
    let mut images = Vec::with_capacity(assets.len());
    for asset in assets {
        let bytes = read_limited(&path(data_dir, asset)?, MAX_PNG_BYTES)?;
        validate_png(&bytes)?;
        if hex::encode(Sha256::digest(&bytes)) != *asset {
            return Err(AppError::InvalidInput("저장된 레퍼런스가 변경되었습니다. 이미지를 다시 가져와 주세요.".into()));
        }
        images.push(Value::String(STANDARD.encode(bytes)));
    }
    body["parameters"]["director_reference_images"] = Value::Array(images);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_album_counts_and_blocks_inpainting() {
        let body = json!({"action":"generate","parameters":{
            "director_reference_descriptions":[{"caption":{"base_caption":"character"}}],
            "director_reference_strength_values":[1],
            "director_reference_secondary_strength_values":[0],
            "director_reference_information_extracted":[1]
        }});
        assert!(validate_job(&body, &["asset".into()]).is_ok());
        assert!(validate_job(&body, &["asset".into(), "extra".into()]).is_err());
        let mut inpaint = body;
        inpaint["action"] = json!("infill");
        assert!(validate_job(&inpaint, &["asset".into()]).is_err());
    }

    #[test]
    fn loads_a_stable_bucket_asset_from_the_managed_directory() {
        let root = std::env::temp_dir().join(format!("nai-composer-ref-test-{:016x}", rand::random::<u64>()));
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.extend(832_u32.to_be_bytes());
        png.extend(1216_u32.to_be_bytes());
        png.extend([8, 6, 0, 0, 0, 0, 0, 0, 0]);
        let encoded = STANDARD.encode(png);
        let asset = save(&root, &encoded).unwrap();
        assert_eq!(save(&root, &encoded).unwrap(), asset);
        assert!(path(&root, "..\\other.png").is_err());
        let mut body = json!({"parameters": {}});
        attach(&root, &mut body, &[asset.clone()]).unwrap();
        assert_eq!(body["parameters"]["director_reference_images"][0], encoded);
        fs::remove_file(path(&root, &asset).unwrap()).unwrap();
        fs::remove_dir(root.join("references")).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
