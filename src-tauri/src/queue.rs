//! 생성 큐 (명세 5.10.3).
//!
//! - 한 번에 하나, 순서대로. 사용자가 넣은 작업만 실행한다 (자동 반복 없음).
//! - 모든 호출은 `RequestGate`를 지나므로 6~17초 랜덤 간격이 항상 지켜진다.
//! - 오류: 400 중단(캐시 키 만료면 원본 재전송 1회) · 401 중단+큐 일시정지(토큰 재입력)
//!   · 402 큐 전체 정지 · 409/429/5xx/네트워크 → 15초×시도 대기 후 재시도, 최대 4회.

use crate::api::{ApiError, NaiClient, SendOutcome};
use crate::error::AppError;
use crate::gate::RequestGate;
use crate::{references, secrets, storage};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, Notify};

pub const MAX_RETRIES: u32 = 4;
pub const RETRY_BASE_SECS: u64 = 15;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobInput {
    pub id: String,
    /// NAI 요청 본문 전체 (이미지는 base64로 본문 안에)
    pub body: Value,
    #[serde(default)]
    pub reference_assets: Vec<String>,
    /// 화면에 보일 짧은 이름 (선택)
    #[serde(default)]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct JobEvent {
    pub id: String,
    /// queued | waiting | running | retrying | done | failed | cancelled
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wait_secs: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attempt: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct QueueSnapshot {
    pub paused: bool,
    /// 멈춘 이유: "user" | "token" | "payment"
    pub pause_reason: Option<String>,
    pub running: Option<String>,
    pub pending: Vec<String>,
}

#[derive(Default)]
struct State {
    pending: VecDeque<JobInput>,
    paused: bool,
    pause_reason: Option<String>,
    running: Option<String>,
    cancel_running: bool,
}

impl State {
    fn validate_batch<'a>(&'a self, ids: impl IntoIterator<Item = &'a str>) -> Result<(), AppError> {
        let mut seen: HashSet<&str> = self.pending.iter().map(|job| job.id.as_str()).collect();
        seen.extend(self.running.as_deref());
        for id in ids {
            if !seen.insert(id) {
                return Err(AppError::InvalidInput(format!("이미 큐에 있는 작업 id: {id}")));
            }
        }
        Ok(())
    }
}

pub struct Queue {
    state: Mutex<State>,
    wake: Notify,
    pub gate: Arc<RequestGate>,
    pub client: Arc<NaiClient>,
    data_dir: PathBuf,
}

enum Outcome {
    Done(PathBuf, String),
    Failed(String),
    Cancelled,
}

impl Queue {
    pub fn new(data_dir: PathBuf, gate: Arc<RequestGate>, client: Arc<NaiClient>) -> Self {
        Self { state: Mutex::new(State::default()), wake: Notify::new(), gate, client, data_dir }
    }

    pub async fn snapshot(&self) -> QueueSnapshot {
        let s = self.state.lock().await;
        QueueSnapshot {
            paused: s.paused,
            pause_reason: s.pause_reason.clone(),
            running: s.running.clone(),
            pending: s.pending.iter().map(|j| j.id.clone()).collect(),
        }
    }

    async fn emit_state(&self, app: &AppHandle) {
        let snap = self.snapshot().await;
        let _ = app.emit("queue_state", snap);
    }

    fn emit_job(app: &AppHandle, ev: JobEvent) {
        let _ = app.emit("job_progress", ev);
    }

    pub async fn enqueue(&self, app: &AppHandle, jobs: Vec<JobInput>) -> Result<Vec<String>, AppError> {
        let mut checked_assets = HashSet::new();
        for j in &jobs {
            storage::safe_id(&j.id)?;
            crate::api::validate_body(&j.body)?;
            references::validate_job(&j.body, &j.reference_assets)?;
            for asset in &j.reference_assets {
                if checked_assets.insert(asset) {
                    references::path(&self.data_dir, asset)?;
                }
            }
        }
        let ids: Vec<String> = jobs.iter().map(|j| j.id.clone()).collect();
        {
            let mut s = self.state.lock().await;
            // 배치 전체가 유효한지 잠금 안에서 먼저 검사한다.
            s.validate_batch(ids.iter().map(String::as_str))?;
            for j in jobs {
                Self::emit_job(app, JobEvent { id: j.id.clone(), status: "queued".into(), label: j.label.clone(), ..Default::default() });
                s.pending.push_back(j);
            }
        }
        self.emit_state(app).await;
        self.wake.notify_one();
        Ok(ids)
    }

    pub async fn pause(&self, app: &AppHandle) {
        {
            let mut s = self.state.lock().await;
            s.paused = true;
            s.pause_reason = Some("user".into());
        }
        self.emit_state(app).await;
    }

    pub async fn resume(&self, app: &AppHandle) {
        {
            let mut s = self.state.lock().await;
            s.paused = false;
            s.pause_reason = None;
        }
        self.emit_state(app).await;
        self.wake.notify_one();
    }

    /// `id`가 없으면 대기 중인 작업 전부와 실행 중인 작업을 취소한다.
    pub async fn cancel(&self, app: &AppHandle, id: Option<String>) {
        let mut cancelled = Vec::new();
        {
            let mut s = self.state.lock().await;
            match &id {
                Some(id) => {
                    if s.running.as_deref() == Some(id.as_str()) {
                        s.cancel_running = true;
                    }
                    s.pending.retain(|j| {
                        let hit = &j.id == id;
                        if hit {
                            cancelled.push(j.id.clone());
                        }
                        !hit
                    });
                }
                None => {
                    if s.running.is_some() {
                        s.cancel_running = true;
                    }
                    cancelled.extend(s.pending.drain(..).map(|j| j.id));
                }
            }
        }
        for c in cancelled {
            Self::emit_job(app, JobEvent { id: c, status: "cancelled".into(), ..Default::default() });
        }
        self.emit_state(app).await;
    }

