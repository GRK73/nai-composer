//! 프런트엔드로 넘기는 오류. 토큰 문자열은 어떤 오류 메시지에도 넣지 않는다.

use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("토큰이 없습니다. 설정에서 NovelAI Persistent API Token을 넣어 주세요.")]
    NoToken,
    #[error("{0}")]
    InvalidInput(String),
    #[error("키체인 오류: {0}")]
    Keychain(String),
    #[error("파일 오류: {0}")]
    Io(String),
    #[error("{0}")]
    Api(#[from] crate::api::ApiError),
}

impl Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError::Io(e.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
