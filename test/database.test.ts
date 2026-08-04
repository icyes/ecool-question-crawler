import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CrawlerDatabase } from '../src/database.js';

test('database stores question and answer as an idempotent snapshot', () => {
  const temporaryDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ecool-crawler-test-'),
  );
  const database = new CrawlerDatabase(
    path.join(temporaryDirectory, 'test.db'),
  );

  try {
    database.saveDetail(
      {
        exerciseKey: '00000000-0000-0000-0000-000000000001',
        title: '测试题',
        category: 'QA',
        renderType: 'md',
        level: 2.5,
        desc: '描述',
        explanation: '第一版答案',
        pivot: '要点',
        vipLimit: 0,
        createAt: '2026-01-01T00:00:00.000Z',
        updateAt: '2026-01-02T00:00:00.000Z',
      },
      'https://example.test/topic/1',
    );

    database.saveDetail(
      {
        exerciseKey: '00000000-0000-0000-0000-000000000001',
        title: '测试题（更新）',
        category: 'QA',
        renderType: 'md',
        level: 3,
        desc: '更新后的描述',
        explanation: '第二版答案',
        pivot: '新要点',
        vipLimit: 0,
        createAt: '2026-01-01T00:00:00.000Z',
        updateAt: '2026-01-03T00:00:00.000Z',
      },
      'https://example.test/topic/1',
    );

    const questions = database.getAllQuestions();
    assert.equal(questions.length, 1);
    assert.equal(questions[0].title, '测试题（更新）');
    assert.equal(questions[0].explanation, '第二版答案');
    assert.equal(database.hasKeyPoints(questions[0].sourceKey), true);
    assert.equal(questions[0].difficulty, 3);
    assert.deepEqual(database.getStats(), {
      total: 1,
      vip: 0,
      free: 1,
      withAnswer: 1,
      locked: 0,
    });
  } finally {
    database.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test('database records a locked VIP answer without storing credentials', () => {
  const temporaryDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ecool-crawler-test-'),
  );
  const database = new CrawlerDatabase(
    path.join(temporaryDirectory, 'test.db'),
  );

  try {
    database.saveDetail(
      {
        exerciseKey: '00000000-0000-0000-0000-000000000002',
        title: '会员测试题',
        vipLimit: 1,
        explanation: '',
        pivot: '',
      },
      'https://example.test/topic/2',
    );

    const [question] = database.getAllQuestions();
    assert.equal(question.isVip, true);
    assert.equal(database.hasKeyPoints(question.sourceKey), false);
    assert.equal(question.hasAnswer, false);
    assert.equal(question.accessLevel, 'locked');
  } finally {
    database.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
