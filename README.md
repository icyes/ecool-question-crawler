# Ecool 题目本地采集器

用于把 `fe.ecool.fun` 的题目目录、题目内容和当前账号有权查看的答案保存到本地。项目默认使用 SQLite 作为采集主库，并支持导出 JSON 与 Markdown。

## 数据范围

保存的题目字段包括：

- `exerciseKey`、来源 URL
- 标题、题型、渲染类型、难度
- 题目描述、选项
- 参考答案、题目要点
- 是否 VIP、答案访问状态
- 网站创建/更新时间、本地采集时间
- 内容哈希、采集任务状态和失败原因

Cookie、CSRF Token 和用户资料不会写入 SQLite、JSON、Markdown 或日志。

## 请求策略

- 单并发顺序采集
- 默认每次请求间隔随机 2–5 秒
- 最小间隔强制不低于 1 秒
- `429` 和服务器错误自动指数退避
- `401`、`403` 立即停止，避免持续请求
- SQLite 记录成功、跳过和失败状态

随机延迟用于降低服务器压力，不能保证请求不会被服务器识别。请仅采集自己有权访问的内容，并遵守网站规则。

## 环境要求

- Node.js 22 或更高版本
- npm

## 安装

```powershell
cd D:\workspace\icecred\ecool-question-crawler
npm install
```

## 采集公开免费题

先用少量题目验证：

```powershell
$env:ECOOL_LIMIT = "3"
npm run crawl:free
Remove-Item Env:ECOOL_LIMIT
```

确认正常后采集全部免费题：

```powershell
npm run crawl:free
```

## 使用会员登录状态

程序只从当前进程的 `ECOOL_COOKIE` 环境变量读取 Cookie，不要把 Cookie 写进源码、命令参数或提交到 Git。

推荐在浏览器复制 Cookie 后执行：

```powershell
$env:ECOOL_COOKIE = Get-Clipboard
$env:ECOOL_LIMIT = "3"
npm run crawl:vip
```

确认权限和数据结果后再决定是否扩大范围。使用完立即清除：

```powershell
Remove-Item Env:ECOOL_COOKIE
Remove-Item Env:ECOOL_LIMIT -ErrorAction SilentlyContinue
```

可用范围：

- `free`：免费题
- `vip`：VIP 题，必须设置 `ECOOL_COOKIE`
- `all`：全部目录；有 Cookie 时会保存当前账号有权查看的答案

`--refresh` 会重新请求已经有完整答案的题目：

```powershell
$env:ECOOL_LIMIT = "3"
$env:ECOOL_REFRESH = "true"
npm run crawl:free
Remove-Item Env:ECOOL_LIMIT, Env:ECOOL_REFRESH
```

只补采缺失的“题目要点”（需要有效会员 Cookie）：

```powershell
$env:ECOOL_COOKIE = Get-Clipboard
npm run crawl:free-keypoints
Remove-Item Env:ECOOL_COOKIE
```

该模式会跳过已有题目要点的记录，可在中断后安全续跑，并在开始前校验登录状态。

也可以绕过 npm 的平台参数转发差异，直接调用入口：

```powershell
npx tsx src/cli.ts crawl --scope free --limit 3
```

## 查看统计

```powershell
npm run stats
```

## 导出数据

同时导出 JSON 和 Markdown：

```powershell
npm run export
```

也可以只导出一种格式：

```powershell
$env:ECOOL_EXPORT_FORMAT = "json"
npm run export
$env:ECOOL_EXPORT_FORMAT = "markdown"
npm run export
Remove-Item Env:ECOOL_EXPORT_FORMAT
```

默认目录：

```text
data/
├── ecool.db
└── exports/
    ├── questions.json
    └── markdown/
        └── <exerciseKey>.md
```

## 配置

| 环境变量 | 默认值 | 说明 |
|---|---:|---|
| `ECOOL_COOKIE` | 空 | 当前登录会话，仅运行时读取 |
| `ECOOL_DATA_DIR` | `./data` | SQLite 和导出目录 |
| `ECOOL_DELAY_MIN_MS` | `2000` | 最小随机间隔 |
| `ECOOL_DELAY_MAX_MS` | `5000` | 最大随机间隔 |
| `ECOOL_MAX_RETRIES` | `3` | 网络错误最大重试次数 |
| `ECOOL_PAGE_SIZE` | `500` | 目录接口分页大小 |
| `ECOOL_REQUEST_TIMEOUT_MS` | `30000` | 单次请求超时 |
| `ECOOL_SCOPE` | `free` | `all`、`free` 或 `vip` |
| `ECOOL_LIMIT` | 空 | 本次最多处理题目数 |
| `ECOOL_REFRESH` | `false` | 是否刷新已有完整答案 |
| `ECOOL_MISSING_KEY_POINTS_ONLY` | `false` | 只补采缺失的题目要点，必须提供 Cookie |
| `ECOOL_EXPORT_FORMAT` | `all` | 导出格式 |

## SQLite 与 MySQL

SQLite 表名和字段名已经按照后续 MySQL 导入设计。MySQL 基础建表文件位于 `schema/mysql.sql`。

后续同步时使用 `(source_site, source_key)` 作为唯一键：

1. 从 SQLite 分批读取题目；
2. 使用 `INSERT ... ON DUPLICATE KEY UPDATE` 写入 MySQL；
3. 通过 `content_hash` 和 `answer_hash` 跳过未变化内容；
4. 先同步 `questions`，再同步 `question_answers`。

## 开发检查

```powershell
npm run typecheck
npm test
```
