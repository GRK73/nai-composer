//! 결과 이미지 저장: <앱 데이터 폴더>/images/<yyyy-mm-dd>/<id>.<png|webp> (명세 3.7)

use crate::api::GeneratedImage;
use crate::error::{AppError, AppResult};
use std::path::{Path, PathBuf};

/// 작업 id는 파일 이름이 되므로 안전한 문자만 허용한다.
pub fn safe_id(id: &str) -> AppResult<&str> {
    let ok = !id.is_empty()
        && id.len() <= 80
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok {
        Ok(id)
    } else {
        Err(AppError::InvalidInput(format!("작업 id 형식이 잘못됐습니다: {id:?}")))
    }
}

pub fn image_path(data_dir: &Path, date: &str, id: &str, format: &str) -> AppResult<PathBuf> {
    let id = safe_id(id)?;
    let ext = match format {
        "png" | "webp" => format,
        other => return Err(AppError::InvalidInput(format!("모르는 이미지 형식: {other}"))),
    };
    Ok(data_dir.join("images").join(date).join(format!("{id}.{ext}")))
}

pub fn save_image(data_dir: &Path, id: &str, img: &GeneratedImage) -> AppResult<PathBuf> {
    let date = chrono::Local::now().format("%Y-%m-%d").to_string();
    let path = image_path(data_dir, &date, id, &img.format)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    // 같은 id가 이미 있으면 덮어쓰지 않는다
    if path.exists() {
        return Err(AppError::Io(format!("이미 같은 이름의 파일이 있습니다: {}", path.display())));
    }
    std::fs::write(&path, &img.bytes)?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_dated_path() {
        let p = image_path(Path::new("/data"), "2026-11-25", "job_01", "png").unwrap();
        assert!(p.ends_with("images/2026-11-25/job_01.png"));
    }

    #[test]
    fn rejects_path_tricks() {
        assert!(image_path(Path::new("/d"), "x", "../evil", "png").is_err());
        assert!(image_path(Path::new("/d"), "x", "ok", "exe").is_err());
    }
}
