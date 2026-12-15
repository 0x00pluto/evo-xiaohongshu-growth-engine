// @ts-check
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/**
 * @typedef {{ path: string; size: number; mtimeMs: number }} ImageFingerprint
 * @typedef {{
 *   title: string;
 *   body: string;
 *   topics: string[];
 *   images: ImageFingerprint[];
 * }} PublishContent
 */

/**
 * @param {string} postDir
 * @param {string} rel
 * @returns {ImageFingerprint | null}
 */
function fingerprintFile(postDir, rel) {
  const name = typeof rel === 'string' ? rel.trim() : '';
  if (!name) return null;
  const abs = path.join(postDir, name);
  try {
    const st = fs.statSync(abs);
    if (!st.isFile() || st.size <= 0) return null;
    return { path: name, size: st.size, mtimeMs: Math.trunc(st.mtimeMs) };
  } catch {
    return null;
  }
}

/**
 * 封面第一，其后画廊选用图；跳过空槽。
 * @param {string} postDir
 * @param {{ cover?: { path?: string; status?: string }; gallery?: Array<{ path?: string; status?: string }> }} images
 * @returns {ImageFingerprint[]}
 */
function collectImageFingerprints(postDir, images) {
  /** @type {ImageFingerprint[]} */
  const out = [];
  const cover = images && images.cover;
  if (cover && cover.status === '成功' && cover.path) {
    const fp = fingerprintFile(postDir, String(cover.path));
    if (fp) out.push(fp);
  }
  const gallery = images && Array.isArray(images.gallery) ? images.gallery : [];
  for (const slot of gallery) {
    if (!slot || slot.status !== '成功' || !slot.path) continue;
    const fp = fingerprintFile(postDir, String(slot.path));
    if (fp) out.push(fp);
  }
  return out;
}

/**
 * @param {PublishContent} content
 * @returns {string}
 */
function contentHash(content) {
  const payload = {
    title: String(content.title || '').trim(),
    body: String(content.body || '').trim(),
    topics: Array.isArray(content.topics)
      ? content.topics.map((t) => String(t).trim()).filter(Boolean)
      : [],
    images: Array.isArray(content.images) ? content.images : [],
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

module.exports = {
  collectImageFingerprints,
  contentHash,
  fingerprintFile,
};
