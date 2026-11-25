//! NAI 토큰을 OS 키체인에 보관한다.
//! 규칙: 토큰은 Rust 밖으로 나가지 않는다. 프런트엔드는 "있는지"만 알 수 있다.

use crate::error::{AppError, AppResult};

const SERVICE: &str = "nai-composer";
const ACCOUNT: &str = "novelai-persistent-token";

fn entry() -> AppResult<keyring::Entry> {
    keyring::Entry::new(SERVICE, ACCOUNT).map_err(|e| AppError::Keychain(e.to_string()))
}

/// 저장 전 형식 검사. 로그인 토큰(30일 만료) 대신 Persistent API Token만 받는다.
pub fn validate(token: &str) -> AppResult<String> {
    let t = token.trim();
    if t.is_empty() {
        return Err(AppError::InvalidInput("토큰이 비어 있습니다.".into()));
    }
    if !t.starts_with("pst-") {
        return Err(AppError::InvalidInput(
            "NovelAI 계정 설정에서 발급하는 Persistent API Token(pst-로 시작)만 받습니다.".into(),
        ));
    }
    if t.chars().any(|c| c.is_whitespace()) {
        return Err(AppError::InvalidInput("토큰에 공백이 들어 있습니다.".into()));
    }
    Ok(t.to_string())
}

pub fn set(token: &str) -> AppResult<()> {
    let t = validate(token)?;
    entry()?
        .set_password(&t)
        .map_err(|e| AppError::Keychain(e.to_string()))
}

pub fn clear() -> AppResult<()> {
    match entry()?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AppError::Keychain(e.to_string())),
    }
}

/// 백엔드 내부 전용. 반환값을 로그·이벤트·오류 메시지에 넣지 않는다.
pub(crate) fn get() -> AppResult<String> {
    match entry()?.get_password() {
        Ok(t) => Ok(t),
        Err(keyring::Error::NoEntry) => Err(AppError::NoToken),
        Err(e) => Err(AppError::Keychain(e.to_string())),
    }
}

pub fn exists() -> bool {
    get().is_ok()
}

#[cfg(test)]
mod tests {
    use super::validate;

    #[test]
    fn accepts_persistent_token() {
        assert_eq!(validate("  pst-abc123  ").unwrap(), "pst-abc123");
    }

    #[test]
    fn rejects_other_tokens() {
        assert!(validate("").is_err());
        assert!(validate("eyJhbGciOi").is_err());
        assert!(validate("pst-a b").is_err());
    }
}
