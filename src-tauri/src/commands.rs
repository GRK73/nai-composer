//! 프런트엔드에 노출하는 명령 (명세 2.3). 토큰을 돌려주는 명령은 없다.

use crate::error::{AppError, AppResult};
use crate::queue::{JobInput, Queue, QueueSnapshot};
use crate::{references, secrets};
use serde::Serialize;
use serde_json::Value;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};

pub struct AppState {
    pub queue: Arc<Queue>,
}

#[tauri::command]
pub fn set_token(token: String) -> AppResult<()> {
    secrets::set(&token)
}

#[tauri::command]
pub fn clear_token() -> AppResult<()> {
    secrets::clear()
}

#[tauri::command]
pub fn has_token() -> bool {
    secrets::exists()
}

/// 프런트엔드 오류·진단을 개발 콘솔(stderr)로 남긴다. 토큰을 담는 경로는 없다.
#[tauri::command]
pub fn frontend_log(level: String, message: String) {
    let msg: String = message.chars().take(2000).collect();
    eprintln!("[frontend:{level}] {msg}");
}

#[tauri::command]
pub async fn save_reference(app: AppHandle, png: String) -> AppResult<String> {
    let data_dir = app.path().app_data_dir().map_err(|error| AppError::Io(error.to_string()))?;
    tauri::async_runtime::spawn_blocking(move || references::save(&data_dir, &png))
        .await.map_err(|error| AppError::Io(error.to_string()))?
}

#[tauri::command]
pub fn reference_path(app: AppHandle, asset: String) -> AppResult<String> {
    let data_dir = app.path().app_data_dir().map_err(|error| AppError::Io(error.to_string()))?;
    references::path(&data_dir, &asset).map(|file| file.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn read_generated_image(app: AppHandle, path: std::path::PathBuf) -> AppResult<String> {
    let data_dir = app.path().app_data_dir().map_err(|error| AppError::Io(error.to_string()))?;
    tauri::async_runtime::spawn_blocking(move || references::generated_data(&data_dir, &path))
        .await.map_err(|error| AppError::Io(error.to_string()))?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub tier: i64,
    pub tier_name: String,
    pub active: bool,
    /// 구독 Anlas + 구매 Anlas
    pub anlas: Option<i64>,
    /// Opus V5 사용량 `{percent, purchasedPercent, isNegative, timeUntilNextPercent}` (있을 때만)
    pub opus_usage: Option<Value>,
}

pub fn summarize_account(v: &Value) -> Account {
    let tier = v.get("tier").and_then(Value::as_i64).unwrap_or(-1);
    let tier_name = match tier {
        0 => "Paper",
        1 => "Tablet",
        2 => "Scroll",
        3 => "Opus",
        _ => "알 수 없음",
    }
    .to_string();
    let steps = v.get("trainingStepsLeft");
    let anlas = steps.map(|s| {
        s.get("fixedTrainingStepsLeft").and_then(Value::as_i64).unwrap_or(0)
            + s.get("purchasedTrainingSteps").and_then(Value::as_i64).unwrap_or(0)
    });
    Account {
        tier,
        tier_name,
        active: v.get("active").and_then(Value::as_bool).unwrap_or(false),
        anlas,
        opus_usage: v.get("usage").filter(|u| u.is_object()).cloned(),
    }
}

/// 계정 조회도 생성과 같은 문(gate)을 지난다 → 6~17초 간격 규칙 적용.
#[tauri::command]
pub async fn get_account(state: State<'_, AppState>) -> AppResult<Account> {
    let token = secrets::get()?;
    let q = state.queue.clone();
    let raw = q
        .gate
        .run(Duration::ZERO, |_| {}, || async { q.client.subscription(&token).await })
        .await
        .map_err(AppError::from)?;
    Ok(summarize_account(&raw))
}

#[tauri::command]
pub async fn enqueue_jobs(app: AppHandle, state: State<'_, AppState>, jobs: Vec<JobInput>) -> AppResult<Vec<String>> {
    if jobs.is_empty() {
        return Err(AppError::InvalidInput("작업이 비어 있습니다".into()));
    }
    state.queue.enqueue(&app, jobs).await
}

#[tauri::command]
pub async fn queue_control(
    app: AppHandle,
    state: State<'_, AppState>,
    action: String,
    job_id: Option<String>,
) -> AppResult<QueueSnapshot> {
    let q = &state.queue;
    match action.as_str() {
        "pause" => q.pause(&app).await,
        "resume" => q.resume(&app).await,
        "cancel" => q.cancel(&app, job_id).await,
        "status" => {}
        other => return Err(AppError::InvalidInput(format!("모르는 큐 명령: {other}"))),
    }
    Ok(q.snapshot().await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn summarizes_subscription() {
        let v = json!({
            "tier": 3, "active": true, "expiresAt": 0, "perks": {},
            "trainingStepsLeft": {"fixedTrainingStepsLeft": 8000, "purchasedTrainingSteps": 410},
            "usage": {"percent": 72, "purchasedPercent": 0, "isNegative": false, "timeUntilNextPercent": 300}
        });
        let a = summarize_account(&v);
        assert_eq!(a.tier_name, "Opus");
        assert_eq!(a.anlas, Some(8410));
        assert_eq!(a.opus_usage.unwrap()["percent"], 72);
    }
}
