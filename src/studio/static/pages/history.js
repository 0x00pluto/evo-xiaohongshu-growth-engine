function historyPage() {
  return {
    ...window.createStudioToast(),
    posts: [],
    covers: {},
    hostReady: window.studioHost.ready,
    detailOpen: false,
    detailLoading: false,
    detail: null,
    slideIndex: 0,
    publishOpen: false,
    publishBusy: false,
    publishUrl: '',
    publishExpiresAt: '',
    publishQr: '',
    publishError: '',
    publishTargetId: '',
    publishNowMs: 0,
    publishRegenOnExpire: false,
    publishSawLiveCountdown: false,

    when(value) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      const pad = (part) => String(part).padStart(2, '0');
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    },
    coverPreview(item) {
      if (!item || !item.id) return '';
      return this.covers[item.id] || '';
    },
    detailImages() {
      return this.detail && Array.isArray(this.detail.images) ? this.detail.images : [];
    },
    detailImageCount() {
      return this.detailImages().length;
    },
    currentSlide() {
      const images = this.detailImages();
      if (!images.length) return null;
      const index = Math.min(Math.max(this.slideIndex, 0), images.length - 1);
      return images[index] || null;
    },
    detailBodyText() {
      if (!this.detail) return '';
      const body = String(this.detail.body || '').trim();
      const topics = Array.isArray(this.detail.topics)
        ? this.detail.topics
          .map((topic) => String(topic).trim())
          .filter(Boolean)
          .map((topic) => (topic.startsWith('#') ? topic : `#${topic}`))
          .join(' ')
        : '';
      return [body, topics].filter(Boolean).join('\n\n');
    },
    async loadCovers() {
      if (!this.hostReady) return;
      const next = { ...this.covers };
      let changed = false;
      const live = new Set();
      for (const item of this.posts) {
        if (!item || !item.id || !item.hasCover) continue;
        live.add(item.id);
        if (next[item.id]) continue;
        const result = await window.studioHost.call('previewPostCover', { id: item.id });
        if (result && result.ok && result.dataUrl) {
          next[item.id] = result.dataUrl;
          changed = true;
        }
      }
      for (const id of Object.keys(next)) {
        if (live.has(id)) continue;
        delete next[id];
        changed = true;
      }
      if (changed) this.covers = next;
    },
    async init() {
      if (!this.hostReady) return;
      const data = await window.studioHost.call('listPosts');
      this.posts = data && Array.isArray(data.posts) ? data.posts : [];
      await this.loadCovers();
    },
    async onCopy(item) {
      const text = item && item.postText ? item.postText : '';
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        this.showToast('复制成功', { type: 'success' });
      } catch (err) {
        this.showToast('没有复制成功');
      }
    },
    async onCopyDetail() {
      if (!this.detail) return;
      await this.onCopy(this.detail);
    },
    async openDetail(item) {
      if (!item || !item.id || !this.hostReady) return;
      this.detailLoading = true;
      this.detailOpen = true;
      this.slideIndex = 0;
      this.detail = {
        id: item.id,
        title: item.title || '',
        body: '',
        topics: [],
        postText: item.postText || '',
        createdAt: item.createdAt || '',
        images: [],
      };
      const result = await window.studioHost.call('previewHistoryPost', { id: item.id });
      this.detailLoading = false;
      if (!result || !result.ok) {
        this.showToast((result && result.message) || '没有打开这一篇');
        this.detailOpen = false;
        this.detail = null;
        return;
      }
      this.detail = {
        id: result.id || item.id,
        title: result.title || item.title || '',
        body: result.body || '',
        topics: Array.isArray(result.topics) ? result.topics : [],
        postText: result.postText || item.postText || '',
        createdAt: result.createdAt || item.createdAt || '',
        images: Array.isArray(result.images) ? result.images : [],
        imagesComplete: Boolean(result.imagesComplete),
      };
      this.slideIndex = 0;
    },
    closeDetail() {
      this.detailOpen = false;
      this.detailLoading = false;
      this.detail = null;
      this.slideIndex = 0;
    },
    prevSlide() {
      const count = this.detailImageCount();
      if (count <= 1) return;
      this.slideIndex = (this.slideIndex - 1 + count) % count;
    },
    nextSlide() {
      const count = this.detailImageCount();
      if (count <= 1) return;
      this.slideIndex = (this.slideIndex + 1) % count;
    },
    goSlide(index) {
      const count = this.detailImageCount();
      if (!count) return;
      if (!Number.isInteger(index) || index < 0 || index >= count) return;
      this.slideIndex = index;
    },
    onDetailKeydown(event) {
      if (!this.detailOpen || !event) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        this.prevSlide();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        this.nextSlide();
      }
    },
    async onRevealDetail() {
      if (!this.detail || !this.detail.id || !this.hostReady) return;
      const result = await window.studioHost.call('revealPost', { id: this.detail.id });
      if (!result || result.ok === false) {
        this.showToast((result && result.message) || '没有这张图');
      }
    },
    async onEdit() {
      if (!this.detail || !this.detail.id || !window.studioHost.go) return;
      const id = this.detail.id;
      this.closeDetail();
      await window.studioHost.go('note', { postId: id });
    },
    async onWriteNew() {
      if (!window.studioHost.go) return;
      await window.studioHost.go('note');
    },
    closePublishNote() {
      this.stopPublishExpiryTick();
      this.publishOpen = false;
      this.publishTargetId = '';
      this.publishRegenOnExpire = false;
      this.publishSawLiveCountdown = false;
    },
    stopPublishExpiryTick() {
      if (this._publishExpiryTimer) {
        clearInterval(this._publishExpiryTimer);
        this._publishExpiryTimer = null;
      }
    },
    startPublishExpiryTick() {
      this.stopPublishExpiryTick();
      this.publishSawLiveCountdown = false;
      this.publishNowMs = Date.now();
      this._publishExpiryTimer = setInterval(() => {
        this.publishNowMs = Date.now();
        const rem = this.publishRemainingSeconds();
        if (rem > 0) this.publishSawLiveCountdown = true;
        if (
          rem <= 0
          && this.publishSawLiveCountdown
          && this.publishOpen
          && !this.publishBusy
          && this.publishQr
          && !this.publishError
          && !this.publishRegenOnExpire
        ) {
          this.publishRegenOnExpire = true;
          this.retryPublishNote();
        }
      }, 1000);
    },
    publishRemainingSeconds() {
      const raw = String(this.publishExpiresAt || '').trim();
      if (!raw) return 0;
      const exp = Date.parse(raw);
      if (!Number.isFinite(exp)) return 0;
      const now = this.publishNowMs || Date.now();
      return Math.max(0, Math.floor((exp - now) / 1000));
    },
    publishRemainingLabel() {
      const total = this.publishRemainingSeconds();
      const hours = Math.floor(total / 3600);
      const minutes = Math.floor((total % 3600) / 60);
      const seconds = total % 60;
      const pad = (part) => String(part).padStart(2, '0');
      return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    },
    publishTokenLabel() {
      const url = String(this.publishUrl || '').trim();
      if (!url) return '';
      const marker = '/fill/';
      const at = url.lastIndexOf(marker);
      if (at >= 0) {
        const token = url.slice(at + marker.length).split(/[?#]/)[0];
        if (token) return token;
      }
      try {
        const path = new URL(url).pathname;
        const parts = path.split('/').filter(Boolean);
        return parts[parts.length - 1] || url;
      } catch {
        return url;
      }
    },
    publishExpiresLabel() {
      const raw = String(this.publishExpiresAt || '').trim();
      if (!raw) return '';
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) return raw;
      const pad = (part) => String(part).padStart(2, '0');
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    },
    resolvePublishTarget(source) {
      if (source && typeof source === 'object' && source.id) return source;
      if (this.detail && this.detail.id) return this.detail;
      return null;
    },
    async openPublishNote(source) {
      if (!this.hostReady) return;
      const target = this.resolvePublishTarget(source);
      if (!target || !target.id) return;
      this.stopPublishExpiryTick();
      this.publishTargetId = target.id;
      this.publishOpen = true;
      this.publishUrl = '';
      this.publishExpiresAt = '';
      this.publishQr = '';
      this.publishError = '';
      this.publishSawLiveCountdown = false;
      const completeFromList = this.posts.find((item) => item && item.id === target.id);
      const imagesComplete = Object.prototype.hasOwnProperty.call(target, 'imagesComplete')
        ? Boolean(target.imagesComplete)
        : (completeFromList ? Boolean(completeFromList.imagesComplete) : true);
      if (!imagesComplete) {
        this.publishBusy = false;
        this.publishRegenOnExpire = false;
        this.publishError = '把每一张图片都补全';
        return;
      }
      this.publishBusy = true;
      try {
        const result = await window.studioHost.call('publishNote', { id: target.id });
        if (!result || result.ok === false) {
          if (result && result.silenced) {
            this.publishError = '没发出去';
          } else {
            this.publishError = (result && result.message) || '这次没做成，请再点发布';
          }
          return;
        }
        this.publishUrl = result.url || '';
        this.publishExpiresAt = result.expiresAt || '';
        this.publishQr = result.qrDataUrl || '';
        if (!this.publishQr && this.publishUrl) {
          this.publishError = '链接有了，但二维码没做成';
        } else if (this.publishQr && this.publishExpiresAt) {
          this.startPublishExpiryTick();
        }
      } catch (err) {
        this.publishError = err && err.message ? err.message : '这次没做成，请再点发布';
      } finally {
        this.publishBusy = false;
        this.publishRegenOnExpire = false;
      }
    },
    async retryPublishNote() {
      const id = this.publishTargetId
        || (this.detail && this.detail.id)
        || '';
      if (!id) return;
      if (this.detail && this.detail.id === id) {
        await this.openPublishNote(this.detail);
        return;
      }
      const fromList = this.posts.find((item) => item && item.id === id);
      await this.openPublishNote(fromList || { id });
    },
    async copyPublishUrl() {
      const url = String(this.publishUrl || '').trim();
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        this.showToast('链接已复制', { type: 'success' });
      } catch (err) {
        this.showToast('没有复制成功');
      }
    },
  };
}
