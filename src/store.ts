import type {
  CrawlScope,
  ListQuestion,
  QuestionDetail,
  StoredQuestion,
} from './types.js';

export type Awaitable<T> = T | Promise<T>;

export interface CrawlerStore {
  createRun(scope: CrawlScope): Awaitable<number>;
  setRunTotal(runId: number, totalCount: number): Awaitable<void>;
  finishRun(
    runId: number,
    status: 'completed' | 'failed',
    error?: string,
  ): Awaitable<void>;
  addRunItem(runId: number, sourceKey: string): Awaitable<void>;
  markRunItem(
    runId: number,
    sourceKey: string,
    status: 'success' | 'skipped' | 'failed',
    error?: string,
    httpStatus?: number,
  ): Awaitable<void>;
  upsertListQuestion(
    item: ListQuestion,
    sourceUrl: string,
    knownVip: boolean | null,
  ): Awaitable<void>;
  hasCompleteAnswer(sourceKey: string): Awaitable<boolean>;
  hasKeyPoints(sourceKey: string): Awaitable<boolean>;
  saveDetail(detail: QuestionDetail, sourceUrl: string): Awaitable<void>;
  getStats(): Awaitable<Record<string, number>>;
  getAllQuestions(): Awaitable<StoredQuestion[]>;
  close(): Awaitable<void>;
}
