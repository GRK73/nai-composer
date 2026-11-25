//! 모든 NAI 호출이 지나가는 문.
//!
//! 규칙 (명세 5.10.3, CLAUDE.md 5.3):
//! - 한 번에 한 요청. 문 안에 들어간 동안 다른 호출은 기다린다 (병렬 금지).
//! - 모든 호출 사이 6~17초 랜덤 대기. 소수점까지 랜덤, 고정값 금지.
//!   생성·재시도·인페인트·계정 조회 모두 같은 문을 쓴다.
//! - 앱을 켠 뒤 첫 호출만 대기 없이 나간다. 대기는 "직전 호출이 끝난 시각"부터 잰다.

use std::future::Future;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

pub const MIN_GAP_SECS: f64 = 6.0;
pub const MAX_GAP_SECS: f64 = 17.0;

#[derive(Default)]
pub struct RequestGate {
    last_call_end: Mutex<Option<Instant>>,
}

/// 6~17초 사이 f64 균등 난수 (소수점 아래까지 랜덤).
pub fn random_gap_secs() -> f64 {
    rand::random_range(MIN_GAP_SECS..MAX_GAP_SECS)
}

/// 직전 호출이 끝난 뒤 `gap`초가 지나도록 남은 시간.
pub fn remaining_wait(last_end: Option<Instant>, gap: f64, now: Instant) -> Duration {
    match last_end {
        None => Duration::ZERO,
        Some(end) => {
            let target = end + Duration::from_secs_f64(gap);
            target.saturating_duration_since(now)
        }
    }
}

/// 이번 호출 전에 기다릴 시간.
/// 재시도(`backoff` > 0)면 백오프 + 랜덤 간격 전체를 새로 기다린다 (경과 시간과 겹치지 않게).
pub fn wait_before(last_end: Option<Instant>, gap: f64, backoff: Duration, now: Instant) -> Duration {
    if backoff.is_zero() {
        remaining_wait(last_end, gap, now)
    } else {
        backoff + Duration::from_secs_f64(gap)
    }
}

impl RequestGate {
    /// 문을 잡고(순차), 필요한 만큼 랜덤 대기한 뒤 `call`을 실행한다.
    /// `backoff`는 재시도 대기(15초×시도). `on_wait`는 기다리기 시작할 때 총 대기 초를 알려 준다.
    pub async fn run<T, F, Fut>(&self, backoff: Duration, on_wait: impl FnOnce(f64), call: F) -> T
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = T>,
    {
        let mut last = self.last_call_end.lock().await;
        let gap = random_gap_secs();
        let wait = wait_before(*last, gap, backoff, Instant::now());
        if !wait.is_zero() {
            on_wait(wait.as_secs_f64());
            tokio::time::sleep(wait).await;
        }
        let out = call().await;
        *last = Some(Instant::now());
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gap_is_in_range_and_not_fixed() {
        let samples: Vec<f64> = (0..200).map(|_| random_gap_secs()).collect();
        assert!(samples.iter().all(|s| (MIN_GAP_SECS..MAX_GAP_SECS).contains(s)));
        let first = samples[0];
        assert!(samples.iter().any(|s| (s - first).abs() > 1e-9), "고정값이면 안 됨");
        assert!(samples.iter().any(|s| s.fract() != 0.0), "소수점까지 랜덤");
    }

    #[test]
    fn first_call_has_no_wait() {
        assert_eq!(remaining_wait(None, 10.0, Instant::now()), Duration::ZERO);
    }

    #[test]
    fn wait_counts_from_last_call_end() {
        let now = Instant::now();
        let end = now - Duration::from_secs(4);
        let w = remaining_wait(Some(end), 10.0, now);
        assert!((w.as_secs_f64() - 6.0).abs() < 0.01);
        let long_ago = now - Duration::from_secs(60);
        assert_eq!(remaining_wait(Some(long_ago), 10.0, now), Duration::ZERO);
    }

    #[test]
    fn retry_waits_backoff_plus_full_gap() {
        let now = Instant::now();
        let long_ago = now - Duration::from_secs(60);
        let w = wait_before(Some(long_ago), 7.25, Duration::from_secs(30), now);
        assert!((w.as_secs_f64() - 37.25).abs() < 1e-6);
    }
}
