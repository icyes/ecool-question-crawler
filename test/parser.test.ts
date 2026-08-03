import assert from 'node:assert/strict';
import test from 'node:test';
import { extractAssignedJsonObject, parseQuestionDetail } from '../src/parser.js';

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
