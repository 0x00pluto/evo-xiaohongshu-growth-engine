// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** @type {typeof import('../../lib/dex-buddy-sdk')} */
const dexBuddySdk = require('../../lib/dex-buddy-sdk');
/** @type {typeof import('./hash')} */
const hashModule = require('./hash');
/** @type {typeof import('./qr')} */
const qrModule = require('./qr');
/** @type {typeof import('./upload-qiniu')} */
const uploadModule = require('./upload-qiniu');

const { bindGateway, DexModelsError } = dexBuddySdk;
const { contentHash } = hashModule;
const { toQrDataUrl } = qrModule;
const { contentTypeFromPath, uploadAll } = uploadModule;

const FILE_MAX_BYTES = 50 * 1024 * 1024;
const FILL_MAX_IMAGES = 18;
const FILL_MAX_TAGS = 10;
const ALLOWED_TYPES = new Set(['image/png', 'image/webp', 'image/jpeg', 'image/bmp']);

/**
 * @typedef {{
 *   contentHash: string;
 *   url: string;
 *   expiresAt: string;
 * }} PublishFillRecord
 */

/**
 * @param {unknown} err
 * @returns {{ ok: false; code: string; message: string; silenced?: boolean }}
 */
function mapGatewayError(err) {
  const code = err && typeof err === 'object' && typeof /** @type {{ code?: unknown }} */ (err).code === 'string'
    ? /** @type {{ code: string }} */ (err).code
    : '';
  const raw = err instanceof Error && err.message ? err.message : '';
  // 独立跑缺 Key：与写笔记 formatModelError 同口径，不要笼统「没发出去」
  if (code === 'UNAUTHORIZED' && /DEX_BUDDY_API_KEY/.test(raw)) {
    return { ok: false, code, message: `请在本机 .env 填写 DEX_BUDDY_API_KEY（${code}）` };
  }
  if (code === 'NOT_ENTITLED' || code === 'UNAUTHORIZED') {
    return { ok: false, code, message: '没发出去', silenced: true };
  }
  if (code === 'RATE_LIMITED') {
    return { ok: false, code, message: '稍等再试' };
  }
  if (code === 'FILE_NOT_USABLE') {
    return { ok: false, code, message: '有图没传上，请再点发布' };
  }
  if (code === 'CHANNEL_NOT_READY') {
    return { ok: false, code, message: '通道还没准备好' };
  }
  if (code === 'INVALID_BODY' || code === 'NOT_FOUND') {
    return { ok: false, code, message: '这次没做成，请再点发布' };
  }
  const message = err instanceof Error && err.message ? err.message : '这次没做成，请再点发布';
  return { ok: false, code: code || 'SERVER_ERROR', message };
}

/**
 * @typedef {{
 *   ok: true;
 *   title: string;
 *   body: string;
 *   tags: string[];
 *   images: { contentType: string; contentLength: number }[];
 *   absPaths: string[];
 * }} LocalOk
 * @typedef {{ ok: false; code: string; message: string }} LocalErr
 */

/**
 * @param {{ title: string; body: string; topics: string[]; absPaths: string[] }} input
 * @returns {LocalOk | LocalErr}
 */
function validateLocal(input) {
  const title = String(input.title || '').trim();
  const body = String(input.body || '').trim();
  if (!title || !body) {
    return { ok: false, code: 'INVALID_BODY', message: '先写好标题和正文' };
  }
  const paths = Array.isArray(input.absPaths) ? input.absPaths : [];
  if (paths.length < 1) {
    return { ok: false, code: 'INVALID_BODY', message: '至少要有一张图' };
  }
  if (paths.length > FILL_MAX_IMAGES) {
    return { ok: false, code: 'INVALID_BODY', message: '图片不能超过 18 张' };
  }
  /** @type {{ contentType: string; contentLength: number }[]} */
  const images = [];
  for (const abs of paths) {
    if (!abs || !fs.existsSync(abs)) {
      return { ok: false, code: 'INVALID_BODY', message: '有图片找不到了' };
    }
    const st = fs.statSync(abs);
    if (!st.isFile() || st.size <= 0 || st.size >= FILE_MAX_BYTES) {
      return { ok: false, code: 'INVALID_BODY', message: '有图片太大或坏了' };
    }
    const contentType = contentTypeFromPath(abs);
    if (!contentType || !ALLOWED_TYPES.has(contentType)) {
      return { ok: false, code: 'INVALID_BODY', message: '图片只要 png、jpg、webp 或 bmp' };
    }
    images.push({ contentType, contentLength: st.size });
  }
  const tags = Array.isArray(input.topics)
    ? input.topics.map((t) => String(t).trim()).filter(Boolean).slice(0, FILL_MAX_TAGS)
    : [];
  return { ok: true, title, body, tags, images, absPaths: paths };
}

/**
 * @param {PublishFillRecord | null | undefined} record
 * @param {string} hash
 * @param {() => number} [now]
 */
function canReuse(record, hash, now) {
  if (!record || typeof record !== 'object') return false;
  if (record.contentHash !== hash) return false;
  if (typeof record.url !== 'string' || !record.url.trim()) return false;
  if (typeof record.expiresAt !== 'string' || !record.expiresAt.trim()) return false;
  const exp = Date.parse(record.expiresAt);
  if (!Number.isFinite(exp)) return false;
  const t = typeof now === 'function' ? now() : Date.now();
  return exp > t;
}

