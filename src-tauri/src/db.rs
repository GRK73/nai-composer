//! SQLite 마이그레이션 (tauri-plugin-sql). 메타데이터는 DB, 이미지는 파일 (명세 3.7).
//! 템플릿·레시피·기록은 JSON 문자열 열에 통째로 담고, 검색·정렬에 쓰는 값만 따로 뽑아 둔다.
//! JSON 안에는 `schemaVersion`이 있고, 읽을 때 프런트엔드 마이그레이션 함수가 최신 형태로 바꾼다.

use tauri_plugin_sql::{Migration, MigrationKind};

pub const DB_URL: &str = "sqlite:composer.db";

pub fn migrations() -> Vec<Migration> {
    vec![Migration {
        version: 1,
        description: "create_initial_tables",
        kind: MigrationKind::Up,
        sql: r#"
CREATE TABLE character_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE style_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE scene_recipes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE scene_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  built_in INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE history (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  image_path TEXT NOT NULL,
  format TEXT NOT NULL,
  seed INTEGER NOT NULL,
  parent_id TEXT,
  anlas_spent INTEGER,
  recipe_snapshot TEXT NOT NULL,
  assembled TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX history_created ON history(created_at DESC);
CREATE INDEX history_parent ON history(parent_id);
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
"#,
    }]
}
