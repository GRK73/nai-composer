//! NAI Composer 백엔드. 토큰·네트워크·큐·파일 저장을 맡는다.

mod api;
mod commands;
mod db;
mod error;
mod gate;
mod queue;
mod references;
mod secrets;
mod storage;

use std::sync::Arc;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(db::DB_URL, db::migrations())
                .build(),
        )
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let gate = Arc::new(gate::RequestGate::default());
            let client = Arc::new(api::NaiClient::default());
            let queue = Arc::new(queue::Queue::new(data_dir, gate, client));
            tauri::async_runtime::spawn(queue.clone().run_worker(app.handle().clone()));
            app.manage(commands::AppState { queue });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::set_token,
            commands::clear_token,
            commands::has_token,
            commands::frontend_log,
            commands::get_account,
            commands::enqueue_jobs,
            commands::queue_control,
            commands::save_reference,
            commands::reference_path,
            commands::read_generated_image,
        ])
        .run(tauri::generate_context!())
        .expect("NAI Composer 실행 실패");
}
