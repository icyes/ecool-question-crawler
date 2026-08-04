import path from 'node:path';
import type { CrawlerConfig } from './types.js';

function readInteger(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value)) {
    throw new Error(`${name} 必须是整数`);
  }
  return value;
}

export function loadConfig(overrides: Partial<CrawlerConfig> = {}): CrawlerConfig {
  const dataDir = path.resolve(
    overrides.dataDir ?? process.env.ECOOL_DATA_DIR ?? './data',
  );
  const delayMinMs =
    overrides.delayMinMs ?? readInteger('ECOOL_DELAY_MIN_MS', 2_000);
  const delayMaxMs =
    overrides.delayMaxMs ?? readInteger('ECOOL_DELAY_MAX_MS', 5_000);

  if (delayMinMs < 1_000) {
    throw new Error('最小请求间隔不能低于 1000ms');
  }
  if (delayMaxMs < delayMinMs) {
    throw new Error('最大请求间隔不能小于最小请求间隔');
  }

  const cookie = (overrides.cookie ?? process.env.ECOOL_COOKIE ?? '').trim();
  if (/\r|\n/.test(cookie)) {
    throw new Error('ECOOL_COOKIE 不能包含换行符');
  }

  return {
    baseUrl: overrides.baseUrl ?? 'https://fe.ecool.fun',
    dataDir,
    databasePath: overrides.databasePath ?? path.join(dataDir, 'ecool.db'),
    databaseUrl: overrides.databaseUrl ?? process.env.DATABASE_URL ?? '',
    cookie,
    delayMinMs,
    delayMaxMs,
    maxRetries:
      overrides.maxRetries ?? readInteger('ECOOL_MAX_RETRIES', 3),
    pageSize: overrides.pageSize ?? readInteger('ECOOL_PAGE_SIZE', 500),
    requestTimeoutMs:
      overrides.requestTimeoutMs ??
      readInteger('ECOOL_REQUEST_TIMEOUT_MS', 30_000),
  };
}
