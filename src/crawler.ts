import type {
  CrawlOptions,
  CrawlScope,
  CrawlerConfig,
  ListQuestion,
  ListResponse,
} from './types.js';
import { CrawlerDatabase } from './database.js';
import {
  AuthenticationStoppedError,
  HttpStatusError,
  PoliteHttpClient,
} from './http.js';
import { parseQuestionDetail } from './parser.js';

function exerciseCategory(scope: CrawlScope): number {
  if (scope === 'vip') return 1;
  if (scope === 'free') return 2;
  return 0;
}

function knownVip(scope: CrawlScope): boolean | null {
  if (scope === 'vip') return true;
  if (scope === 'free') return false;
  return null;
}

export class EcoolCrawler {
  private readonly http: PoliteHttpClient;

  constructor(
    private readonly config: CrawlerConfig,
    private readonly database: CrawlerDatabase,
  ) {
    this.http = new PoliteHttpClient(config);
  }

  private detailUrl(sourceKey: string): string {
    return `${this.config.baseUrl}/topic-answer/${encodeURIComponent(sourceKey)}`;
  }

  private async fetchList(
    scope: CrawlScope,
    maximumItems?: number,
  ): Promise<{ items: ListQuestion[]; totalCount: number }> {
    const result: ListQuestion[] = [];
    const category = exerciseCategory(scope);
    let pageNumber = 1;
    let totalCount = Number.POSITIVE_INFINITY;

    while (
      result.length < totalCount &&
      (maximumItems === undefined || result.length < maximumItems)
    ) {
      const url = new URL('/api/exercise/list', this.config.baseUrl);
      url.searchParams.set('vid', '9');
      url.searchParams.set('difficulty', '');
      url.searchParams.set('exerciseCate', String(category));
      url.searchParams.set('ignoreMaster', '1');
      url.searchParams.set('order', 'desc');
      url.searchParams.set('orderBy', 'default');
      url.searchParams.set('tagId', '0');
      url.searchParams.set('pageNum', String(pageNumber));
      url.searchParams.set('pageSize', String(this.config.pageSize));

      const response = await this.http.getJson<ListResponse>(url.toString());
      if (response.code !== 0 || !response.data) {
        throw new Error(`题目列表接口返回异常：${response.message}`);
      }

      totalCount = response.data.totalCount;
      result.push(...response.data.list);
      if (response.data.list.length === 0) break;
      pageNumber += 1;
    }

    return {
      items: result.slice(
        0,
        maximumItems === undefined ? totalCount : Math.min(maximumItems, totalCount),
      ),
      totalCount,
    };
  }

  async crawl(options: CrawlOptions): Promise<void> {
    const runId = this.database.createRun(options.scope);

    try {
      console.log(`正在获取 ${options.scope} 题目目录…`);
      const listResult = await this.fetchList(options.scope, options.limit);
      const items = listResult.items;
      this.database.setRunTotal(runId, items.length);
      console.log(
        `目录共 ${listResult.totalCount} 道，本次处理 ${items.length} 道。`,
      );

      for (const [index, item] of items.entries()) {
        const url = this.detailUrl(item.exerciseKey);
        this.database.addRunItem(runId, item.exerciseKey);
        this.database.upsertListQuestion(item, url, knownVip(options.scope));

        if (!options.refresh && this.database.hasCompleteAnswer(item.exerciseKey)) {
          this.database.markRunItem(runId, item.exerciseKey, 'skipped');
          console.log(`[${index + 1}/${items.length}] 已存在，跳过：${item.title.trim()}`);
          continue;
        }

        try {
          const html = await this.http.getText(url);
          const detail = parseQuestionDetail(html);
          this.database.saveDetail(detail, url);
          this.database.markRunItem(runId, item.exerciseKey, 'success');
          const answerState =
            detail.explanation || detail.pivot ? '含答案' : '答案不可用';
          console.log(
            `[${index + 1}/${items.length}] ${answerState}：${detail.title.trim()}`,
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const status = error instanceof HttpStatusError ? error.status : undefined;
          this.database.markRunItem(
            runId,
            item.exerciseKey,
            'failed',
            message,
            status,
          );
          console.error(`[${index + 1}/${items.length}] 失败：${message}`);
          if (error instanceof AuthenticationStoppedError) throw error;
        }
      }

      this.database.finishRun(runId, 'completed');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.database.finishRun(runId, 'failed', message);
      throw error;
    }
  }
}
