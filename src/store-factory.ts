import type { CrawlerStore } from './store.js';
import type { CrawlerConfig } from './types.js';

export async function createCrawlerStore(
  config: CrawlerConfig,
): Promise<CrawlerStore> {
  if (config.databaseUrl) {
    if (!/^mysql:\/\//i.test(config.databaseUrl)) {
      throw new Error('DATABASE_URL 当前只支持 mysql:// 协议');
    }
    const { MySqlCrawlerStore } = await import('./mysql-store.js');
    return MySqlCrawlerStore.create(config.databaseUrl);
  }
  const { CrawlerDatabase } = await import('./database.js');
  return new CrawlerDatabase(config.databasePath);
}
