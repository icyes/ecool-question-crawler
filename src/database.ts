import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import Database from 'better-sqlite3';
import type {
  AccessLevel,
  CrawlScope,
  ListQuestion,
  QuestionDetail,
  StoredQuestion,
} from './types.js';

function nowIso(): string {
  return new Date().toISOString();
}

function hash(value: unknown): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(value))
    .digest('hex');
}

function asNullableText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value);
  return text.length > 0 ? text : null;
}

export class CrawlerDatabase {
  private readonly database: Database.Database;

  constructor(databasePath: string) {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    this.database = new Database(databasePath);
    this.database.pragma('journal_mode = WAL');
    this.database.pragma('foreign_keys = ON');
    this.migrate();
    this.recoverInterruptedRuns();
  }

  private migrate(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_site TEXT NOT NULL DEFAULT 'ecool',
        source_key TEXT NOT NULL,
        source_url TEXT NOT NULL,
        title TEXT NOT NULL,
        category TEXT,
        render_type TEXT,
        difficulty REAL,
        description TEXT,
        options_json TEXT,
        is_vip INTEGER NOT NULL DEFAULT 0,
        source_created_at TEXT,
        source_updated_at TEXT,
        content_hash TEXT,
        first_collected_at TEXT NOT NULL,
        last_collected_at TEXT NOT NULL,
        UNIQUE(source_site, source_key)
      );

      CREATE INDEX IF NOT EXISTS idx_questions_category
        ON questions(category);
      CREATE INDEX IF NOT EXISTS idx_questions_difficulty
        ON questions(difficulty);
      CREATE INDEX IF NOT EXISTS idx_questions_vip
        ON questions(is_vip);
      CREATE INDEX IF NOT EXISTS idx_questions_source_updated
        ON questions(source_updated_at);

