import fs from 'node:fs';
import path from 'node:path';
import type { ExportFormat, StoredQuestion } from './types.js';
import type { CrawlerStore } from './store.js';

function yamlString(value: string): string {
  return JSON.stringify(value);
}

function toMarkdown(question: StoredQuestion): string {
  const options = question.options
    ? `\n## 选项\n\n\`\`\`json\n${JSON.stringify(question.options, null, 2)}\n\`\`\`\n`
    : '';
  const description = question.description
    ? `\n## 题目描述\n\n${question.description}\n`
    : '';
  const explanation = question.explanation
    ? `\n## 参考答案\n\n${question.explanation}\n`
    : '\n## 参考答案\n\n暂未获取。\n';
  const keyPoints = question.keyPoints
    ? `\n## 题目要点\n\n${question.keyPoints}\n`
    : '';

  return `---
sourceKey: ${yamlString(question.sourceKey)}
sourceUrl: ${yamlString(question.sourceUrl)}
title: ${yamlString(question.title)}
category: ${yamlString(question.category ?? '')}
difficulty: ${question.difficulty ?? 'null'}
isVip: ${question.isVip}
accessLevel: ${question.accessLevel}
sourceUpdatedAt: ${yamlString(question.sourceUpdatedAt ?? '')}
collectedAt: ${yamlString(question.lastCollectedAt)}
---

# ${question.title}
${description}${options}${explanation}${keyPoints}`;
}

export async function exportData(
  database: CrawlerStore,
  dataDir: string,
  format: ExportFormat,
): Promise<{ jsonPath?: string; markdownDir?: string; count: number }> {
  const questions = await database.getAllQuestions();
  const exportsDir = path.join(dataDir, 'exports');
  fs.mkdirSync(exportsDir, { recursive: true });

  const result: { jsonPath?: string; markdownDir?: string; count: number } = {
    count: questions.length,
  };

  if (format === 'json' || format === 'all') {
    const jsonPath = path.join(exportsDir, 'questions.json');
    fs.writeFileSync(jsonPath, JSON.stringify(questions, null, 2), 'utf8');
    result.jsonPath = jsonPath;
  }

  if (format === 'markdown' || format === 'all') {
    const markdownDir = path.join(exportsDir, 'markdown');
    fs.mkdirSync(markdownDir, { recursive: true });
    for (const question of questions) {
      fs.writeFileSync(
        path.join(markdownDir, `${question.sourceKey}.md`),
        toMarkdown(question),
        'utf8',
      );
    }
    result.markdownDir = markdownDir;
  }

  return result;
}
