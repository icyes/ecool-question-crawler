import { loadConfig } from './config.js';
import { createCrawlerStore } from './store-factory.js';
import { EcoolCrawler } from './crawler.js';
import { exportData } from './exporter.js';
import type { CrawlScope, ExportFormat } from './types.js';

function valueAfter(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index >= 0) return process.argv[index + 1];
  const inline = process.argv.find((argument) => argument.startsWith(`${flag}=`));
  return inline?.slice(flag.length + 1);
}

function positiveInteger(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} 必须是正整数`);
  }
  return parsed;
}

function parseScope(value: string | undefined): CrawlScope {
  const scope = value ?? 'free';
  if (scope !== 'all' && scope !== 'free' && scope !== 'vip') {
    throw new Error('--scope 只能是 all、free 或 vip');
  }
  return scope;
}

function parseFormat(value: string | undefined): ExportFormat {
  const format = value ?? 'all';
  if (format !== 'json' && format !== 'markdown' && format !== 'all') {
    throw new Error('--format 只能是 json、markdown 或 all');
  }
  return format;
}

function printHelp(): void {
  console.log(`用法：
  npm run crawl:free
  npm run crawl:vip
  npx tsx src/cli.ts crawl --scope free --limit 10 --refresh
  npm run stats
  npm run export

环境变量：
  ECOOL_COOKIE              会员会话 Cookie，仅从当前进程读取
  ECOOL_DATA_DIR            数据目录，默认 ./data
  ECOOL_DELAY_MIN_MS        最小随机延迟，默认 2000
  ECOOL_DELAY_MAX_MS        最大随机延迟，默认 5000
  ECOOL_MAX_RETRIES         最大重试次数，默认 3
  ECOOL_PAGE_SIZE           列表分页大小，默认 500
  ECOOL_REQUEST_TIMEOUT_MS  请求超时，默认 30000
  ECOOL_SCOPE               all、free 或 vip
  ECOOL_LIMIT               本次最多处理多少道
  ECOOL_REFRESH             true 时刷新已有完整答案
  ECOOL_EXPORT_FORMAT       json、markdown 或 all`);
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'help';
  if (command === 'help' || command === '--help' || command === '-h') {
    printHelp();
    return;
  }

  const config = loadConfig();
  const database = await createCrawlerStore(config);

  try {
    if (command === 'crawl') {
      const scope = parseScope(valueAfter('--scope') ?? process.env.ECOOL_SCOPE);
      if (scope === 'vip' && !config.cookie) {
        throw new Error('采集 VIP 答案前必须在当前终端设置 ECOOL_COOKIE');
      }
      const crawler = new EcoolCrawler(config, database);
      const options = {
        scope,
        limit: positiveInteger(
          valueAfter('--limit') ?? process.env.ECOOL_LIMIT,
          '--limit/ECOOL_LIMIT',
        ),
        refresh:
          process.argv.includes('--refresh') ||
          /^(1|true|yes)$/i.test(process.env.ECOOL_REFRESH ?? ''),
        missingKeyPointsOnly:
          process.argv.includes('--missing-key-points') ||
          /^(1|true|yes)$/i.test(
            process.env.ECOOL_MISSING_KEY_POINTS_ONLY ?? '',
          ),
      };
      if (options.missingKeyPointsOnly && !config.cookie) {
        throw new Error('补采题目要点前必须在当前终端设置 ECOOL_COOKIE');
      }
      console.log(
        `采集参数：scope=${options.scope}，limit=${options.limit ?? '全部'}，refresh=${options.refresh}，missingKeyPointsOnly=${options.missingKeyPointsOnly}`,
      );
      await crawler.crawl(options);
      console.log('采集完成。');
      return;
    }

    if (command === 'stats') {
      console.table(await database.getStats());
      return;
    }

    if (command === 'export') {
      const result = await exportData(
        database,
        config.dataDir,
        parseFormat(valueAfter('--format') ?? process.env.ECOOL_EXPORT_FORMAT),
      );
      console.log(`已导出 ${result.count} 道题。`);
      if (result.jsonPath) console.log(`JSON：${result.jsonPath}`);
      if (result.markdownDir) console.log(`Markdown：${result.markdownDir}`);
      return;
    }

    throw new Error(`未知命令：${command}`);
  } finally {
    await database.close();
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`错误：${message}`);
  process.exitCode = 1;
});
