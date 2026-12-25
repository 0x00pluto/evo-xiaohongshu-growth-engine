'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createRunner } = require('../../src/one-post/run');
const { createStore } = require('../../src/draft/store');
const { allocatePost, touchPost } = require('../../src/one-post/posts');
const { collectImageFingerprints, contentHash } = require('../../src/xiaohongshu-fill/hash');
const { resolveAbsImagePaths } = require('../../src/xiaohongshu-fill/pipeline');
const { visiblePublishImages } = require('../../src/one-post/runner/publish-note');

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'publish-note-'));
}

/**
 * @param {string} postsDir
 * @param {string} promptsDir
 * @param {{ withCover?: boolean }} [opts]
 */
function seedPost(postsDir, promptsDir, opts) {
  const id = allocatePost(postsDir, new Date());
  const postDir = path.join(postsDir, id);
  fs.mkdirSync(postDir, { recursive: true });
  if (opts && opts.withCover) {
    fs.writeFileSync(path.join(postDir, 'cover.png'), Buffer.from([137, 80, 78, 71, 0, 1, 2, 3]));
  }
  const store = createStore(postDir, { promptsDir });
  const state = store.read();
  state.draft = {
    title: '标题足够长了吧',
    body: '正文内容用于发布测试',
    topics: ['测试'],
    coverLine: '',
  };
  if (opts && opts.withCover) {
    // 单封面用例：galleryCount=0，避免默认 1 张配图导致「未齐」
    state.galleryCount = 0;
    state.images.cover = {
      status: '成功',
      path: 'cover.png',
      selected: 0,
      revisedAt: Date.now(),
      versions: [],
      attempts: 0,
      idempotencyKey: '',
    };
  }
  store.write(state);
  touchPost(postsDir, id, state);
  return { id, postDir, store };
}

test('publishNote 无打开稿返回失败', async () => {
  const root = tempRoot();
  const postsDir = path.join(root, 'posts');
  const promptsDir = path.join(root, 'prompts');
  fs.mkdirSync(postsDir, { recursive: true });
  const runner = createRunner({ postsDir, promptsDir, env: {} });
  const result = await runner.publishNote({});
  assert.equal(result.ok, false);
  assert.match(String(result.message), /没有打开/);
});

test('publishNote 无图本地拦住且不要求网关', async () => {
  const root = tempRoot();
  const postsDir = path.join(root, 'posts');
  const promptsDir = path.join(root, 'prompts');
  fs.mkdirSync(postsDir, { recursive: true });
  const runner = createRunner({ postsDir, promptsDir, env: {} });
  const { id } = seedPost(postsDir, promptsDir, { withCover: false });
  const result = await runner.publishNote({ id });
  assert.equal(result.ok, false);
  assert.match(String(result.message), /把每一张图片都补全/);
});

test('publishNote 哈希命中未过期则 reused 且带二维码', async () => {
  const root = tempRoot();
  const postsDir = path.join(root, 'posts');
  const promptsDir = path.join(root, 'prompts');
  fs.mkdirSync(postsDir, { recursive: true });
  const runner = createRunner({ postsDir, promptsDir, env: {} });
  const { id, postDir, store } = seedPost(postsDir, promptsDir, { withCover: true });
  const state = store.read();
  const fps = collectImageFingerprints(postDir, state.images);
  const hash = contentHash({
    title: state.draft.title,
    body: state.draft.body,
    topics: state.draft.topics,
    images: fps,
  });
  state.publishFill = {
    contentHash: hash,
    url: 'https://www.dexbuddy.app/plugins/xiaohongshu/fill/reuse-token',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
  store.write(state);
  touchPost(postsDir, id, state);
  const result = await runner.publishNote({ id });
  assert.equal(result.ok, true);
  assert.equal(result.reused, true);
  assert.equal(result.url, state.publishFill.url);
  assert.match(String(result.qrDataUrl), /^data:image\/svg\+xml/);
});

/**
 * @param {string} postDir
 * @param {string} name
 */
function writePng(postDir, name) {
  fs.writeFileSync(path.join(postDir, name), Buffer.from([137, 80, 78, 71, 0, 1, 2, 3]));
}

/**
 * @param {string} name
 * @returns {{ status: string; path: string; selected: number; revisedAt: number; versions: never[]; attempts: number; idempotencyKey: string }}
 */
function successSlot(name) {
  return {
    status: '成功',
    path: name,
    selected: 0,
    revisedAt: Date.now(),
    versions: [],
    attempts: 0,
    idempotencyKey: '',
  };
}

test('publishNote 只带可见内图，隐藏尾槽不进包', async () => {
  const root = tempRoot();
  const postsDir = path.join(root, 'posts');
  const promptsDir = path.join(root, 'prompts');
  fs.mkdirSync(postsDir, { recursive: true });
  const runner = createRunner({ postsDir, promptsDir, env: {} });
  const { id, postDir, store } = seedPost(postsDir, promptsDir, { withCover: true });
  writePng(postDir, 'gallery-01.png');
  writePng(postDir, 'gallery-02.png');
  const state = store.read();
  state.galleryCount = 1;
  state.images.gallery = [successSlot('gallery-01.png'), successSlot('gallery-02.png')];
  const visible = visiblePublishImages(state);
  assert.equal(visible.gallery.length, 1);
  assert.equal(visible.gallery[0].path, 'gallery-01.png');
  const fps = collectImageFingerprints(postDir, visible);
  assert.deepEqual(fps.map((item) => item.path), ['cover.png', 'gallery-01.png']);
  const absPaths = resolveAbsImagePaths(postDir, visible);
  assert.deepEqual(absPaths.map((item) => path.basename(item)), ['cover.png', 'gallery-01.png']);

  const hash = contentHash({
    title: state.draft.title,
    body: state.draft.body,
    topics: state.draft.topics,
    images: fps,
  });
  state.publishFill = {
    contentHash: hash,
    url: 'https://www.dexbuddy.app/plugins/xiaohongshu/fill/visible-only',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
  store.write(state);
  touchPost(postsDir, id, state);
  const hiddenTail = await runner.publishNote({ id });
  assert.equal(hiddenTail.ok, true);
  assert.equal(hiddenTail.reused, true);

  const added = store.read();
  added.galleryCount = 2;
  const addedVisible = visiblePublishImages(added);
  const addedFps = collectImageFingerprints(postDir, addedVisible);
  assert.deepEqual(addedFps.map((item) => item.path), ['cover.png', 'gallery-01.png', 'gallery-02.png']);
  added.publishFill = {
    contentHash: hash,
    url: 'https://www.dexbuddy.app/plugins/xiaohongshu/fill/visible-only',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
  store.write(added);
  touchPost(postsDir, id, added);
  const afterAdd = await runner.publishNote({ id });
  assert.equal(afterAdd.ok, false);
  assert.match(String(afterAdd.message), /DEX_BUDDY_API_KEY|没发出去|发布/);
});
