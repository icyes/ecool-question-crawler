import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import mysql from 'mysql2/promise';

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl || !/^mysql:\/\//i.test(databaseUrl)) {
  throw new Error('必须设置 MySQL DATABASE_URL');
}
const sqlitePath = path.resolve(
  process.env.ECOOL_SQLITE_PATH ?? './data/ecool.db',
);
if (!fs.existsSync(sqlitePath)) throw new Error(`SQLite 不存在：${sqlitePath}`);

const sqlite = new Database(sqlitePath, { readonly: true });
const connection = await mysql.createConnection({
  uri: databaseUrl,
  charset: 'utf8mb4',
  timezone: '+08:00',
  multipleStatements: true,
});

async function execute(sql: string, values: unknown[]): Promise<void> {
  await connection.execute(sql, values as never[]);
}

function rows(table: string): Array<Record<string, unknown>> {
  const exists = sqlite
    .prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`)
    .get(table);
  return exists
    ? (sqlite.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>)
    : [];
}

function date(value: unknown): Date | null {
  return value === null || value === undefined || value === ''
    ? null
    : new Date(String(value));
}

try {
  const schema = fs.readFileSync(
    path.resolve('schema/mysql.sql'),
    'utf8',
  );
  await connection.query(schema);
  await connection.beginTransaction();

  for (const row of rows('questions')) {
    await execute(
      `INSERT INTO questions (
        id,source_site,source_key,source_url,title,category,render_type,difficulty,
        description,options_json,is_vip,source_created_at,source_updated_at,
        content_hash,first_collected_at,last_collected_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON DUPLICATE KEY UPDATE source_url=VALUES(source_url),title=VALUES(title),
        category=VALUES(category),render_type=VALUES(render_type),difficulty=VALUES(difficulty),
        description=VALUES(description),options_json=VALUES(options_json),is_vip=VALUES(is_vip),
        source_created_at=VALUES(source_created_at),source_updated_at=VALUES(source_updated_at),
        content_hash=VALUES(content_hash),last_collected_at=VALUES(last_collected_at)`,
      [row.id,row.source_site,row.source_key,row.source_url,row.title,row.category,row.render_type,row.difficulty,row.description,row.options_json,row.is_vip,date(row.source_created_at),date(row.source_updated_at),row.content_hash,date(row.first_collected_at),date(row.last_collected_at)],
    );
  }

  for (const row of rows('question_answers')) {
    await execute(
      `INSERT INTO question_answers (id,question_id,explanation,key_points,has_answer,access_level,answer_hash,fetched_at)
       VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE explanation=VALUES(explanation),
       key_points=VALUES(key_points),has_answer=VALUES(has_answer),access_level=VALUES(access_level),
       answer_hash=VALUES(answer_hash),fetched_at=VALUES(fetched_at)`,
      [row.id,row.question_id,row.explanation,row.key_points,row.has_answer,row.access_level,row.answer_hash,date(row.fetched_at)],
    );
  }

  for (const row of rows('crawl_runs')) {
    await execute(
      `INSERT INTO crawl_runs (id,mode,status,total_count,success_count,skipped_count,failed_count,started_at,finished_at,error_message)
       VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status),total_count=VALUES(total_count),
       success_count=VALUES(success_count),skipped_count=VALUES(skipped_count),failed_count=VALUES(failed_count),
       finished_at=VALUES(finished_at),error_message=VALUES(error_message)`,
      [row.id,row.mode,row.status,row.total_count,row.success_count,row.skipped_count,row.failed_count,date(row.started_at),date(row.finished_at),row.error_message],
    );
  }

  for (const row of rows('crawl_items')) {
    await execute(
      `INSERT INTO crawl_items (id,run_id,source_key,status,http_status,retry_count,last_error,completed_at)
       VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status),http_status=VALUES(http_status),
       retry_count=VALUES(retry_count),last_error=VALUES(last_error),completed_at=VALUES(completed_at)`,
      [row.id,row.run_id,row.source_key,row.status,row.http_status,row.retry_count,row.last_error,date(row.completed_at)],
    );
  }

  for (const row of rows('question_overrides')) {
    await execute(
      `INSERT INTO question_overrides (question_id,title,category,render_type,difficulty,description,options_json,is_vip,explanation,key_points,access_level,content_hash,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),category=VALUES(category),
       render_type=VALUES(render_type),difficulty=VALUES(difficulty),description=VALUES(description),
       options_json=VALUES(options_json),is_vip=VALUES(is_vip),explanation=VALUES(explanation),
       key_points=VALUES(key_points),access_level=VALUES(access_level),content_hash=VALUES(content_hash),updated_at=VALUES(updated_at)`,
      [row.question_id,row.title,row.category,row.render_type,row.difficulty,row.description,row.options_json,row.is_vip,row.explanation,row.key_points,row.access_level,row.content_hash,date(row.updated_at)],
    );
  }

  for (const row of rows('question_edit_history')) {
    await execute(
      `INSERT INTO question_edit_history (id,question_id,action,snapshot_json,changed_at)
       VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE action=VALUES(action),snapshot_json=VALUES(snapshot_json),changed_at=VALUES(changed_at)`,
      [row.id,row.question_id,row.action,row.snapshot_json,date(row.changed_at)],
    );
  }

  for (const row of rows('tag_categories')) {
    await execute(
      `INSERT INTO tag_categories (id,source_site,source_tag_id,source_name,display_name,type,exercise_count,enabled,sort_order,last_synced_at,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE source_name=VALUES(source_name),display_name=VALUES(display_name),
       type=VALUES(type),exercise_count=VALUES(exercise_count),enabled=VALUES(enabled),sort_order=VALUES(sort_order),
       last_synced_at=VALUES(last_synced_at),updated_at=VALUES(updated_at)`,
      [row.id,row.source_site,row.source_tag_id,row.source_name,row.display_name,row.type,row.exercise_count,row.enabled,row.sort_order,date(row.last_synced_at),date(row.created_at),date(row.updated_at)],
    );
  }

  for (const row of rows('tag_category_sync_state')) {
    await execute(
      `INSERT INTO tag_category_sync_state (source_site,source_total,last_synced_at)
       VALUES (?,?,?) ON DUPLICATE KEY UPDATE source_total=VALUES(source_total),last_synced_at=VALUES(last_synced_at)`,
      [row.source_site,row.source_total,date(row.last_synced_at)],
    );
  }

  await connection.commit();
  const [[summary]] = await connection.query<mysql.RowDataPacket[]>(
    `SELECT COUNT(*) AS total,
     SUM(CASE WHEN is_vip=1 THEN 1 ELSE 0 END) AS vip,
     SUM(CASE WHEN is_vip=0 THEN 1 ELSE 0 END) AS free FROM questions`,
  );
  console.log(JSON.stringify(summary));
} catch (error) {
  await connection.rollback();
  throw error;
} finally {
  sqlite.close();
  await connection.end();
}
