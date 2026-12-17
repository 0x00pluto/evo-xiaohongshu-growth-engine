'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { contentHash, collectImageFingerprints } = require('../../src/xiaohongshu-fill/hash');
const { toQrDataUrl, encodeMatrix } = require('../../src/xiaohongshu-fill/qr');
const { validateLocal, canReuse } = require('../../src/xiaohongshu-fill/pipeline');

test('内容哈希随标题正文话题与图指纹变化', () => {
  const a = contentHash({
    title: '标题',
    body: '正文',
    topics: ['话题'],
    images: [{ path: 'cover.png', size: 10, mtimeMs: 1 }],
  });
  const b = contentHash({
    title: '标题',
    body: '正文改了',
    topics: ['话题'],
    images: [{ path: 'cover.png', size: 10, mtimeMs: 1 }],
  });
  assert.notEqual(a, b);
  assert.equal(a.length, 64);
});

test('collectImageFingerprints 封面优先且跳过空槽', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fill-hash-'));
  fs.writeFileSync(path.join(root, 'cover.png'), Buffer.from([1, 2, 3]));
  fs.writeFileSync(path.join(root, 'gallery-01.png'), Buffer.from([4, 5, 6, 7]));
  const fps = collectImageFingerprints(root, {
    cover: { status: '成功', path: 'cover.png' },
    gallery: [
      { status: '空', path: '' },
      { status: '成功', path: 'gallery-01.png' },
    ],
  });
  assert.equal(fps.length, 2);
  assert.equal(fps[0].path, 'cover.png');
  assert.equal(fps[1].path, 'gallery-01.png');
});

test('二维码 data URL 含传入链接', () => {
  const url = 'https://www.dexbuddy.app/plugins/xiaohongshu/fill/tokentest123456';
  const dataUrl = toQrDataUrl(url);
  assert.match(dataUrl, /^data:image\/svg\+xml/);
  assert.match(dataUrl, /svg/);
  const matrix = encodeMatrix(url);
  assert.ok(matrix.length >= 21);
});

test('validateLocal 拦住无图与空标题', () => {
  const empty = validateLocal({ title: '', body: 'x', topics: [], absPaths: [] });
  assert.equal(empty.ok, false);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fill-val-'));
  const img = path.join(root, 'cover.png');
  fs.writeFileSync(img, Buffer.from([1, 2, 3, 4]));
  const noTitle = validateLocal({ title: '', body: '正文', topics: [], absPaths: [img] });
  assert.equal(noTitle.ok, false);
  const ok = validateLocal({ title: '标题', body: '正文', topics: ['a', 'b'], absPaths: [img] });
  assert.equal(ok.ok, true);
  assert.equal(ok.images.length, 1);
  assert.equal(ok.images[0].contentType, 'image/png');
  const bmp = path.join(root, 'gallery-01-1.bmp');
  const jfif = path.join(root, 'gallery-01-2.jfif');
  fs.writeFileSync(bmp, Buffer.from([1]));
  fs.writeFileSync(jfif, Buffer.from([2]));
  const typed = validateLocal({
    title: '标题',
    body: '正文',
    topics: [],
    absPaths: [bmp, jfif],
  });
  assert.equal(typed.ok, true);
  if (typed.ok) {
    assert.equal(typed.images[0].contentType, 'image/bmp');
    assert.equal(typed.images[1].contentType, 'image/jpeg');
  }
});

test('canReuse 要求哈希相同且未过期', () => {
  const now = () => Date.parse('2026-12-15T12:00:00.000Z');
  assert.equal(canReuse({
    contentHash: 'abc',
    url: 'https://example.com/x',
    expiresAt: '2026-12-15T14:00:00.000Z',
  }, 'abc', now), true);
  assert.equal(canReuse({
    contentHash: 'abc',
    url: 'https://example.com/x',
    expiresAt: '2026-12-15T11:00:00.000Z',
  }, 'abc', now), false);
  assert.equal(canReuse({
    contentHash: 'abc',
    url: 'https://example.com/x',
    expiresAt: '2026-12-15T14:00:00.000Z',
  }, 'other', now), false);
});
