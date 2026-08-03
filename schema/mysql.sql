CREATE TABLE questions (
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

CREATE TABLE question_answers (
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
