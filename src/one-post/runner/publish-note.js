// @ts-check
'use strict';

const path = require('node:path');

/** @type {typeof import('../../draft/store')} */
const storeModule = require('../../draft/store');
/** @type {typeof import('../posts')} */
const postsModule = require('../posts');
/** @type {typeof import('../../xiaohongshu-fill/hash')} */
const hashModule = require('../../xiaohongshu-fill/hash');
/** @type {typeof import('../../xiaohongshu-fill/pipeline')} */
const pipelineModule = require('../../xiaohongshu-fill/pipeline');
/** @type {typeof import('../../xiaohongshu-fill/qr')} */
const qrModule = require('../../xiaohongshu-fill/qr');

const { createStore } = storeModule;
const { arePublishImagesComplete, hasPost } = postsModule;
const { collectImageFingerprints } = hashModule;
const { runPublishPipeline, resolveAbsImagePaths } = pipelineModule;
const { toQrDataUrl } = qrModule;

const IMAGES_INCOMPLETE_MESSAGE = '把每一张图片都补全';

/**
 * 发布只带封面和当前可见内图。隐藏尾槽仍留在稿里，但不进指纹和上传路径。
 * @param {import('../../draft/store').DraftState} state
 * @returns {{ cover?: { path?: string; status?: string }; gallery: Array<{ path?: string; status?: string }> }}
 */
function visiblePublishImages(state) {
  const galleryCount = Number(state && state.galleryCount);
  const expected = Number.isInteger(galleryCount) && galleryCount >= 0 ? galleryCount : 0;
  const images = state && state.images ? state.images : { cover: undefined, gallery: [] };
  const gallery = Array.isArray(images.gallery) ? images.gallery.slice(0, expected) : [];
  return {
    cover: images.cover,
    gallery,
  };
}

/**
 * @param {import('./context').RunnerCtx} ctx
 */
function attachPublishNote(ctx) {
  const { postsDir, promptsDir, userAlbumsDir, options, fetchImpl, readEnv } = ctx;

  /**
   * @param {Record<string, unknown>} payload
   */
  async function publishNote(payload) {
    const source = payload && typeof payload === 'object' ? payload : {};
    const id = typeof source.id === 'string' ? source.id.trim() : '';

    /** @type {string} */
    let postDir = '';
    /** @type {ReturnType<typeof createStore> | null} */
    let store = null;
    /** @type {import('../../draft/store').DraftState | null} */
    let state = null;

    if (id) {
      if (!hasPost(postsDir, id)) return { ok: false, code: 'NOT_FOUND', message: '没有这一篇' };
      postDir = path.join(postsDir, id);
      store = createStore(postDir, { promptsDir, userAlbumsDir });
      state = store.read();
    } else {
      if (!ctx.store || !ctx.currentDir) {
        return { ok: false, code: 'INVALID_BODY', message: '没有打开的笔记' };
      }
      postDir = ctx.currentDir;
      store = ctx.store;
      state = store.read();
    }

    const draft = state.draft;
    const title = draft && typeof draft.title === 'string' ? draft.title : '';
    const body = draft && typeof draft.body === 'string' ? draft.body : '';
    const topics = draft && Array.isArray(draft.topics)
      ? draft.topics.map((topic) => String(topic))
      : [];
    if (!arePublishImagesComplete(postDir, state)) {
      return { ok: false, code: 'INVALID_BODY', message: IMAGES_INCOMPLETE_MESSAGE };
    }

    const publishImages = visiblePublishImages(state);
    const absPaths = resolveAbsImagePaths(postDir, publishImages);
    const imageFingerprints = collectImageFingerprints(postDir, publishImages);
    const existing = state.publishFill && state.publishFill.url
      ? state.publishFill
      : null;

    const env = typeof readEnv === 'function'
      ? readEnv()
      : (options.env || {});
    const result = await runPublishPipeline({
      ctx: options.ctx,
      title,
      body,
      topics,
      absPaths,
      imageFingerprints,
      existing,
      env,
      fetch: fetchImpl,
      now: () => (typeof ctx.now === 'function' ? ctx.now().getTime() : Date.now()),
    });

    if (!result.ok) {
      return {
        ok: false,
        code: result.code,
        message: result.message,
        silenced: Boolean(/** @type {{ silenced?: boolean }} */ (result).silenced),
      };
    }

    if (!result.reused && result.publishFill && store) {
      const next = store.read();
      next.publishFill = {
        contentHash: result.publishFill.contentHash,
        url: result.publishFill.url,
        expiresAt: result.publishFill.expiresAt,
      };
      store.write(next);
      // 当前打开的同一篇：同步会话 store 读盘后的视图由下次 loadLatest 拉齐
    }

    let qrDataUrl = result.qrDataUrl;
    if (!qrDataUrl && result.url) {
      try {
        qrDataUrl = toQrDataUrl(result.url);
      } catch {
        return { ok: false, code: 'SERVER_ERROR', message: '做不出二维码' };
      }
    }

    return {
      ok: true,
      reused: Boolean(result.reused),
      url: result.url,
      expiresAt: result.expiresAt,
      contentHash: result.contentHash,
      qrDataUrl,
    };
  }

  return { publishNote };
}

module.exports = {
  attachPublishNote,
  visiblePublishImages,
};
