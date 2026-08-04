import type { DetailResponse, QuestionDetail } from './types.js';

const INITIAL_PROPS_MARKER = 'window.g_initialProps';

export function extractAssignedJsonObject(html: string, marker: string): unknown {
  const markerIndex = html.indexOf(marker);
  if (markerIndex < 0) {
    throw new Error(`页面中没有找到 ${marker}`);
  }

  const assignmentIndex = html.indexOf('=', markerIndex + marker.length);
  const objectStart = html.indexOf('{', assignmentIndex + 1);
  if (assignmentIndex < 0 || objectStart < 0) {
    throw new Error(`${marker} 不是有效的对象赋值`);
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = objectStart; index < html.length; index += 1) {
    const character = html[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === '\\') {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }

    if (character === '"') {
      inString = true;
    } else if (character === '{') {
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        return JSON.parse(html.slice(objectStart, index + 1));
      }
    }
  }

  throw new Error(`${marker} 对象没有正确结束`);
}

export function parseQuestionDetail(html: string): QuestionDetail {
  const initialProps = extractAssignedJsonObject(html, INITIAL_PROPS_MARKER) as {
    data?: QuestionDetail;
  };

  if (!initialProps.data?.exerciseKey || !initialProps.data.title) {
    throw new Error('首屏数据中缺少题目标识或标题');
  }

  return initialProps.data;
}

export function parseQuestionDetailResponse(response: DetailResponse): QuestionDetail {
  if (response.code !== 0) {
    throw new Error(`题目详情接口返回异常：${response.message || `code ${response.code}`}`);
  }

  if (!response.data?.exerciseKey || !response.data.title) {
    throw new Error('题目详情接口缺少题目标识或标题');
  }

  return response.data;
}