    async fn stop_all(&self, reason: &str) {
        let mut s = self.state.lock().await;
        s.paused = true;
        s.pause_reason = Some(reason.into());
    }

    async fn should_cancel(&self) -> bool {
        self.state.lock().await.cancel_running
    }

    /// 앱이 켜져 있는 동안 도는 작업자. 한 번에 하나만 꺼낸다.
    pub async fn run_worker(self: Arc<Self>, app: AppHandle) {
        loop {
            let job = {
                let mut s = self.state.lock().await;
                if s.paused || s.pending.is_empty() {
                    None
                } else {
                    let j = s.pending.pop_front();
                    s.running = j.as_ref().map(|j| j.id.clone());
                    s.cancel_running = false;
                    j
                }
            };
            let Some(job) = job else {
                self.wake.notified().await;
                continue;
            };
            self.emit_state(&app).await;
            let outcome = self.process(&app, &job).await;
            let ev = match outcome {
                Outcome::Done(path, format) => JobEvent {
                    id: job.id.clone(),
                    status: "done".into(),
                    path: Some(path.to_string_lossy().into_owned()),
                    format: Some(format),
                    ..Default::default()
                },
                Outcome::Failed(error) => JobEvent { id: job.id.clone(), status: "failed".into(), error: Some(error), ..Default::default() },
                Outcome::Cancelled => JobEvent { id: job.id.clone(), status: "cancelled".into(), ..Default::default() },
            };
            Self::emit_job(&app, ev);
            {
                let mut s = self.state.lock().await;
                s.running = None;
                s.cancel_running = false;
            }
            self.emit_state(&app).await;
        }
    }

    async fn process(&self, app: &AppHandle, job: &JobInput) -> Outcome {
        let mut body = job.body.clone();
        if let Err(error) = references::attach(&self.data_dir, &mut body, &job.reference_assets) {
            return Outcome::Failed(error.to_string());
        }
        let mut attempt: u32 = 0; // 재시도 횟수
        let mut backoff = Duration::ZERO;
        let mut resent_stale = false;
        loop {
            if self.should_cancel().await {
                return Outcome::Cancelled;
            }
            let token = match secrets::get() {
                Ok(t) => t,
                Err(e) => {
                    self.stop_all("token").await;
                    return Outcome::Failed(e.to_string());
                }
            };
            let id = job.id.clone();
            let app2 = app.clone();
            let result = self
                .gate
                .run(
                    backoff,
                    move |secs| {
                        Self::emit_job(&app2, JobEvent { id, status: "waiting".into(), wait_secs: Some(secs), ..Default::default() })
                    },
                    || async {
                        if self.should_cancel().await {
                            return Err(ApiError::Rejected("취소됨".into()));
                        }
                        Self::emit_job(app, JobEvent { id: job.id.clone(), status: "running".into(), attempt: Some(attempt), ..Default::default() });
                        self.client.generate_once(&token, &body).await
                    },
                )
                .await;
            drop(token);
            backoff = Duration::ZERO;
            if self.should_cancel().await {
                return Outcome::Cancelled;
            }
            match result {
                Ok(SendOutcome::Image(img)) => {
                    return match storage::save_image(&self.data_dir, &job.id, &img) {
                        Ok(path) => Outcome::Done(path, img.format),
                        Err(e) => Outcome::Failed(format!("생성은 됐지만 저장 실패: {e}")),
                    };
                }
                Ok(SendOutcome::StaleCache(_)) if !resent_stale => {
                    resent_stale = true; // 원본을 다시 실어 한 번 더 (간격 규칙은 gate가 지킴)
                }
                Ok(SendOutcome::StaleCache(keys)) => {
                    return Outcome::Failed(format!("레퍼런스 캐시 키가 계속 거부됩니다 (INVALID_CACHE_KEYS, {}개)", keys.len()));
                }
                Err(ApiError::Unauthorized) => {
                    self.stop_all("token").await;
                    return Outcome::Failed(ApiError::Unauthorized.to_string());
                }
                Err(ApiError::PaymentRequired) => {
                    self.stop_all("payment").await;
                    return Outcome::Failed(ApiError::PaymentRequired.to_string());
                }
                Err(e) if e.is_retryable() && attempt < MAX_RETRIES => {
                    attempt += 1;
                    backoff = Duration::from_secs(RETRY_BASE_SECS * attempt as u64);
                    // 다음 gate.run이 백오프 + 6~17초 랜덤을 통째로 기다린다
                    Self::emit_job(
                        app,
                        JobEvent {
                            id: job.id.clone(),
                            status: "retrying".into(),
                            attempt: Some(attempt),
                            error: Some(e.to_string()),
                            ..Default::default()
                        },
                    );
                }
                Err(e) => return Outcome::Failed(e.to_string()),
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_all_incoming_ids_before_enqueueing() {
        let state = State {
            running: Some("running".into()),
            pending: VecDeque::from([JobInput {
                id: "pending".into(),
                body: Value::Null,
                reference_assets: vec![],
                label: None,
            }]),
            ..State::default()
        };
        assert!(state.validate_batch(["new", "pending"]).is_err());
        assert!(state.validate_batch(["new", "running"]).is_err());
        assert!(state.validate_batch(["new", "new"]).is_err());
        assert!(state.validate_batch(["new", "other"]).is_ok());
        assert_eq!(state.pending.front().unwrap().id, "pending");
    }
}
