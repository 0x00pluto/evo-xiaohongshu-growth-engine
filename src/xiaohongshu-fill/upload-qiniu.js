// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_ATTEMPTS = 3;

/**
 * @typedef {{
 *   key: string;
 *   uploadUrl: string;
 *   token: string;
 *   contentType: string;
 * }} FillUpload
 */

/**
 * @param {string} filePath
 * @returns {string}
 */
function contentTypeFromPath(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.bmp') return 'image/bmp';
  if (ext === '.jpg' || ext === '.jpeg' || ext === '.jpe' || ext === '.jfif') return 'image/jpeg';
  return '';
}

/**
 * @param {FillUpload} upload
 * @param {string} absPath
 * @param {{ fetch?: typeof fetch }} [options]
 */
async function uploadOne(upload, absPath, options) {
  const fetchImpl = (options && options.fetch) || globalThis.fetch.bind(globalThis);
  const bytes = fs.readFileSync(absPath);
  const contentType = upload.contentType || contentTypeFromPath(absPath) || 'image/png';
  let lastStatus = 0;
  let lastMessage = '上传失败';
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const form = new FormData();
    form.set('token', upload.token);
    form.set('key', upload.key);
    form.set('file', new Blob([bytes], { type: contentType }), path.basename(absPath) || 'image');
    try {
      const res = await fetchImpl(upload.uploadUrl, { method: 'POST', body: form });
      lastStatus = res.status;
      if (res.ok) return { ok: true };
      lastMessage = `上传失败（${res.status}）`;
    } catch (err) {
      lastMessage = err instanceof Error ? err.message : '无法上传图片';
      lastStatus = 0;
    }
  }
  return { ok: false, status: lastStatus, message: lastMessage };
}

/**
 * 按 uploads[] 与本地绝对路径一一对应直传；失败时对同一 key 在本函数内重试。
 * @param {FillUpload[]} uploads
 * @param {string[]} absPaths
 * @param {{ fetch?: typeof fetch }} [options]
 */
async function uploadAll(uploads, absPaths, options) {
  if (!Array.isArray(uploads) || !Array.isArray(absPaths) || uploads.length !== absPaths.length) {
    return { ok: false, code: 'INVALID_BODY', message: '上传清单对不上' };
  }
  for (let i = 0; i < uploads.length; i += 1) {
    const upload = uploads[i];
    const abs = absPaths[i];
    if (!upload || !abs || !fs.existsSync(abs)) {
      return { ok: false, code: 'FILE_NOT_USABLE', message: '有图没传上，请再点发布' };
    }
    const result = await uploadOne(upload, abs, options);
    if (!result.ok) {
      return { ok: false, code: 'FILE_NOT_USABLE', message: '有图没传上，请再点发布' };
    }
  }
  return { ok: true };
}

module.exports = {
  contentTypeFromPath,
  uploadAll,
  uploadOne,
};
