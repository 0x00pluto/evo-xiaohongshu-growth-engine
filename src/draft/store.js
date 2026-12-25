// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** @type {typeof import('../prompts/fill')} */
const fillModule = require('../prompts/fill');
/** @type {typeof import('../upload-refs/rules')} */
const uploadRefRules = require('../upload-refs/rules');
/** @type {typeof import('../image/aspect')} */
const aspectModule = require('../image/aspect');
const { migrateAlbumId } = fillModule;
const { emptyPicks, normalizePicks, readUploadRefsFromDraft } = uploadRefRules;
const { normalizeAspectRatio } = aspectModule;

const STATUSES = new Set(['空', '生成中', '成功', '失败', '作废']);
/** 当前程序认得的草稿结构。没有这个字段的旧稿也按这一版读。 */
const DRAFT_SCHEMA_VERSION = 1;
const NEWER_DRAFT_MESSAGE = '这份稿是较新的版本，当前程序打不开';

/**
 * @typedef {{ path: string; revisedAt: number; aspectRatio?: string; source: '生成' | '上传' }} ImageVersion
 * @typedef {{
 *   status: string;
 *   path: string;
 *   selected: number;
 *   revisedAt: number;
 *   versions: ImageVersion[];
 *   attempts: number;
 *   idempotencyKey: string;
 * }} ImageSlot
 * @typedef {{
 *   copy: number;
 *   promptsPlan: number;
 *   promptsScenes: number;
 * }} BillingAttempts
 * @typedef {{
 *   cover: string;
 *   storyType: string;
 *   look: string;
 *   gallery: string[];
 *   galleryLines: string[];
 *   galleryRoles: string[];
 *   style: string;
 *   stale: boolean;
 *   basis: import('./validate').PromptBasis | null;
 * }} PromptsState
 * @typedef {{
 *   business: string;
 *   sampleTitle: string;
 *   sampleBody: string;
 *   references: import('./validate').ReferenceItem[];
 *   articleType: string;
 *   persona: string;
 *   coverLineSpecified: string;
 *   galleryCount: number;
 *   draft: import('./validate').DraftFace | null;
 *   prompts: PromptsState;
 *   images: { cover: ImageSlot; gallery: ImageSlot[] };
 *   uploadRefs: import('../upload-refs/rules').UploadRefItem[];
 *   picks: import('../upload-refs/rules').PicksState;
 *   billing: BillingAttempts;
 *   job: { running: boolean; step: string; error: string };
 *   schemaVersion: number;
 *   aspectRatioLocked: string;
 *   risk: RiskState;
 *   publishFill: PublishFillState;
 * }} DraftState
 * @typedef {{
 *   fingerprint: string;
 *   status: string;
 *   message: string;
 *   libraries: string[];
 *   cannotCount: number;
 *   rewriteCount: number;
 *   hits: unknown[];
 *   checkedAt: number;
 * }} RiskCheckState
 * @typedef {{
 *   id: string;
 *   status: 'idle' | 'running' | 'done' | 'error';
 *   error: string;
 *   fingerprint: string;
 *   suggestions: unknown[];
 *   idempotencyKey: string;
 * }} RiskAiState
 * @typedef {{
 *   check: RiskCheckState;
 *   ai: RiskAiState;
 * }} RiskState
 * @typedef {{
 *   contentHash: string;
 *   url: string;
 *   expiresAt: string;
 * }} PublishFillState
 * @typedef {{
 *   exists: () => boolean;
 *   file: string;
 *   read: () => DraftState;
 *   write: (state: DraftState) => void;
 * }} DraftStore
 */

/**
 * @param {number} index
 * @returns {string}
 */
function galleryFile(index) {
  return `gallery-${String(index).padStart(2, '0')}.png`;
}

/**
 * @param {string} slot
 * @param {number} index
 * @returns {string}
 */
function imagePrefix(slot, index) {
  if (slot === 'cover') return 'cover';
  return galleryFile(index).replace(/\.png$/, '');
}

