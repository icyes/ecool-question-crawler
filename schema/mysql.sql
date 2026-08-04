CREATE TABLE IF NOT EXISTS questions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source_site VARCHAR(50) NOT NULL DEFAULT 'ecool',
  source_key CHAR(36) NOT NULL,
  source_url VARCHAR(500) NOT NULL,
  title VARCHAR(500) NOT NULL,
  category VARCHAR(32),
  render_type VARCHAR(16),
  difficulty DECIMAL(3,1),
  description MEDIUMTEXT,
  options_json JSON,
  is_vip TINYINT(1) NOT NULL DEFAULT 0,
  source_created_at DATETIME(3),
  source_updated_at DATETIME(3),
  content_hash CHAR(64),
  first_collected_at DATETIME(3) NOT NULL,
  last_collected_at DATETIME(3) NOT NULL,
  UNIQUE KEY uk_source_question (source_site, source_key),
  KEY idx_category (category),
  KEY idx_difficulty (difficulty),
  KEY idx_vip (is_vip),
  KEY idx_source_updated (source_updated_at)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS question_answers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  question_id BIGINT UNSIGNED NOT NULL,
  explanation LONGTEXT,
  key_points MEDIUMTEXT,
  has_answer TINYINT(1) NOT NULL DEFAULT 0,
  access_level VARCHAR(16) NOT NULL DEFAULT 'missing',
  answer_hash CHAR(64),
  fetched_at DATETIME(3),
  UNIQUE KEY uk_question_answer (question_id),
  CONSTRAINT fk_answer_question
    FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS crawl_runs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  mode VARCHAR(16) NOT NULL,
  status VARCHAR(16) NOT NULL,
  total_count INT UNSIGNED NOT NULL DEFAULT 0,
  success_count INT UNSIGNED NOT NULL DEFAULT 0,
  skipped_count INT UNSIGNED NOT NULL DEFAULT 0,
  failed_count INT UNSIGNED NOT NULL DEFAULT 0,
  started_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3),
  error_message TEXT
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS crawl_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_id BIGINT UNSIGNED NOT NULL,
  source_key CHAR(36) NOT NULL,
  status VARCHAR(16) NOT NULL,
  http_status INT,
  retry_count INT UNSIGNED NOT NULL DEFAULT 0,
  last_error TEXT,
  completed_at DATETIME(3),
  UNIQUE KEY uk_run_source (run_id, source_key),
  KEY idx_crawl_item_status (run_id, status),
  CONSTRAINT fk_crawl_item_run
    FOREIGN KEY (run_id) REFERENCES crawl_runs(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS question_overrides (
  question_id BIGINT UNSIGNED PRIMARY KEY,
  title VARCHAR(500) NOT NULL,
  category VARCHAR(100),
  render_type VARCHAR(50),
  difficulty DECIMAL(3,1),
  description MEDIUMTEXT,
  options_json JSON,
  is_vip TINYINT(1) NOT NULL DEFAULT 0,
  explanation LONGTEXT,
  key_points MEDIUMTEXT,
  access_level VARCHAR(16) NOT NULL,
  content_hash CHAR(64) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_override_question
    FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS question_edit_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  question_id BIGINT UNSIGNED NOT NULL,
  action VARCHAR(16) NOT NULL,
  snapshot_json JSON NOT NULL,
  changed_at DATETIME(3) NOT NULL,
  KEY idx_history_question (question_id, changed_at),
  CONSTRAINT fk_history_question
    FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tag_categories (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source_site VARCHAR(50) NOT NULL DEFAULT 'ecool',
  source_tag_id BIGINT UNSIGNED,
  source_name VARCHAR(100) NOT NULL,
  display_name VARCHAR(100),
  type VARCHAR(50),
  exercise_count INT UNSIGNED NOT NULL DEFAULT 0,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  last_synced_at DATETIME(3),
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  UNIQUE KEY uk_source_tag (source_site, source_tag_id),
  KEY idx_tag_order (enabled, sort_order, id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS question_tags (
  question_id BIGINT UNSIGNED NOT NULL,
  tag_category_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (question_id, tag_category_id),
  KEY idx_question_tags_category (tag_category_id, question_id),
  CONSTRAINT fk_question_tags_question
    FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  CONSTRAINT fk_question_tags_category
    FOREIGN KEY (tag_category_id) REFERENCES tag_categories(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS question_tag_override_state (
  question_id BIGINT UNSIGNED PRIMARY KEY,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_tag_override_state_question
    FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS question_tag_overrides (
  question_id BIGINT UNSIGNED NOT NULL,
  tag_category_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (question_id, tag_category_id),
  KEY idx_tag_overrides_category (tag_category_id, question_id),
  CONSTRAINT fk_tag_overrides_question
    FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  CONSTRAINT fk_tag_overrides_category
    FOREIGN KEY (tag_category_id) REFERENCES tag_categories(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS question_types (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  value VARCHAR(50) NOT NULL UNIQUE,
  display_name VARCHAR(100) NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  KEY idx_question_types_order (enabled, sort_order, id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT IGNORE INTO question_types (
  value, display_name, enabled, sort_order, created_at, updated_at
)
SELECT DISTINCT category, category, 1, 100, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)
FROM questions
WHERE category IS NOT NULL AND TRIM(category) <> '';

CREATE TABLE IF NOT EXISTS tag_category_sync_state (
  source_site VARCHAR(50) PRIMARY KEY,
  source_total INT UNSIGNED NOT NULL DEFAULT 0,
  last_synced_at DATETIME(3) NOT NULL
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
