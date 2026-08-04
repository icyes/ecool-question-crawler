export type CrawlScope = 'all' | 'free' | 'vip';
export type ExportFormat = 'json' | 'markdown' | 'all';
export type AccessLevel = 'public' | 'vip' | 'locked' | 'missing';

export interface ListQuestion {
  exerciseKey: string;
  category: string | null;
  title: string;
  level: number | null;
  createAt: string | null;
  updateAt: string | null;
}

export interface ListResponse {
  code: number;
  message: string;
  data: {
    list: ListQuestion[];
    totalCount: number;
  };
}

export interface DetailResponse {
  code: number;
  message: string;
  data: QuestionDetail | null;
}

export interface QuestionDetail {
  id?: number;
  exerciseKey: string;
  category?: string | null;
  renderType?: string | null;
  title: string;
  desc?: string | null;
  options?: unknown;
  explanation?: string | null;
  pivot?: string | null;
  vipLimit?: number | boolean | null;
  level?: number | null;
  createAt?: string | null;
  updateAt?: string | null;
}

export interface CrawlerConfig {
  baseUrl: string;
  dataDir: string;
  databasePath: string;
  databaseUrl: string;
  cookie: string;
  delayMinMs: number;
  delayMaxMs: number;
  maxRetries: number;
  pageSize: number;
  requestTimeoutMs: number;
}

export interface CrawlOptions {
  scope: CrawlScope;
  limit?: number;
  refresh: boolean;
  missingKeyPointsOnly: boolean;
}

export interface StoredQuestion {
  id: number;
  sourceKey: string;
  sourceUrl: string;
  title: string;
  category: string | null;
  renderType: string | null;
  difficulty: number | null;
  description: string | null;
  options: unknown;
  isVip: boolean;
  sourceCreatedAt: string | null;
  sourceUpdatedAt: string | null;
  firstCollectedAt: string;
  lastCollectedAt: string;
  explanation: string | null;
  keyPoints: string | null;
  hasAnswer: boolean;
  accessLevel: AccessLevel;
  answerFetchedAt: string | null;
}
