'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { DexModelsError } = require('../../lib/dex-buddy-sdk');
const {
  mapGatewayError,
  runPublishPipeline,
} = require('../../src/xiaohongshu-fill/pipeline');
const { collectImageFingerprints } = require('../../src/xiaohongshu-fill/hash');

/**
 * @returns {string}
 */
function tempPng() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fill-pipe-'));
  const abs = path.join(dir, 'cover.png');
  // 最小合法 png 头 + 几字节，够过本地校验
  fs.writeFileSync(abs, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]));
  return abs;
}

test('mapGatewayError 缺 Key 提示填 DEX_BUDDY_API_KEY', () => {
  const err = new DexModelsError(
    'UNAUTHORIZED',
    '独立运行需要环境变量 DEX_BUDDY_API_KEY（账号里的用户 API Key，dbh_sk_ 开头）。',
    401,
  );
  const mapped = mapGatewayError(err);
  assert.equal(mapped.ok, false);
  assert.equal(mapped.code, 'UNAUTHORIZED');
  assert.match(mapped.message, /DEX_BUDDY_API_KEY/);
  assert.equal(mapped.message.includes('没发出去'), false);
  assert.equal(mapped.silenced, undefined);
});

test('mapGatewayError 宿主未授权仍是没发出去', () => {
  const err = new DexModelsError('UNAUTHORIZED', '会话失效', 401);
  const mapped = mapGatewayError(err);
  assert.equal(mapped.message, '没发出去');
  assert.equal(mapped.silenced, true);
});

test('runPublishPipeline 独立跑缺 Key 返回可读提示', async () => {
  const abs = tempPng();
  const result = await runPublishPipeline({
    ctx: undefined,
    title: '标题足够长了吧',
    body: '正文内容用于发布测试',
    topics: ['测试'],
    absPaths: [abs],
    imageFingerprints: [{ name: 'cover.png', sha256: crypto.createHash('sha256').update('x').digest('hex') }],
    existing: null,
    env: {},
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'UNAUTHORIZED');
  assert.match(String(result.message), /DEX_BUDDY_API_KEY/);
  assert.equal(String(result.message).includes('没发出去'), false);
});

test('runPublishPipeline 独立跑把 env Key 带到 Authorization', async () => {
  const abs = tempPng();
  const postDir = path.dirname(abs);
  /** @type {string[]} */
  const authHeaders = [];
  /** @type {(input: string, init?: RequestInit) => Promise<Response>} */
  const fetchMock = async (input, init) => {
    const url = String(input);
    const headers = init && init.headers ? /** @type {Record<string, string>} */ (init.headers) : {};
    if (url.includes('/v1/plugins/xiaohongshu/fills') && !url.includes('/ready')) {
      authHeaders.push(String(headers.Authorization || ''));
      return new Response(JSON.stringify({
        resourceToken: 'tok-1',
        uploads: [{
          key: 'k1',
          uploadUrl: 'https://upload.example/put',
          token: 'uptoken',
          contentType: 'image/png',
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/upload.example/')) {
      return new Response('{}', { status: 200 });
    }
    if (url.includes('/ready')) {
      authHeaders.push(String(headers.Authorization || ''));
      return new Response(JSON.stringify({
        url: 'https://www.dexbuddy.app/plugins/xiaohongshu/fill/abc',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('not found', { status: 404 });
  };

  const fps = collectImageFingerprints(postDir, {
    cover: { path: 'cover.png', status: '成功' },
    gallery: [],
  });

  const result = await runPublishPipeline({
    ctx: undefined,
    title: '标题足够长了吧',
    body: '正文内容用于发布测试',
    topics: ['测试'],
    absPaths: [abs],
    imageFingerprints: fps,
    existing: null,
    env: { DEX_BUDDY_API_KEY: 'dbh_sk_test_key' },
    fetch: fetchMock,
  });

  assert.equal(result.ok, true);
  assert.equal(result.reused, false);
  assert.ok(authHeaders.length >= 2);
  for (const h of authHeaders) {
    assert.equal(h, 'Bearer dbh_sk_test_key');
  }
});