/**
 * @param {{
 *   ctx: unknown;
 *   title: string;
 *   body: string;
 *   topics: string[];
 *   absPaths: string[];
 *   imageFingerprints: import('./hash').ImageFingerprint[];
 *   existing: PublishFillRecord | null | undefined;
 *   env?: NodeJS.ProcessEnv | Record<string, string | undefined>;
 *   fetch?: typeof fetch;
 *   now?: () => number;
 * }} args
 */
async function runPublishPipeline(args) {
  const local = validateLocal({
    title: args.title,
    body: args.body,
    topics: args.topics,
    absPaths: args.absPaths,
  });
  if (!local.ok) {
    return {
      ok: false,
      code: local.code,
      message: local.message,
    };
  }

  const title = /** @type {LocalOk} */ (local).title;
  const body = /** @type {LocalOk} */ (local).body;
  const tags = /** @type {LocalOk} */ (local).tags;
  const images = /** @type {LocalOk} */ (local).images;
  const absPaths = /** @type {LocalOk} */ (local).absPaths;
  const hash = contentHash({
    title,
    body,
    topics: Array.isArray(args.topics) ? args.topics.map((t) => String(t).trim()).filter(Boolean) : [],
    images: args.imageFingerprints || [],
  });

  if (canReuse(args.existing, hash, args.now)) {
    const url = /** @type {PublishFillRecord} */ (args.existing).url;
    const expiresAt = /** @type {PublishFillRecord} */ (args.existing).expiresAt;
    try {
      return {
        ok: true,
        reused: true,
        url,
        expiresAt,
        contentHash: hash,
        qrDataUrl: toQrDataUrl(url),
        publishFill: { contentHash: hash, url, expiresAt },
      };
    } catch (err) {
      return { ok: false, code: 'SERVER_ERROR', message: err instanceof Error ? err.message : '做不出二维码' };
    }
  }

  let gateway;
  try {
    // 与 bindModels 一致：独立跑必须把合并后的 .env（含 DEX_BUDDY_API_KEY）传下去
    gateway = bindGateway(args.ctx, {
      env: args.env,
      fetch: args.fetch,
    });
  } catch (err) {
    return mapGatewayError(err);
  }

  /** @type {any} */
  let created;
  try {
    created = await gateway.request({
      method: 'POST',
      path: '/v1/plugins/xiaohongshu/fills',
      body: {
        title,
        body,
        tags,
        images,
      },
    });
  } catch (err) {
    return mapGatewayError(err instanceof DexModelsError ? err : err);
  }

  if (
    !created
    || typeof created.resourceToken !== 'string'
    || !Array.isArray(created.uploads)
  ) {
    return { ok: false, code: 'BAD_RESPONSE', message: '这次没做成，请再点发布' };
  }

  const uploaded = await uploadAll(created.uploads, absPaths, { fetch: args.fetch });
  if (!uploaded.ok) {
    return {
      ok: false,
      code: uploaded.code || 'FILE_NOT_USABLE',
      message: uploaded.message || '有图没传上，请再点发布',
    };
  }

  /** @type {any} */
  let ready;
  try {
    ready = await gateway.request({
      method: 'POST',
      path: `/v1/plugins/xiaohongshu/fills/${created.resourceToken}/ready`,
    });
  } catch (err) {
    return mapGatewayError(err instanceof DexModelsError ? err : err);
  }

  if (!ready || typeof ready.url !== 'string' || typeof ready.expiresAt !== 'string') {
    return { ok: false, code: 'BAD_RESPONSE', message: '这次没做成，请再点发布' };
  }

  let qrDataUrl;
  try {
    qrDataUrl = toQrDataUrl(ready.url);
  } catch (err) {
    return { ok: false, code: 'SERVER_ERROR', message: err instanceof Error ? err.message : '做不出二维码' };
  }

  const publishFill = {
    contentHash: hash,
    url: ready.url,
    expiresAt: ready.expiresAt,
  };

  return {
    ok: true,
    reused: false,
    url: ready.url,
    expiresAt: ready.expiresAt,
    contentHash: hash,
    qrDataUrl,
    publishFill,
  };
}

/**
 * @param {string} postDir
 * @param {{ cover?: { path?: string; status?: string }; gallery?: Array<{ path?: string; status?: string }> }} images
 * @returns {string[]}
 */
function resolveAbsImagePaths(postDir, images) {
  /** @type {string[]} */
  const out = [];
  const cover = images && images.cover;
  if (cover && cover.status === '成功' && cover.path) {
    out.push(path.join(postDir, String(cover.path)));
  }
  const gallery = images && Array.isArray(images.gallery) ? images.gallery : [];
  for (const slot of gallery) {
    if (!slot || slot.status !== '成功' || !slot.path) continue;
    out.push(path.join(postDir, String(slot.path)));
  }
  return out;
}

module.exports = {
  canReuse,
  mapGatewayError,
  resolveAbsImagePaths,
  runPublishPipeline,
  validateLocal,
  FILE_MAX_BYTES,
  FILL_MAX_IMAGES,
};
