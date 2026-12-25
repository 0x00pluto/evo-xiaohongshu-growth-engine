// @ts-check
'use strict';

/** @type {typeof import('../model-error')} */
const modelErrorModule = require('../model-error');
/** @type {typeof import('../../prompts/fill')} */
const fillModule = require('../../prompts/fill');
/** @type {typeof import('../../draft/validate')} */
const validateModule = require('../../draft/validate');
/** @type {typeof import('../../upload-refs/rules')} */
const uploadRefRules = require('../../upload-refs/rules');

const { formatModelError } = modelErrorModule;
const { embedEditablePrompt, extractEditablePrompt } = fillModule;
const { basisEqual, basisFrom } = validateModule;
const { emptySlotPick } = uploadRefRules;

/**
 * @typedef {import('../../draft/store').DraftState} DraftState
 * @typedef {{ slot: 'cover'; index: 0 } | { slot: 'gallery'; index: number }} ImageOnly
 */

/**
 * @param {unknown} err
 * @param {string} fallback
 * @returns {string}
 */
function errorMessage(err, fallback) {
  return formatModelError(err, fallback);
}

/**
 * @param {unknown} err
 * @returns {boolean}
 */
function isSceneLengthError(err) {
  return /画面应为 \d+ 张，模型返回了 \d+ 张/.test(errorMessage(err, ''));
}

/**
 * @param {unknown} err
 * @returns {boolean}
 */
function isSceneDuplicateError(err) {
  return errorMessage(err, '') === '这一张的画面重复了';
}

/**
 * @param {unknown} err
 * @returns {boolean}
 */
function isSceneRetryableError(err) {
  return isSceneLengthError(err) || isSceneDuplicateError(err);
}

/**
 * 策划缺必填上图字段、空句、重复句时允许再调一次。
 * @param {unknown} err
 * @returns {boolean}
 */
function isPlanRetryableError(err) {
  const text = errorMessage(err, '');
  return /策划字段不完整|策划那一句是空的|策划那一句重复了|策划句子应为/.test(text);
}

/**
 * @param {unknown} err
 * @param {number} fallback
 * @returns {number}
 */
function sceneLengthFromError(err, fallback) {
  const match = errorMessage(err, '').match(/模型返回了 (\d+) 张/);
  if (!match) return fallback;
  return Number(match[1]);
}

/**
 * @param {DraftState} state
 * @returns {string}
 */
function promptsBlockReason(state) {
  if (!state.draft) return '还没有稿面';
  if (!state.prompts.cover.trim()) return '封面提示词是空的';
  if (state.prompts.gallery.some((item) => !String(item).trim())) return '有配图提示词是空的';
  return '';
}

/**
 * @param {Record<string, unknown> | null | undefined} source
 * @returns {ImageOnly | null}
 */
function requestedSlot(source) {
  const slot = source && source.slot;
  const index = Number(source && source.index);
  if (slot === 'cover') return { slot: 'cover', index: 0 };
  if (slot === 'gallery' && Number.isInteger(index) && index >= 1 && index <= 9) {
    return { slot: 'gallery', index };
  }
  return null;
}

/**
 * @param {DraftState} state
 * @param {ImageOnly} only
 * @returns {string}
 */
function slotPromptText(state, only) {
  if (only.slot === 'cover') return String(state.prompts.cover || '').trim();
  const item = state.prompts.gallery[only.index - 1];
  return typeof item === 'string' ? item.trim() : '';
}

/**
 * @returns {import('../../draft/store').PromptsState}
 */
function blankPrompts() {
  return {
    cover: '',
    storyType: '',
    look: '',
    gallery: [],
    galleryLines: [],
    galleryRoles: [],
    style: '',
    stale: false,
    basis: null,
  };
}

/**
 * 封面与配图里是否还有非空的画面内容全文。
 * basis 单独留着不算；否则空全文会被当成「已套词」而拦在定画面之前。
 * @param {DraftState} state
 * @returns {boolean}
 */
function hasStampedPrompts(state) {
  if (String(state.prompts && state.prompts.cover || '').trim()) return true;
  const gallery = state.prompts && Array.isArray(state.prompts.gallery) ? state.prompts.gallery : [];
  return gallery.some((item) => String(item).trim());
}

/**
 * @param {DraftState} state
 * @returns {boolean}
 */
function copyIsStale(state) {
  if (!state.draft) return false;
  if (!state.prompts || !state.prompts.basis) return true;
  return !basisEqual(
    state.prompts.basis,
    basisFrom(state.draft, state.galleryCount, state.coverLineSpecified),
  );
}

/**
 * @param {ImageOnly} only
 * @returns {string}
 */
function slotMissingContentMessage(only) {
  return only.slot === 'cover'
    ? '还没有封面的画面内容'
    : `还没有配图 ${only.index} 的画面内容`;
}

/**
 * @param {ImageOnly} only
 * @returns {string}
 */
function slotEmptyContentMessage(only) {
  return only.slot === 'cover'
    ? '封面的画面内容是空的'
    : `配图 ${only.index} 的画面内容是空的`;
}

/**
 * @param {DraftState} state
 * @param {ImageOnly} only
 * @param {string} [requestedLook]
 * @returns {string}
 */
