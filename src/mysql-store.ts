import crypto from 'node:crypto';
import mysql, {
  type Pool,
  type ResultSetHeader,
  type RowDataPacket,
} from 'mysql2/promise';
import type { CrawlerStore } from './store.js';
import type {
  AccessLevel,
  CrawlScope,
  ListQuestion,
  QuestionDetail,
  StoredQuestion,
} from './types.js';

function hash(value: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function nullableText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value);
  return text.length > 0 ? text : null;
}

function iso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export class MySqlCrawlerStore implements CrawlerStore {
  private constructor(private readonly pool: Pool) {}

  static async create(databaseUrl: string): Promise<MySqlCrawlerStore> {
    const pool = mysql.createPool({
      uri: databaseUrl,
      connectionLimit: 5,
      charset: 'utf8mb4',
      timezone: '+08:00',
    });
    const store = new MySqlCrawlerStore(pool);
    await store.migrate();
    await store.recoverInterruptedRuns();
    return store;
  }

  private async migrate(): Promise<void> {
    const statements = [
      `CREATE TABLE IF NOT EXISTS questions (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        source_site VARCHAR(50) NOT NULL DEFAULT 'ecool',
        source_key CHAR(36) NOT NULL,
        source_url VARCHAR(500) NOT NULL,
        title VARCHAR(500) NOT NULL,
        category VARCHAR(32), render_type VARCHAR(16), difficulty DECIMAL(3,1),
        description MEDIUMTEXT, options_json JSON,
        is_vip TINYINT(1) NOT NULL DEFAULT 0,
        source_created_at DATETIME(3), source_updated_at DATETIME(3),
        content_hash CHAR(64), first_collected_at DATETIME(3) NOT NULL,
        last_collected_at DATETIME(3) NOT NULL,
        UNIQUE KEY uk_source_question (source_site, source_key),
        KEY idx_category (category), KEY idx_difficulty (difficulty),
        KEY idx_vip (is_vip), KEY idx_source_updated (source_updated_at)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS question_answers (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        question_id BIGINT UNSIGNED NOT NULL,
        explanation LONGTEXT, key_points MEDIUMTEXT,
        has_answer TINYINT(1) NOT NULL DEFAULT 0,
        access_level VARCHAR(16) NOT NULL DEFAULT 'missing',
        answer_hash CHAR(64), fetched_at DATETIME(3),
        UNIQUE KEY uk_question_answer (question_id),
        CONSTRAINT fk_answer_question FOREIGN KEY (question_id)
          REFERENCES questions(id) ON DELETE CASCADE
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS crawl_runs (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        mode VARCHAR(16) NOT NULL, status VARCHAR(16) NOT NULL,
        total_count INT UNSIGNED NOT NULL DEFAULT 0,
        success_count INT UNSIGNED NOT NULL DEFAULT 0,
        skipped_count INT UNSIGNED NOT NULL DEFAULT 0,
        failed_count INT UNSIGNED NOT NULL DEFAULT 0,
        started_at DATETIME(3) NOT NULL, finished_at DATETIME(3),
        error_message TEXT
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS crawl_items (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        run_id BIGINT UNSIGNED NOT NULL, source_key CHAR(36) NOT NULL,
        status VARCHAR(16) NOT NULL, http_status INT,
        retry_count INT UNSIGNED NOT NULL DEFAULT 0,
        last_error TEXT, completed_at DATETIME(3),
        UNIQUE KEY uk_run_source (run_id, source_key),
        KEY idx_crawl_item_status (run_id, status),
        CONSTRAINT fk_crawl_item_run FOREIGN KEY (run_id)
          REFERENCES crawl_runs(id) ON DELETE CASCADE
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    ];
    for (const statement of statements) await this.pool.query(statement);
  }

  private async recoverInterruptedRuns(): Promise<void> {
    await this.pool.execute(
      `UPDATE crawl_runs SET status='failed', finished_at=?,
       error_message=COALESCE(error_message, '上一次采集进程意外中断')
       WHERE status='running'`,
      [new Date()],
    );
  }

  async createRun(scope: CrawlScope): Promise<number> {
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO crawl_runs (mode, status, started_at) VALUES (?, 'running', ?)`,
      [scope, new Date()],
    );
    return Number(result.insertId);
  }

  async setRunTotal(runId: number, totalCount: number): Promise<void> {
    await this.pool.execute('UPDATE crawl_runs SET total_count=? WHERE id=?', [
      totalCount,
      runId,
    ]);
  }

  async finishRun(
    runId: number,
    status: 'completed' | 'failed',
    error?: string,
  ): Promise<void> {
    await this.pool.execute(
      'UPDATE crawl_runs SET status=?, finished_at=?, error_message=? WHERE id=?',
      [status, new Date(), error ?? null, runId],
    );
  }

  async addRunItem(runId: number, sourceKey: string): Promise<void> {
    await this.pool.execute(
      `INSERT IGNORE INTO crawl_items (run_id, source_key, status)
       VALUES (?, ?, 'pending')`,
      [runId, sourceKey],
    );
  }

  async markRunItem(
    runId: number,
    sourceKey: string,
    status: 'success' | 'skipped' | 'failed',
    error?: string,
    httpStatus?: number,
  ): Promise<void> {
    const counter =
      status === 'success'
        ? 'success_count'
        : status === 'skipped'
          ? 'skipped_count'
          : 'failed_count';
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        `UPDATE crawl_items SET status=?, last_error=?, http_status=?, completed_at=?
         WHERE run_id=? AND source_key=?`,
        [status, error ?? null, httpStatus ?? null, new Date(), runId, sourceKey],
      );
      await connection.query(
        `UPDATE crawl_runs SET ${counter}=${counter}+1 WHERE id=?`,
        [runId],
      );
      await connection.commit();
    } catch (errorValue) {
      await connection.rollback();
      throw errorValue;
    } finally {
      connection.release();
    }
  }

  async upsertListQuestion(
    item: ListQuestion,
    sourceUrl: string,
    knownVip: boolean | null,
  ): Promise<void> {
    const now = new Date();
    await this.pool.execute(
      `INSERT INTO questions (
        source_key, source_url, title, category, difficulty, is_vip,
        source_created_at, source_updated_at, first_collected_at, last_collected_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        source_url=VALUES(source_url), title=VALUES(title),
        category=COALESCE(VALUES(category), category),
        difficulty=COALESCE(VALUES(difficulty), difficulty),
        is_vip=IF(? IS NULL, is_vip, ?),
        source_created_at=COALESCE(VALUES(source_created_at), source_created_at),
        source_updated_at=COALESCE(VALUES(source_updated_at), source_updated_at),
        last_collected_at=VALUES(last_collected_at)`,
      [
        item.exerciseKey,
        sourceUrl,
        item.title.trim(),
        item.category,
        item.level,
        knownVip ? 1 : 0,
        item.createAt ? new Date(item.createAt) : null,
        item.updateAt ? new Date(item.updateAt) : null,
        now,
        now,
        knownVip === null ? null : knownVip ? 1 : 0,
        knownVip ? 1 : 0,
      ],
    );
  }

  async hasCompleteAnswer(sourceKey: string): Promise<boolean> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT qa.has_answer AS hasAnswer FROM questions q
       JOIN question_answers qa ON qa.question_id=q.id
       WHERE q.source_site='ecool' AND q.source_key=?`,
      [sourceKey],
    );
    return Number(rows[0]?.hasAnswer) === 1;
  }

  async hasKeyPoints(sourceKey: string): Promise<boolean> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT LENGTH(TRIM(COALESCE(qa.key_points, ''))) > 0 AS hasKeyPoints
       FROM questions q JOIN question_answers qa ON qa.question_id=q.id
       WHERE q.source_site='ecool' AND q.source_key=?`,
      [sourceKey],
    );
    return Number(rows[0]?.hasKeyPoints) === 1;
  }

  async saveDetail(detail: QuestionDetail, sourceUrl: string): Promise<void> {
    const now = new Date();
    const isVip = Boolean(detail.vipLimit);
    const explanation = nullableText(detail.explanation);
    const keyPoints = nullableText(detail.pivot);
    const hasAnswer = Boolean(explanation || keyPoints);
    const accessLevel: AccessLevel = hasAnswer
      ? isVip
        ? 'vip'
        : 'public'
      : isVip
        ? 'locked'
        : 'missing';
    const optionsJson =
      detail.options === null || detail.options === undefined
        ? null
        : JSON.stringify(detail.options);
    const questionHash = hash({
      title: detail.title.trim(),
      category: detail.category ?? null,
      renderType: detail.renderType ?? null,
      difficulty: detail.level ?? null,
      description: detail.desc ?? null,
      options: detail.options ?? null,
      isVip,
    });
    const answerHash = hasAnswer ? hash({ explanation, keyPoints }) : null;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        `INSERT INTO questions (
          source_key, source_url, title, category, render_type, difficulty,
          description, options_json, is_vip, source_created_at,
          source_updated_at, content_hash, first_collected_at, last_collected_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          source_url=VALUES(source_url), title=VALUES(title), category=VALUES(category),
          render_type=VALUES(render_type), difficulty=VALUES(difficulty),
          description=VALUES(description), options_json=VALUES(options_json),
          is_vip=VALUES(is_vip), source_created_at=VALUES(source_created_at),
          source_updated_at=VALUES(source_updated_at), content_hash=VALUES(content_hash),
          last_collected_at=VALUES(last_collected_at)`,
        [
          detail.exerciseKey,
          sourceUrl,
          detail.title.trim(),
          detail.category ?? null,
          detail.renderType ?? null,
          detail.level ?? null,
          detail.desc ?? null,
          optionsJson,
          isVip ? 1 : 0,
          detail.createAt ? new Date(detail.createAt) : null,
          detail.updateAt ? new Date(detail.updateAt) : null,
          questionHash,
          now,
          now,
        ],
      );
      const [questions] = await connection.execute<RowDataPacket[]>(
        `SELECT id FROM questions WHERE source_site='ecool' AND source_key=?`,
        [detail.exerciseKey],
      );
      await connection.execute(
        `INSERT INTO question_answers (
          question_id, explanation, key_points, has_answer,
          access_level, answer_hash, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          explanation=VALUES(explanation), key_points=VALUES(key_points),
          has_answer=VALUES(has_answer), access_level=VALUES(access_level),
          answer_hash=VALUES(answer_hash), fetched_at=VALUES(fetched_at)`,
        [
          questions[0].id,
          explanation,
          keyPoints,
          hasAnswer ? 1 : 0,
          accessLevel,
          answerHash,
          now,
        ],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async getStats(): Promise<Record<string, number>> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total,
       SUM(CASE WHEN is_vip=1 THEN 1 ELSE 0 END) AS vip,
       SUM(CASE WHEN is_vip=0 THEN 1 ELSE 0 END) AS free,
       SUM(CASE WHEN qa.has_answer=1 THEN 1 ELSE 0 END) AS withAnswer,
       SUM(CASE WHEN qa.access_level='locked' THEN 1 ELSE 0 END) AS locked
       FROM questions q LEFT JOIN question_answers qa ON qa.question_id=q.id`,
    );
    const row = rows[0] ?? {};
    return Object.fromEntries(
      ['total', 'vip', 'free', 'withAnswer', 'locked'].map((key) => [
        key,
        Number(row[key] ?? 0),
      ]),
    );
  }

  async getAllQuestions(): Promise<StoredQuestion[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT q.id, q.source_key AS sourceKey, q.source_url AS sourceUrl,
       q.title, q.category, q.render_type AS renderType, q.difficulty,
       q.description, q.options_json AS optionsJson, q.is_vip AS isVip,
       q.source_created_at AS sourceCreatedAt, q.source_updated_at AS sourceUpdatedAt,
       q.first_collected_at AS firstCollectedAt, q.last_collected_at AS lastCollectedAt,
       qa.explanation, qa.key_points AS keyPoints,
       COALESCE(qa.has_answer,0) AS hasAnswer,
       COALESCE(qa.access_level,'missing') AS accessLevel,
       qa.fetched_at AS answerFetchedAt
       FROM questions q LEFT JOIN question_answers qa ON qa.question_id=q.id
       ORDER BY q.id`,
    );
    return rows.map((row) => ({
      id: Number(row.id),
      sourceKey: String(row.sourceKey),
      sourceUrl: String(row.sourceUrl),
      title: String(row.title),
      category: nullableText(row.category),
      renderType: nullableText(row.renderType),
      difficulty: row.difficulty == null ? null : Number(row.difficulty),
      description: nullableText(row.description),
      options:
        row.optionsJson == null
          ? null
          : typeof row.optionsJson === 'string'
            ? JSON.parse(row.optionsJson)
            : row.optionsJson,
      isVip: Number(row.isVip) === 1,
      sourceCreatedAt: iso(row.sourceCreatedAt),
      sourceUpdatedAt: iso(row.sourceUpdatedAt),
      firstCollectedAt: iso(row.firstCollectedAt)!,
      lastCollectedAt: iso(row.lastCollectedAt)!,
      explanation: nullableText(row.explanation),
      keyPoints: nullableText(row.keyPoints),
      hasAnswer: Number(row.hasAnswer) === 1,
      accessLevel: String(row.accessLevel) as AccessLevel,
      answerFetchedAt: iso(row.answerFetchedAt),
    }));
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
