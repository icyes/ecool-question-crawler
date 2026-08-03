import type { CrawlerConfig } from './types.js';

export class HttpStatusError extends Error {
  constructor(
    public readonly status: number,
    public readonly url: string,
    message: string,
  ) {
    super(message);
    this.name = 'HttpStatusError';
  }
}

export class AuthenticationStoppedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthenticationStoppedError';
  }
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function randomInteger(minimum: number, maximum: number): number {
  return Math.floor(Math.random() * (maximum - minimum + 1)) + minimum;
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number.parseInt(value, 10);
  if (Number.isFinite(seconds)) return seconds * 1_000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

export class PoliteHttpClient {
  private requestCount = 0;

  constructor(private readonly config: CrawlerConfig) {}

  private async waitBeforeRequest(): Promise<void> {
    if (this.requestCount === 0) return;
    const delay = randomInteger(
      this.config.delayMinMs,
      this.config.delayMaxMs,
    );
    await sleep(delay);
  }

  async getText(url: string): Promise<string> {
    const response = await this.get(url);
    return response.text();
  }

  async getJson<T>(url: string): Promise<T> {
    const response = await this.get(url);
    return (await response.json()) as T;
  }

  private async get(url: string): Promise<Response> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.config.maxRetries; attempt += 1) {
      await this.waitBeforeRequest();
      this.requestCount += 1;

      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        this.config.requestTimeoutMs,
      );

      try {
        const headers: Record<string, string> = {
          accept: 'application/json,text/html;q=0.9,*/*;q=0.8',
          'user-agent': 'icecred-learning-crawler/0.1 (local study use)',
        };
        if (this.config.cookie) headers.cookie = this.config.cookie;

        const response = await fetch(url, {
          method: 'GET',
          headers,
          redirect: 'follow',
          signal: controller.signal,
        });

        if (response.status === 401 || response.status === 403) {
          throw new AuthenticationStoppedError(
            `服务器返回 ${response.status}，采集已停止，请检查登录状态或访问权限`,
          );
        }

        if (response.ok) return response;

        const statusError = new HttpStatusError(
          response.status,
          url,
          `请求失败：HTTP ${response.status}`,
        );

        if (response.status === 429 || response.status >= 500) {
          lastError = statusError;
          if (attempt < this.config.maxRetries) {
            const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
            const backoff =
              retryAfter ??
              2 ** attempt * this.config.delayMaxMs +
                randomInteger(500, 1_500);
            await sleep(backoff);
            continue;
          }
        }

        throw statusError;
      } catch (error) {
        if (error instanceof AuthenticationStoppedError) throw error;
        if (error instanceof HttpStatusError && error.status < 500) throw error;
        lastError = error;
        if (attempt >= this.config.maxRetries) break;
        await sleep(
          2 ** attempt * this.config.delayMaxMs + randomInteger(500, 1_500),
        );
      } finally {
        clearTimeout(timeout);
      }
    }

    const message = lastError instanceof Error ? lastError.message : '未知错误';
    throw new Error(`请求多次重试后仍失败：${message}`);
  }
}