      CREATE TABLE IF NOT EXISTS question_answers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        question_id INTEGER NOT NULL UNIQUE,
        explanation TEXT,
        key_points TEXT,
        has_answer INTEGER NOT NULL DEFAULT 0,
        access_level TEXT NOT NULL DEFAULT 'missing',
        answer_hash TEXT,
        fetched_at TEXT,
        FOREIGN KEY(question_id) REFERENCES questions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS crawl_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        total_count INTEGER NOT NULL DEFAULT 0,
        success_count INTEGER NOT NULL DEFAULT 0,
        skipped_count INTEGER NOT NULL DEFAULT 0,
        failed_count INTEGER NOT NULL DEFAULT 0,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        error_message TEXT
      );

      CREATE TABLE IF NOT EXISTS crawl_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id INTEGER NOT NULL,
        source_key TEXT NOT NULL,
        status TEXT NOT NULL,
        http_status INTEGER,
        retry_count INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        completed_at TEXT,
        UNIQUE(run_id, source_key),
        FOREIGN KEY(run_id) REFERENCES crawl_runs(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_crawl_items_status
        ON crawl_items(run_id, status);
    `);
  }

  private recoverInterruptedRuns(): void {
    this.database
      .prepare(
        `UPDATE crawl_runs
         SET status = 'failed', finished_at = ?,
             error_message = COALESCE(error_message, '上一次采集进程意外中断')
         WHERE status = 'running'`,
      )
      .run(nowIso());
  }

  createRun(scope: CrawlScope): number {
    const result = this.database
      .prepare(
        `INSERT INTO crawl_runs (mode, status, started_at)
         VALUES (?, 'running', ?)`,
      )
      .run(scope, nowIso());
    return Number(result.lastInsertRowid);
  }

  setRunTotal(runId: number, totalCount: number): void {
    this.database
      .prepare('UPDATE crawl_runs SET total_count = ? WHERE id = ?')
      .run(totalCount, runId);
  }

  finishRun(runId: number, status: 'completed' | 'failed', error?: string): void {
    this.database
      .prepare(
        `UPDATE crawl_runs
         SET status = ?, finished_at = ?, error_message = ?
         WHERE id = ?`,
      )
      .run(status, nowIso(), error ?? null, runId);
  }

  addRunItem(runId: number, sourceKey: string): void {
    this.database
      .prepare(
        `INSERT OR IGNORE INTO crawl_items (run_id, source_key, status)
         VALUES (?, ?, 'pending')`,
      )
      .run(runId, sourceKey);
  }

  markRunItem(
    runId: number,
    sourceKey: string,
    status: 'success' | 'skipped' | 'failed',
    error?: string,
    httpStatus?: number,
  ): void {
    const counter =
      status === 'success'
        ? 'success_count'
        : status === 'skipped'
          ? 'skipped_count'
          : 'failed_count';

    const transaction = this.database.transaction(() => {
      this.database
        .prepare(
          `UPDATE crawl_items
           SET status = ?, last_error = ?, http_status = ?, completed_at = ?
           WHERE run_id = ? AND source_key = ?`,
        )
        .run(
          status,
          error ?? null,
          httpStatus ?? null,
          nowIso(),
          runId,
          sourceKey,
        );
      this.database
        .prepare(`UPDATE crawl_runs SET ${counter} = ${counter} + 1 WHERE id = ?`)
        .run(runId);
    });
    transaction();
  }

  upsertListQuestion(
    item: ListQuestion,
    sourceUrl: string,
    knownVip: boolean | null,
  ): void {
    const collectedAt = nowIso();
    this.database
      .prepare(
        `INSERT INTO questions (
          source_key, source_url, title, category, difficulty, is_vip,
          source_created_at, source_updated_at, first_collected_at,
          last_collected_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(source_site, source_key) DO UPDATE SET
          source_url = excluded.source_url,
          title = excluded.title,
          category = COALESCE(excluded.category, questions.category),
          difficulty = COALESCE(excluded.difficulty, questions.difficulty),
          is_vip = CASE WHEN ? IS NULL THEN questions.is_vip ELSE excluded.is_vip END,
          source_created_at = COALESCE(excluded.source_created_at, questions.source_created_at),
          source_updated_at = COALESCE(excluded.source_updated_at, questions.source_updated_at),
          last_collected_at = excluded.last_collected_at`,
      )
      .run(
        item.exerciseKey,
        sourceUrl,
        item.title.trim(),
        item.category,
        item.level,
        knownVip ? 1 : 0,
        item.createAt,
        item.updateAt,
        collectedAt,
        collectedAt,
        knownVip === null ? null : knownVip ? 1 : 0,
      );
  }

  hasCompleteAnswer(sourceKey: string): boolean {
    const row = this.database
      .prepare(
        `SELECT qa.has_answer AS hasAnswer
         FROM questions q
         JOIN question_answers qa ON qa.question_id = q.id
         WHERE q.source_site = 'ecool' AND q.source_key = ?`,
      )
      .get(sourceKey) as { hasAnswer?: number } | undefined;
    return row?.hasAnswer === 1;
  }

  hasKeyPoints(sourceKey: string): boolean {
    const row = this.database
      .prepare(
        `SELECT LENGTH(TRIM(COALESCE(qa.key_points, ''))) > 0 AS hasKeyPoints
         FROM questions q
         JOIN question_answers qa ON qa.question_id = q.id
         WHERE q.source_site = 'ecool' AND q.source_key = ?`,
      )
      .get(sourceKey) as { hasKeyPoints?: number } | undefined;
    return row?.hasKeyPoints === 1;
  }

  saveDetail(detail: QuestionDetail, sourceUrl: string): void {
    const collectedAt = nowIso();
    const isVip = Boolean(detail.vipLimit);
    const explanation = asNullableText(detail.explanation);
    const keyPoints = asNullableText(detail.pivot);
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

    const transaction = this.database.transaction(() => {
      this.database
        .prepare(
          `INSERT INTO questions (
            source_key, source_url, title, category, render_type, difficulty,
            description, options_json, is_vip, source_created_at,
            source_updated_at, content_hash, first_collected_at,
            last_collected_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(source_site, source_key) DO UPDATE SET
            source_url = excluded.source_url,
            title = excluded.title,
            category = excluded.category,
            render_type = excluded.render_type,
            difficulty = excluded.difficulty,
            description = excluded.description,
            options_json = excluded.options_json,
            is_vip = excluded.is_vip,
            source_created_at = excluded.source_created_at,
            source_updated_at = excluded.source_updated_at,
            content_hash = excluded.content_hash,
            last_collected_at = excluded.last_collected_at`,
        )
        .run(
          detail.exerciseKey,
          sourceUrl,
          detail.title.trim(),
          detail.category ?? null,
          detail.renderType ?? null,
          detail.level ?? null,
          detail.desc ?? null,
          optionsJson,
          isVip ? 1 : 0,
          detail.createAt ?? null,
          detail.updateAt ?? null,
          questionHash,
          collectedAt,
          collectedAt,
        );

      const question = this.database
        .prepare(
          `SELECT id FROM questions
           WHERE source_site = 'ecool' AND source_key = ?`,
        )
        .get(detail.exerciseKey) as { id: number };

      this.database
        .prepare(
          `INSERT INTO question_answers (
            question_id, explanation, key_points, has_answer,
            access_level, answer_hash, fetched_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(question_id) DO UPDATE SET
            explanation = excluded.explanation,
            key_points = excluded.key_points,
            has_answer = excluded.has_answer,
            access_level = excluded.access_level,
            answer_hash = excluded.answer_hash,
            fetched_at = excluded.fetched_at`,
        )
        .run(
          question.id,
          explanation,
          keyPoints,
          hasAnswer ? 1 : 0,
          accessLevel,
          answerHash,
          collectedAt,
        );
    });

    transaction();
  }

  getStats(): Record<string, number> {
    const row = this.database
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN is_vip = 1 THEN 1 ELSE 0 END) AS vip,
          SUM(CASE WHEN is_vip = 0 THEN 1 ELSE 0 END) AS free,
          SUM(CASE WHEN qa.has_answer = 1 THEN 1 ELSE 0 END) AS withAnswer,
          SUM(CASE WHEN qa.access_level = 'locked' THEN 1 ELSE 0 END) AS locked
         FROM questions q
         LEFT JOIN question_answers qa ON qa.question_id = q.id`,
      )
      .get() as Record<string, number | null>;

    return Object.fromEntries(
      Object.entries(row).map(([key, value]) => [key, value ?? 0]),
    );
  }

  getAllQuestions(): StoredQuestion[] {
    const rows = this.database
      .prepare(
        `SELECT
          q.id,
          q.source_key AS sourceKey,
          q.source_url AS sourceUrl,
          q.title,
          q.category,
          q.render_type AS renderType,
          q.difficulty,
          q.description,
          q.options_json AS optionsJson,
          q.is_vip AS isVip,
          q.source_created_at AS sourceCreatedAt,
          q.source_updated_at AS sourceUpdatedAt,
          q.first_collected_at AS firstCollectedAt,
          q.last_collected_at AS lastCollectedAt,
          qa.explanation,
          qa.key_points AS keyPoints,
          COALESCE(qa.has_answer, 0) AS hasAnswer,
          COALESCE(qa.access_level, 'missing') AS accessLevel,
          qa.fetched_at AS answerFetchedAt
         FROM questions q
         LEFT JOIN question_answers qa ON qa.question_id = q.id
         ORDER BY q.id`,
      )
      .all() as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      id: Number(row.id),
      sourceKey: String(row.sourceKey),
      sourceUrl: String(row.sourceUrl),
      title: String(row.title),
      category: asNullableText(row.category),
      renderType: asNullableText(row.renderType),
      difficulty:
        row.difficulty === null || row.difficulty === undefined
          ? null
          : Number(row.difficulty),
      description: asNullableText(row.description),
      options: row.optionsJson ? JSON.parse(String(row.optionsJson)) : null,
      isVip: Number(row.isVip) === 1,
      sourceCreatedAt: asNullableText(row.sourceCreatedAt),
      sourceUpdatedAt: asNullableText(row.sourceUpdatedAt),
      firstCollectedAt: String(row.firstCollectedAt),
      lastCollectedAt: String(row.lastCollectedAt),
      explanation: asNullableText(row.explanation),
      keyPoints: asNullableText(row.keyPoints),
      hasAnswer: Number(row.hasAnswer) === 1,
      accessLevel: String(row.accessLevel) as AccessLevel,
      answerFetchedAt: asNullableText(row.answerFetchedAt),
    }));
  }

  close(): void {
    this.database.close();
  }
}
