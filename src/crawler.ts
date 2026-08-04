import type {
  CrawlOptions,
  CrawlScope,
  CrawlerConfig,
  DetailResponse,
  ListQuestion,
  ListResponse,
} from './types.js';
import type { CrawlerStore } from './store.js';
import {
  AuthenticationStoppedError,
  HttpStatusError,
  PoliteHttpClient,
} from './http.js';
import { parseQuestionDetailResponse } from './parser.js';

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

interface AuthenticationResponse {
  code: number;
  message: string;
  data: unknown;
}

export class EcoolCrawler {
  private readonly http: PoliteHttpClient;

  constructor(
    private readonly config: CrawlerConfig,
    private readonly database: CrawlerStore,
  ) {
    this.http = new PoliteHttpClient(config);
  }

  private detailUrl(sourceKey: string): string {
    return `${this.config.baseUrl}/topic-answer/${encodeURIComponent(sourceKey)}`;
  }

  private detailApiUrl(sourceKey: string): string {
    const url = new URL('/api/exercise/practice/detail', this.config.baseUrl);
    url.searchParams.set('vid', '9');
    url.searchParams.set('exerciseKey', sourceKey);
    return url.toString();
  }

  private async fetchDetail(sourceKey: string) {
    const response = await this.http.getJson<DetailResponse>(
      this.detailApiUrl(sourceKey),
    );
    return parseQuestionDetailResponse(response);
  }

  private async validateAuthenticatedSession(): Promise<void> {
    const url = new URL('/api/passport/getUserDetail', this.config.baseUrl);
    url.searchParams.set('vid', '9');
    const response = await this.http.getJson<AuthenticationResponse>(url.toString());
    if (response.code !== 0 || !response.data) {
      throw new AuthenticationStoppedError(
        `登录状态校验失败：${response.message || `code ${response.code}`}`,
      );
    }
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
      // A logged-in VIP list otherwise excludes questions the account has
      // already marked as mastered, which makes a full local archive incomplete.
      url.searchParams.set('ignoreMaster', scope === 'free' ? '1' : '0');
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
    const runId = await this.database.createRun(options.scope);

    try {
      if (options.scope === 'vip' || options.missingKeyPointsOnly) {
        await this.validateAuthenticatedSession();
      }
      console.log(`正在获取 ${options.scope} 题目目录…`);
      const listResult = await this.fetchList(options.scope, options.limit);
      const items = listResult.items;
      await this.database.setRunTotal(runId, items.length);
      console.log(
        `目录共 ${listResult.totalCount} 道，本次处理 ${items.length} 道。`,
      );

      for (const [index, item] of items.entries()) {
        const url = this.detailUrl(item.exerciseKey);
        await this.database.addRunItem(runId, item.exerciseKey);
        await this.database.upsertListQuestion(item, url, knownVip(options.scope));

        const shouldSkip = options.missingKeyPointsOnly
          ? await this.database.hasKeyPoints(item.exerciseKey)
          : !options.refresh &&
            (await this.database.hasCompleteAnswer(item.exerciseKey));
        if (shouldSkip) {
          await this.database.markRunItem(runId, item.exerciseKey, 'skipped');
          console.log(`[${index + 1}/${items.length}] 已存在，跳过：${item.title.trim()}`);
          continue;
        }

        try {
          const detail = await this.fetchDetail(item.exerciseKey);
          if (
            options.missingKeyPointsOnly &&
            !this.config.cookie
          ) {
            throw new AuthenticationStoppedError(
              '补采题目要点需要有效会员 Cookie。',
            );
          }
          if (
            Boolean(detail.vipLimit) &&
            !detail.explanation &&
            !detail.pivot
          ) {
            throw new AuthenticationStoppedError(
              '会员题接口未返回答案，采集已停止。请确认 Cookie 有效且当前账号会员仍在有效期内。',
            );
          }
          await this.database.saveDetail(detail, url);
          await this.database.markRunItem(runId, item.exerciseKey, 'success');
          const answerState =
            detail.explanation || detail.pivot ? '含答案' : '答案不可用';
          console.log(
            `[${index + 1}/${items.length}] ${answerState}：${detail.title.trim()}`,
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const status = error instanceof HttpStatusError ? error.status : undefined;
          await this.database.markRunItem(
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

      await this.database.finishRun(runId, 'completed');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.database.finishRun(runId, 'failed', message);
      throw error;
    }
  }
}