const IMAGE_EXT_RE = '(?:png|jpe?g|jpe|jfif|webp|bmp)';

/**
 * 生图仍写 png。本机图按文件头写成 jpg / webp / bmp，序号要把这些都算进去。
 * @param {unknown} ext
 * @returns {'.png' | '.jpg' | '.webp' | '.bmp'}
 */
function normalizeImageExt(ext) {
  const text = String(ext || '').toLowerCase();
  const dotted = text.startsWith('.') ? text : (text ? `.${text}` : '.png');
  if (dotted === '.jpeg' || dotted === '.jpg' || dotted === '.jpe' || dotted === '.jfif') return '.jpg';
  if (dotted === '.webp' || dotted === '.bmp' || dotted === '.png') return dotted;
  return '.png';
}

/**
 * @param {unknown} filePath
 * @returns {string}
 */
function safeImageName(filePath) {
  if (typeof filePath !== 'string') return '';
  if (filePath.includes('/') || filePath.includes('\\') || filePath.includes('..')) return '';
  return new RegExp(`^(?:cover|gallery-\\d{2})(?:-\\d+)?\\.${IMAGE_EXT_RE}$`).test(filePath) ? filePath : '';
}

/**
 * @param {string} slot
 * @param {number} index
 * @param {ImageVersion[] | null | undefined} versions
 * @param {unknown} [ext]
 * @returns {string}
 */
