import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractAssignedJsonObject,
  parseQuestionDetail,
  parseQuestionDetailResponse,
} from '../src/parser.js';

test('extractAssignedJsonObject supports braces and escaped quotes in strings', () => {
  const html = `<script>window.g_initialProps = {"data":{"title":"a { b \\\"c\\\" }","exerciseKey":"key"}};</script>`;
  assert.deepEqual(extractAssignedJsonObject(html, 'window.g_initialProps'), {
    data: { title: 'a { b "c" }', exerciseKey: 'key' },
  });
});

test('parseQuestionDetail returns structured page data', () => {
  const html = `<script>window.g_initialProps = {"data":{"exerciseKey":"abc","title":"测试题","vipLimit":0,"explanation":"答案"}};</script>`;
  const detail = parseQuestionDetail(html);
  assert.equal(detail.exerciseKey, 'abc');
  assert.equal(detail.explanation, '答案');
});

test('parseQuestionDetail rejects pages without initial props', () => {
  assert.throws(() => parseQuestionDetail('<html></html>'), /没有找到/);
});

test('parseQuestionDetailResponse returns API detail data', () => {
  const detail = parseQuestionDetailResponse({
    code: 0,
    message: 'ok',
    data: {
      exerciseKey: 'vip-key',
      title: 'VIP question',
      vipLimit: 1,
      explanation: 'answer',
    },
  });
  assert.equal(detail.exerciseKey, 'vip-key');
  assert.equal(detail.explanation, 'answer');
});

test('parseQuestionDetailResponse rejects unsuccessful API responses', () => {
  assert.throws(
    () =>
      parseQuestionDetailResponse({
        code: 40101,
        message: 'login required',
        data: null,
      }),
    /login required/,
  );
});