function slotBlockReason(state, only, requestedLook) {
  if (!state.draft) return '还没有稿面';
  if (only.slot === 'gallery' && only.index > state.galleryCount) {
    return slotMissingContentMessage(only);
  }
  if (!hasStampedPrompts(state) || copyIsStale(state)) return '';
  if (only.slot === 'gallery' && only.index > state.prompts.gallery.length) {
    return slotMissingContentMessage(only);
  }
  if (!slotPromptText(state, only)) {
    const stampedLook = state.prompts && typeof state.prompts.look === 'string'
      ? state.prompts.look.trim()
      : '';
    const look = typeof requestedLook === 'string' ? requestedLook.trim() : '';
    // 换了风格：空槽交给定画面 / 重套，不能卡在「这一张是空的」。
    if (look && stampedLook && look !== stampedLook) return '';
    // 已套词后新加的空内图：刷新只补这一张，不能先拦成「画面内容是空的」。
    if (only.slot === 'gallery') return '';
    return slotEmptyContentMessage(only);
  }
  return '';
}

/**
 * @returns {import('../../draft/store').ImageSlot}
 */
function emptyImageSlot() {
  return {
    status: '空',
    path: '',
    selected: 0,
    revisedAt: 0,
    versions: [],
    attempts: 0,
    idempotencyKey: '',
  };
}

/**
 * 新空槽的角色：对比风一律 contrast；否则最后一张 summary，其余 point。
 * 已有槽的角色不改。
 * @param {DraftState} state
 * @param {number} index
 * @param {number} galleryCount
 * @returns {string}
 */
function galleryRoleForNewSlot(state, index, galleryCount) {
  const storyType = state.prompts && typeof state.prompts.storyType === 'string'
    ? state.prompts.storyType.trim()
    : '';
  if (storyType === 'contrast') return 'contrast';
  return index === galleryCount ? 'summary' : 'point';
}

/**
 * 改可见内图张数。减张只改 galleryCount，尾槽的图、画面、勾选都留着。
 * 加张若尾部已有槽则只加回张数，否则追加空槽。
 * @param {DraftState} state
 * @param {number} galleryCount
 */
function applyGalleryCount(state, galleryCount) {
  const count = galleryCount;
  const images = Array.isArray(state.images.gallery) ? state.images.gallery.slice() : [];
  const prompts = Array.isArray(state.prompts.gallery) ? state.prompts.gallery.slice() : [];
  const lines = Array.isArray(state.prompts.galleryLines) ? state.prompts.galleryLines.slice() : [];
  const roles = Array.isArray(state.prompts.galleryRoles) ? state.prompts.galleryRoles.slice() : [];
  const picks = state.picks && Array.isArray(state.picks.gallery)
    ? state.picks.gallery.slice()
    : [];
  while (images.length < count) images.push(emptyImageSlot());
  while (prompts.length < count) prompts.push('');
  while (lines.length < count) lines.push('');
  while (roles.length < count) {
    const index = roles.length + 1;
    roles.push(galleryRoleForNewSlot(state, index, count));
  }
  while (picks.length < count) picks.push(emptySlotPick());
  state.images.gallery = images;
  state.prompts.gallery = prompts;
  state.prompts.galleryLines = lines;
  state.prompts.galleryRoles = roles;
  if (!state.picks) {
    state.picks = { cover: emptySlotPick(), gallery: picks };
  } else {
    state.picks.gallery = picks;
  }
  state.galleryCount = count;
  // 只改张数时同步 basis，避免被当成文案过期而整套重定画面。
  if (state.prompts && state.prompts.basis) {
    state.prompts.basis = { ...state.prompts.basis, galleryCount: count };
  }
}

/**
 * @param {DraftState} state
 * @returns {{ cover: string; gallery: string[] }}
 */
function editorFromState(state) {
  const gallery = Array.isArray(state.prompts.gallery) ? state.prompts.gallery : [];
  return {
    cover: extractEditablePrompt(state.prompts.cover),
    gallery: gallery.map((item) => extractEditablePrompt(String(item || ''))),
  };
}

/**
 * @param {DraftState} state
 * @param {Record<string, unknown>} payload
 */
function applyPromptEdits(state, payload) {
  const edits = payload.promptEdits;
  if (!edits || typeof edits !== 'object' || Array.isArray(edits)) return;
  const next = /** @type {Record<string, unknown>} */ (edits);
  if (typeof next.cover === 'string') {
    state.prompts.cover = embedEditablePrompt(state.prompts.cover, next.cover);
  }
  if (Array.isArray(next.gallery)) {
    const gallery = Array.isArray(state.prompts.gallery) ? state.prompts.gallery.slice() : [];
    next.gallery.forEach((item, index) => {
      if (typeof item !== 'string') return;
      while (gallery.length <= index) gallery.push('');
      gallery[index] = embedEditablePrompt(gallery[index], item);
    });
    state.prompts.gallery = gallery;
  }
}

module.exports = {
  errorMessage,
  isSceneLengthError,
  isSceneDuplicateError,
  isSceneRetryableError,
  isPlanRetryableError,
  sceneLengthFromError,
  promptsBlockReason,
  requestedSlot,
  slotPromptText,
  blankPrompts,
  hasStampedPrompts,
  copyIsStale,
  slotBlockReason,
  editorFromState,
  applyPromptEdits,
  applyGalleryCount,
  galleryRoleForNewSlot,
};