function nextImageFile(slot, index, versions, ext) {
  const prefix = imagePrefix(slot, index);
  const suffix = normalizeImageExt(ext);
  let max = 0;
  const legacy = new RegExp(`^${prefix}\\.${IMAGE_EXT_RE}$`);
  const numbered = new RegExp(`^${prefix}-(\\d+)\\.${IMAGE_EXT_RE}$`);
  for (const item of versions || []) {
    const filePath = item && item.path;
    if (typeof filePath !== 'string') continue;
    if (legacy.test(filePath)) max = Math.max(max, 1);
    const match = filePath.match(numbered);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}-${max + 1}${suffix}`;
}

/**
 * @returns {ImageSlot}
 */
function emptySlot() {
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
 * @returns {DraftState}
 */
function emptyState() {
  return {
    business: '',
    sampleTitle: '',
    sampleBody: '',
    references: [],
    articleType: '涨粉',
    persona: '素人',
    coverLineSpecified: '',
    galleryCount: 1,
    draft: null,
    prompts: {
      cover: '',
      storyType: '',
      look: '',
      gallery: [],
      galleryLines: [],
      galleryRoles: [],
      style: '',
      stale: false,
      basis: null,
    },
    images: { cover: emptySlot(), gallery: [] },
    uploadRefs: [],
    picks: emptyPicks(1),
    billing: { copy: 0, promptsPlan: 0, promptsScenes: 0 },
    job: { running: false, step: '', error: '' },
    schemaVersion: DRAFT_SCHEMA_VERSION,
    aspectRatioLocked: '',
    risk: emptyRisk(),
    publishFill: emptyPublishFill(),
  };
}

/**
 * @returns {PublishFillState}
 */
function emptyPublishFill() {
  return {
    contentHash: '',
    url: '',
    expiresAt: '',
  };
}

/**
 * @returns {RiskCheckState}
 */
function emptyRiskCheck() {
  return {
    fingerprint: '',
    status: '',
    message: '',
    libraries: [],
    cannotCount: 0,
    rewriteCount: 0,
    hits: [],
    checkedAt: 0,
  };
}

/**
 * @returns {RiskAiState}
 */
function emptyRiskAi() {
  return {
    id: '',
    status: 'idle',
    error: '',
    fingerprint: '',
    suggestions: [],
    idempotencyKey: '',
  };
}

/**
 * @returns {RiskState}
 */
function emptyRisk() {
  return {
    check: emptyRiskCheck(),
    ai: emptyRiskAi(),
  };
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function normalizePersona(value) {
  if (
    value === '素人' || value === 'KOC' || value === '达人' || value === '官号'
    || value === '创始人' || value === '店主' || value === '员工'
  ) {
    return value;
  }
  return '素人';
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function normalizeArticleType(value) {
  // 旧稿「素人」是类型；现拆成目的「涨粉」+ 人设「素人」。
  if (value === '素人') return '涨粉';
  if (
    value === '种草' || value === '引流' || value === '涨粉'
    || value === '曝光' || value === '搜索' || value === '转化'
  ) {
    return value;
  }
  return '涨粉';
}

/**
 * @param {Record<string, unknown>} prompts
 * @param {string} [promptsDir]
 * @param {string} [userAlbumsDir]
 * @returns {{ storyType: string; look: string }}
 */
function normalizePromptSlots(prompts, promptsDir, userAlbumsDir) {
  const look = migrateAlbumId(prompts.look, promptsDir, userAlbumsDir);
  if (prompts.storyType === 'process' || prompts.storyType === 'contrast') {
    return { storyType: prompts.storyType, look };
  }
  // 旧稿中文 id，或更早的 coverType / setType；look 仍按短名映射。
  if (prompts.storyType === '过程说明') {
    return { storyType: 'process', look };
  }
  if (prompts.storyType === '对比') {
    return { storyType: 'contrast', look };
  }
  if (prompts.coverType === 'compare' || prompts.setType === 'compare') {
    return { storyType: 'contrast', look };
  }
  if (prompts.coverType === 'story' || prompts.setType === 'breakdown') {
    return { storyType: 'process', look };
  }
  return { storyType: '', look };
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function versionStamp(value) {
  const revised = Number(value);
  return Number.isInteger(revised) && revised > 0 ? revised : 0;
}

/**
 * @param {unknown} slot
 * @returns {ImageSlot}
 */
function normalizeSlot(slot) {
  const source = slot && typeof slot === 'object' ? /** @type {Record<string, unknown>} */ (slot) : null;
  const status = source && typeof source.status === 'string' && STATUSES.has(source.status)
    ? source.status
    : '空';
  /** @type {ImageVersion[]} */
  const versions = [];
  const seen = new Set();
  /**
   * @param {unknown} filePath
   * @param {unknown} revisedAt
   * @param {unknown} [aspectRatio]
   * @param {unknown} [imageSource]
   */
  const pushVersion = (filePath, revisedAt, aspectRatio, imageSource) => {
    const safe = safeImageName(filePath);
    if (!safe || seen.has(safe)) return;
    seen.add(safe);
    const ratio = normalizeAspectRatio(aspectRatio);
    /** @type {ImageVersion} */
    const entry = {
      path: safe,
      revisedAt: versionStamp(revisedAt),
      source: imageSource === '上传' ? '上传' : '生成',
    };
    if (ratio) entry.aspectRatio = ratio;
    versions.push(entry);
  };
  if (source && Array.isArray(source.versions)) {
    for (const item of source.versions) {
      const version = item && typeof item === 'object' ? /** @type {Record<string, unknown>} */ (item) : null;
      pushVersion(
        version && version.path,
        version && version.revisedAt,
        version && version.aspectRatio,
        version && version.source,
      );
    }
  }
  // 旧稿只有一个路径。它算这个位置的第 1 张，文件名不改。没有来源的都是模型图。
  pushVersion(source && source.path, source && source.revisedAt);
  let selected = Number(source && source.selected);
  if (!Number.isInteger(selected) || selected < 1 || selected > versions.length) {
    const legacy = safeImageName(source && source.path);
    const found = legacy ? versions.findIndex((item) => item.path === legacy) : -1;
    selected = found >= 0 ? found + 1 : (versions.length > 0 ? versions.length : 0);
  }
  const chosen = selected > 0 ? versions[selected - 1] : null;
  const attempts = Number(source && source.attempts);
  const pendingKey = source && typeof source.idempotencyKey === 'string'
    ? source.idempotencyKey.trim()
    : '';
  return {
    status,
    path: chosen ? chosen.path : '',
    selected,
    revisedAt: chosen ? chosen.revisedAt : 0,
    versions,
    attempts: Number.isInteger(attempts) && attempts >= 0 ? attempts : 0,
    idempotencyKey: pendingKey,
  };
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function normalizeCount(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

/**
 * @param {unknown} raw
 * @returns {BillingAttempts}
 */
function normalizeBilling(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? /** @type {Record<string, unknown>} */ (raw)
    : {};
  return {
    copy: normalizeCount(source.copy),
    promptsPlan: normalizeCount(source.promptsPlan),
    promptsScenes: normalizeCount(source.promptsScenes),
  };
}

/**
 * @param {unknown} basis
 * @returns {import('./validate').PromptBasis | null}
 */
function normalizeBasis(basis) {
  if (!basis || typeof basis !== 'object') return null;
  const source = /** @type {Record<string, unknown>} */ (basis);
  const count = Number(source.galleryCount);
  if (!Number.isInteger(count) || count < 0 || count > 9) return null;
  return {
    title: typeof source.title === 'string' ? source.title : '',
    body: typeof source.body === 'string' ? source.body : '',
    topics: Array.isArray(source.topics) ? source.topics.map((topic) => String(topic)) : [],
    coverLine: typeof source.coverLine === 'string' ? source.coverLine : '',
    coverLineSpecified: typeof source.coverLineSpecified === 'string' ? source.coverLineSpecified : '',
    galleryCount: count,
    coverRules: typeof source.coverRules === 'string' ? source.coverRules : '',
    setRules: typeof source.setRules === 'string' ? source.setRules : '',
  };
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function normalizeStringList(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item));
}

/**
 * 旧稿 string[] → { body }；对象保留 name + body。空正文丢掉。
 * @param {unknown} value
 * @returns {import('./validate').ReferenceItem[]}
 */
function normalizeReferences(value) {
  if (!Array.isArray(value)) return [];
  /** @type {import('./validate').ReferenceItem[]} */
  const out = [];
  for (const item of value) {
    if (typeof item === 'string') {
      const body = item.trim();
      if (body) out.push({ body });
      continue;
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const bag = /** @type {Record<string, unknown>} */ (item);
    const body = typeof bag.body === 'string' ? bag.body.trim() : '';
    if (!body) continue;
    const name = typeof bag.name === 'string' ? bag.name.trim() : '';
    if (name) out.push({ name, body });
    else out.push({ body });
  }
  return out;
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function normalizeGalleryRoles(value) {
  const roles = normalizeStringList(value);
  if (roles.some((role) => role !== 'point' && role !== 'summary' && role !== 'contrast')) return [];
  return roles;
}

/**
 * @param {unknown} raw
 * @param {string} [promptsDir]
 * @param {string} [userAlbumsDir]
 * @returns {DraftState}
 */
function normalize(raw, promptsDir, userAlbumsDir) {
  const base = emptyState();
  const source = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {};
  base.business = typeof source.business === 'string' ? source.business : '';
  base.sampleTitle = typeof source.sampleTitle === 'string' ? source.sampleTitle : '';
  if (typeof source.sampleBody === 'string') {
    base.sampleBody = source.sampleBody;
  } else if (typeof source.article === 'string' && source.article.trim()) {
    // 旧稿 article 迁成范文正文快照；写回时不再落 article。
    base.sampleBody = source.article;
  } else {
    base.sampleBody = '';
  }
  base.references = normalizeReferences(source.references);
  base.articleType = normalizeArticleType(source.articleType);
  if (source.articleType === '素人' && (source.persona == null || source.persona === '')) {
    base.persona = '素人';
  } else {
    base.persona = normalizePersona(source.persona);
  }
  base.coverLineSpecified = typeof source.coverLineSpecified === 'string' ? source.coverLineSpecified : '';
  const count = Number(source.galleryCount);
  base.galleryCount = Number.isInteger(count) && count >= 0 && count <= 9 ? count : 1;
  if (source.draft && typeof source.draft === 'object') {
    const draft = /** @type {Record<string, unknown>} */ (source.draft);
    base.draft = {
      title: typeof draft.title === 'string' ? draft.title : '',
      body: typeof draft.body === 'string' ? draft.body : '',
      topics: Array.isArray(draft.topics) ? draft.topics.map((topic) => String(topic)) : [],
      coverLine: typeof draft.coverLine === 'string' ? draft.coverLine : '',
    };
  }
  const prompts = source.prompts && typeof source.prompts === 'object'
    ? /** @type {Record<string, unknown>} */ (source.prompts)
    : {};
  const slots = normalizePromptSlots(prompts, promptsDir, userAlbumsDir);
  base.prompts = {
    cover: typeof prompts.cover === 'string' ? prompts.cover : '',
    storyType: slots.storyType,
    look: slots.look,
    gallery: normalizeStringList(prompts.gallery),
    galleryLines: normalizeStringList(prompts.galleryLines),
    galleryRoles: normalizeGalleryRoles(prompts.galleryRoles),
    style: typeof prompts.style === 'string' ? prompts.style : '',
    stale: Boolean(prompts.stale),
    basis: normalizeBasis(prompts.basis),
  };
  const images = source.images && typeof source.images === 'object'
    ? /** @type {Record<string, unknown>} */ (source.images)
    : {};
  base.images = {
    cover: normalizeSlot(images.cover),
    gallery: Array.isArray(images.gallery) ? images.gallery.map((slot) => normalizeSlot(slot)) : [],
  };
  base.uploadRefs = readUploadRefsFromDraft(source);
  // 勾选按可见张数补齐，超出的隐藏尾槽原样留下，加回来才能恢复。
  base.picks = normalizePicks(source.picks, base.galleryCount);
  base.billing = normalizeBilling(source.billing);
  const lockedRaw = source.aspectRatioLocked;
  if (lockedRaw != null && lockedRaw !== '') {
    const locked = normalizeAspectRatio(lockedRaw);
    if (locked) {
      base.aspectRatioLocked = locked;
    } else {
      console.warn('[draft] 忽略非法 aspectRatioLocked:', lockedRaw);
      base.aspectRatioLocked = '';
    }
  } else {
    base.aspectRatioLocked = '';
  }
  const job = source.job && typeof source.job === 'object'
    ? /** @type {Record<string, unknown>} */ (source.job)
    : {};
  base.job = {
    running: Boolean(job.running),
    step: typeof job.step === 'string' ? job.step : '',
    error: typeof job.error === 'string' ? job.error : '',
  };
  base.risk = normalizeRisk(source.risk);
  base.publishFill = normalizePublishFill(source.publishFill);
  base.schemaVersion = DRAFT_SCHEMA_VERSION;
  return base;
}

/**
 * 缺字段、空值或不是正整数时当作当前这一版。大于当前版的正整数原样返回，交给读写真拒绝。
 * @param {unknown} raw
 * @returns {number}
 */
function schemaVersionOf(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DRAFT_SCHEMA_VERSION;
  const value = /** @type {Record<string, unknown>} */ (raw).schemaVersion;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) return value;
  return DRAFT_SCHEMA_VERSION;
}

/**
 * @param {unknown} raw
 * @returns {PublishFillState}
 */
function normalizePublishFill(raw) {
  const empty = emptyPublishFill();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  const bag = /** @type {Record<string, unknown>} */ (raw);
  return {
    contentHash: typeof bag.contentHash === 'string' ? bag.contentHash : '',
    url: typeof bag.url === 'string' ? bag.url : '',
    expiresAt: typeof bag.expiresAt === 'string' ? bag.expiresAt : '',
  };
}

/**
 * @param {unknown} raw
 * @returns {RiskState}
 */
function normalizeRisk(raw) {
  const empty = emptyRisk();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  const bag = /** @type {Record<string, unknown>} */ (raw);
  const checkRaw = bag.check && typeof bag.check === 'object' && !Array.isArray(bag.check)
    ? /** @type {Record<string, unknown>} */ (bag.check)
    : {};
  const aiRaw = bag.ai && typeof bag.ai === 'object' && !Array.isArray(bag.ai)
    ? /** @type {Record<string, unknown>} */ (bag.ai)
    : {};
  const aiStatus = aiRaw.status === 'running' || aiRaw.status === 'done' || aiRaw.status === 'error'
    ? aiRaw.status
    : 'idle';
  const checkedAt = Number(checkRaw.checkedAt);
  return {
    check: {
      fingerprint: typeof checkRaw.fingerprint === 'string' ? checkRaw.fingerprint : '',
      status: typeof checkRaw.status === 'string' ? checkRaw.status : '',
      message: typeof checkRaw.message === 'string' ? checkRaw.message : '',
      libraries: Array.isArray(checkRaw.libraries)
        ? checkRaw.libraries.map((item) => String(item))
        : [],
      cannotCount: Number.isFinite(Number(checkRaw.cannotCount)) ? Number(checkRaw.cannotCount) : 0,
      rewriteCount: Number.isFinite(Number(checkRaw.rewriteCount)) ? Number(checkRaw.rewriteCount) : 0,
      hits: Array.isArray(checkRaw.hits) ? checkRaw.hits.slice() : [],
      checkedAt: Number.isFinite(checkedAt) ? checkedAt : 0,
    },
    ai: {
      id: typeof aiRaw.id === 'string' ? aiRaw.id : '',
      status: aiStatus,
      error: typeof aiRaw.error === 'string' ? aiRaw.error : '',
      fingerprint: typeof aiRaw.fingerprint === 'string' ? aiRaw.fingerprint : '',
      suggestions: Array.isArray(aiRaw.suggestions) ? aiRaw.suggestions.slice() : [],
      idempotencyKey: typeof aiRaw.idempotencyKey === 'string' ? aiRaw.idempotencyKey : '',
    },
  };
}

/**
 * @param {string} latestDir
 * @param {{ promptsDir?: string; userAlbumsDir?: string }} [options]
 * @returns {DraftStore}
 */
function createStore(latestDir, options) {
  const promptsDir = options && typeof options.promptsDir === 'string' ? options.promptsDir : '';
  const userAlbumsDir = options && typeof options.userAlbumsDir === 'string' ? options.userAlbumsDir : '';
  const file = path.join(latestDir, 'draft.json');

  function exists() {
    return fs.existsSync(file);
  }

  /**
   * @returns {DraftState}
   */
  function read() {
    if (!exists()) return emptyState();
    /** @type {unknown} */
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return emptyState();
    }
    if (schemaVersionOf(raw) > DRAFT_SCHEMA_VERSION) {
      throw new Error(NEWER_DRAFT_MESSAGE);
    }
    return normalize(raw, promptsDir, userAlbumsDir);
  }

  /**
   * @param {DraftState} state
   */
  function write(state) {
    // 打开之后若被更新的程序改过，不能再按这一版写回去。
    if (fs.existsSync(file)) {
      try {
        const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (schemaVersionOf(onDisk) > DRAFT_SCHEMA_VERSION) {
          throw new Error(NEWER_DRAFT_MESSAGE);
        }
      } catch (err) {
        if (err instanceof Error && err.message === NEWER_DRAFT_MESSAGE) throw err;
      }
    }
    // 先写临时文件再替换，轮询才不会读到半截 JSON。
    fs.mkdirSync(latestDir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    const normalized = normalize(state, promptsDir, userAlbumsDir);
    /** @type {Record<string, unknown>} */
    const payload = { ...normalized };
    // 未锁定不落字段，避免旧稿被写成空串。
    if (!payload.aspectRatioLocked) delete payload.aspectRatioLocked;
    fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`);
    fs.renameSync(tmp, file);
  }

  return { exists, file, read, write };
}

module.exports = {
  DRAFT_SCHEMA_VERSION,
  NEWER_DRAFT_MESSAGE,
  createStore,
  emptyPublishFill,
  emptyRisk,
  emptyRiskAi,
  emptyRiskCheck,
  emptyState,
  galleryFile,
  nextImageFile,
  normalize,
  normalizePublishFill,
  normalizeRisk,
};
