/**
 * 笔记图槽位：槽位同步、预览、画图、选版本、复制图/文案、全屏。
 * 依赖宿主 note 页：images / editor / prompts / draft / job / pendingCall / hostReady、activeSlot 等 getter、call / refresh / ensurePoll / noteRejection / showToast。
 * getter 不能放进工厂：对象展开会把 get 求值成静态值，所以仍留在 note.js。
 */
window.createNoteImages = function createNoteImages() {
  return {
    previews: {},
    slots: [],
    promptOpen: {},
    activeKey: 'cover-0',
    previewMode: 'note',
    copyFeedbackKey: '',
    copyFeedbackOk: null,
    copyFeedbackTimer: null,
    fullscreenPreview: '',
    slotPromptExpanded: false,
    localIntakeNative: typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover'),
    localIntakeOpen: false,
    localIntakeArmed: false,
    localIntakeError: '',
    localIntakeDragOver: false,
    localIntakeBusy: false,

    // 图片条只认当前可见张数，不跟上次套词时的 basis 走。
    visibleGalleryCount() {
      const count = Number(this.galleryCount);
      return Number.isInteger(count) && count >= 0 && count <= 9 ? count : 0;
    },
    canChangeGalleryCount() {
      return Boolean(
        this.hostReady
        && this.postId
        && this.draft
        && !this.job.running
        && !this.publishBusy
        && !this.pendingCall
      );
    },
    syncSlots() {
      const cover = this.images.cover || { status: '空', path: '' };
      const slots = [{
        slot: 'cover',
        index: 0,
        label: '封面',
        image: cover,
        prompt: String((this.editor && this.editor.cover) || ''),
      }];
      const total = this.visibleGalleryCount();
      for (let index = 1; index <= total; index += 1) {
        const image = (this.images.gallery && this.images.gallery[index - 1]) || { status: '空', path: '' };
        const prompt = (this.editor && this.editor.gallery && this.editor.gallery[index - 1]) || '';
        slots.push({
          slot: 'gallery',
          index,
          label: `配图 ${index}`,
          image,
          prompt: String(prompt),
        });
      }
      this.slots = slots;
      if (!slots.some((item) => this.promptKey(item) === this.activeKey)) {
        const last = slots[slots.length - 1];
        this.activeKey = last ? this.promptKey(last) : 'cover-0';
      }
    },
    async addGallerySlot() {
      if (!this.canChangeGalleryCount()) return;
      const current = this.visibleGalleryCount();
      if (current >= 9) return;
      this.pendingCall = true;
      try {
        const result = await this.call('setGalleryCount', { galleryCount: current + 1 });
        if (this.noteRejection(result)) return;
        this.applyServer(result);
        this.activeKey = `gallery-${current + 1}`;
        this.syncSlots();
        await this.loadPreviews();
      } finally {
        this.pendingCall = false;
      }
    },
    async removeGallerySlot() {
      if (!this.canChangeGalleryCount()) return;
      const current = this.visibleGalleryCount();
      if (current <= 0) return;
      this.pendingCall = true;
      try {
        const result = await this.call('setGalleryCount', { galleryCount: current - 1 });
        if (this.noteRejection(result)) return;
        this.applyServer(result);
        if (this.activeKey === `gallery-${current}`) {
          this.activeKey = current - 1 > 0 ? `gallery-${current - 1}` : 'cover-0';
        }
        this.syncSlots();
        await this.loadPreviews();
      } finally {
        this.pendingCall = false;
      }
    },
    promptKey(item) {
      return `${item.slot}-${item.index}`;
    },
    promptIsOpen(item) {
      return Boolean(item && this.promptOpen[this.promptKey(item)]);
    },
    slotSelected(item) {
      const active = this.activeSlot;
      return Boolean(active && item && this.promptKey(active) === this.promptKey(item));
    },
    previewKey(item) {
      const image = item && item.image;
      if (!image || !image.path) return '';
      return `${image.path}@${image.revisedAt || 0}`;
    },
    slotPreview(item) {
      if (!item || !item.image || !item.image.path) return '';
      if (item.image.status !== '成功' && item.image.status !== '生成中') return '';
      return this.previews[this.previewKey(item)] || '';
    },
    versionPreview(version) {
      if (!version || !version.path) return '';
      return this.previews[`${version.path}@${version.revisedAt || 0}`] || '';
    },
    versionChosen(item, index) {
      return Boolean(item && item.image && item.image.selected === index + 1);
    },
    slotCanCopy(item) {
      return Boolean(
        item
        && item.image
        && item.image.status === '成功'
        && item.image.path
        && this.slotPreview(item)
      );
    },
    drawKey(item) {
      // 键带上能不能点，以及这张图的修订号。列表复用旧节点时，disabled 和图片都会停在第一次的结果。
      const status = item && item.image && item.image.status ? item.image.status : '空';
      const revised = item && item.image && item.image.revisedAt ? item.image.revisedAt : 0;
      const selected = item && item.image && item.image.selected ? item.image.selected : 0;
      return `${this.promptKey(item)}-${status}-${revised}-${selected}-${this.slotDrawDisabled(item) ? 'off' : 'on'}`;
    },
    selectImage(item) {
      if (!item) return;
      this.activeKey = this.promptKey(item);
      this.closeLocalIntake();
    },
    openLocalIntake(item) {
      if (!item || !this.canPlaceLocal(item)) return;
      this.activeKey = this.promptKey(item);
      if (this.localIntakeNative) {
        this.$nextTick(() => this.positionLocalIntake());
        return;
      }
      this.localIntakeArmed = false;
      setTimeout(() => {
        this.localIntakeOpen = true;
        this.localIntakeError = '';
        const panel = this.$refs.localIntake;
        if (panel) panel.classList.remove('hidden');
        this.positionLocalIntake();
        this.localIntakeArmed = true;
      }, 0);
    },
    canPlaceLocal(item) {
      return Boolean(
        item
        && (item.slot === 'cover' || item.slot === 'gallery')
        && this.hostReady
        && !this.job.running
        && !this.pendingCall
        && this.draft
        && item.image
        && item.image.status !== '生成中'
      );
    },
    bindLocalIntake(panel) {
      if (!this.localIntakeNative || !panel) return;
      panel.setAttribute('popover', 'auto');
      panel.classList.remove('hidden');
    },
    localIntakeIsOpen() {
      const panel = this.$refs.localIntake;
      if (this.localIntakeNative && panel && typeof panel.matches === 'function') {
        return panel.matches(':popover-open');
      }
      return this.localIntakeOpen;
    },
    onLocalIntakeToggle(event) {
      const open = event && event.newState === 'open';
      this.localIntakeOpen = open;
      if (!open) {
        this.localIntakeError = '';
        this.localIntakeDragOver = false;
        this.localIntakeArmed = false;
        return;
      }
      this.localIntakeError = '';
      this.positionLocalIntake();
      this.localIntakeArmed = true;
    },
    onLocalIntakeOutside() {
      if (this.localIntakeNative || !this.localIntakeArmed) return;
      this.closeLocalIntake();
    },
    closeLocalIntake() {
      this.localIntakeOpen = false;
      this.localIntakeArmed = false;
      this.localIntakeError = '';
      this.localIntakeDragOver = false;
      const panel = this.$refs.localIntake;
      if (panel && this.localIntakeNative && typeof panel.hidePopover === 'function' && panel.matches(':popover-open')) {
        panel.hidePopover();
      }
      if (panel && !this.localIntakeNative) panel.classList.add('hidden');
    },
    positionLocalIntake() {
      const panel = this.$refs.localIntake;
      const thumb = this.$root && this.$root.querySelector
        ? this.$root.querySelector(`[data-slot-key="${this.activeKey}"]`)
        : null;
      if (!panel || !thumb) return;
      const rect = thumb.getBoundingClientRect();
      const width = 224;
      const gap = 8;
      let left = rect.right + gap;
      if (left + width > window.innerWidth - 8) {
        left = Math.max(8, rect.left - gap - width);
      }
      let top = rect.top;
      const height = panel.offsetHeight || 160;
      if (top + height > window.innerHeight - 8) {
        top = Math.max(8, window.innerHeight - height - 8);
      }
      // inset 是 top/right/bottom/left 的简写，必须先清掉，再写 left/top，否则刚算好的位置会被抹掉。
      panel.style.position = 'fixed';
      panel.style.inset = 'auto';
      panel.style.margin = '0';
      panel.style.width = `${width}px`;
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
    },
    clickLocalIntakeZone() {
      const input = this.$refs.localIntakeFile;
      if (!input || this.localIntakeBusy) return;
      input.click();
    },
    onLocalIntakeDragLeave(event) {
      const zone = event && event.currentTarget;
      const related = event && event.relatedTarget;
      if (zone && related && zone.contains(related)) return;
      this.localIntakeDragOver = false;
    },
    async onLocalIntakeDrop(event) {
      if (!this.localIntakeIsOpen() || this.localIntakeBusy) return;
      this.localIntakeDragOver = false;
      const files = event && event.dataTransfer && event.dataTransfer.files
        ? Array.from(event.dataTransfer.files)
        : [];
      await this.acceptLocalIntakeFiles(files, { fromPaste: false });
    },
    async onLocalIntakePaste(event) {
      if (!this.localIntakeIsOpen() || this.localIntakeBusy) return;
      const panel = this.$refs.localIntake;
      const target = event && event.target;
      if (
        panel
        && target
        && target !== panel
        && !panel.contains(target)
        && target.closest
        && target.closest('input, textarea, [contenteditable="true"]')
      ) {
        return;
      }
      if (event && event.preventDefault) event.preventDefault();
      const clipboard = event && event.clipboardData;
      const files = [];
      if (clipboard && clipboard.items) {
        for (const item of Array.from(clipboard.items)) {
          if (!item || item.kind !== 'file') continue;
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
      if (!files.length && clipboard && clipboard.files && clipboard.files.length) {
        files.push(...Array.from(clipboard.files));
      }
      const hasText = Boolean(
        clipboard
        && (
          (clipboard.types && Array.from(clipboard.types).some((type) => /^text\//i.test(type)))
          || Boolean(clipboard.getData && (clipboard.getData('text/plain') || clipboard.getData('text/html')))
        ),
      );
      await this.acceptLocalIntakeFiles(files, { fromPaste: true, hasText });
    },
    async onLocalIntakeFileChange(event) {
      if (!this.localIntakeIsOpen() || this.localIntakeBusy) return;
      const input = event && event.target;
      const list = input && input.files ? Array.from(input.files) : [];
      if (!list.length) return;
      await this.acceptLocalIntakeFiles(list, { fromPaste: false });
      if (input) input.value = '';
    },
    localIntakeImageFiles(files) {
      return (files || []).filter((file) => this.isLocalIntakeImage(file));
    },
    isLocalIntakeImage(file) {
      if (!file) return false;
      if (/^image\/(jpeg|jpg|pjpeg|png|webp|bmp|x-ms-bmp)$/i.test(file.type || '')) return true;
      return /\.(jpe?g|jfif|pjpeg|png|webp|bmp)$/i.test(file.name || '');
    },
    setLocalIntakeError(message) {
      this.localIntakeError = message;
      if (message) this.showToast(message);
    },
    async acceptLocalIntakeFiles(files, options) {
      const fromPaste = Boolean(options && options.fromPaste);
      const hasText = Boolean(options && options.hasText);
      const imageFiles = this.localIntakeImageFiles(files);
      if (imageFiles.length > 1) {
        this.setLocalIntakeError('一次一张');
        return;
      }
      if (imageFiles.length === 1) {
        await this.handoffLocalIntakeFile(imageFiles[0]);
        return;
      }
      if (fromPaste) {
        this.setLocalIntakeError(hasText ? '贴进来的是文字，请改贴一张图片' : '剪贴板里没有图片');
        return;
      }
      if ((files || []).length > 1) {
        this.setLocalIntakeError('一次一张');
        return;
      }
      this.setLocalIntakeError('只支持 JPEG、PNG、WebP、BMP');
    },
    async handoffLocalIntakeFile(file) {
      if (!this.isLocalIntakeImage(file)) {
        this.setLocalIntakeError('只支持 JPEG、PNG、WebP、BMP');
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        this.setLocalIntakeError('单张不超过 8MB');
        return;
      }
      const item = this.activeSlot;
      if (!item || (item.slot !== 'cover' && item.slot !== 'gallery')) return;
      this.localIntakeBusy = true;
      this.localIntakeError = '';
      try {
        const dataUrl = await this.readLocalIntakeFile(file);
        const result = await this.call('placeLocalImage', {
          slot: item.slot,
          index: item.index,
          dataUrl,
        });
        if (!result || result.ok === false) {
          this.setLocalIntakeError((result && result.message) || '读图失败');
          return;
        }
        this.closeLocalIntake();
        await this.refresh();
      } catch (err) {
        this.setLocalIntakeError(err && err.message ? err.message : '读图失败');
      } finally {
        this.localIntakeBusy = false;
      }
    },
    readLocalIntakeFile(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读图失败'));
        reader.readAsDataURL(file);
      });
    },
    toggleSlotPromptExpanded() {
      if (!this.canOpenSlotPrompt) {
        this.slotPromptExpanded = false;
        return;
      }
      this.slotPromptExpanded = !this.slotPromptExpanded;
      if (this.slotPromptExpanded) {
        this.aspectPanelOpen = false;
        this.albumStyleOpen = false;
        this.uploadRefsPanelOpen = false;
        this.uploadRefAddMenuOpen = false;
      }
    },
    showSlide(index) {
      const item = this.slots[Number(index)];
      if (!item) return;
      this.activeKey = this.promptKey(item);
      if (Object.values(this.promptOpen).some(Boolean)) {
        this.promptOpen = { [this.activeKey]: true };
      }
    },
    stepImage(delta) {
      if (!this.slots.length) return;
      const index = this.slots.findIndex((item) => this.promptKey(item) === this.activeKey);
      const current = index < 0 ? 0 : index;
      const next = (current + delta + this.slots.length) % this.slots.length;
      this.showSlide(next);
    },
    resetPreview() {
      this.previewMode = 'note';
      this.activeKey = 'cover-0';
      this.promptOpen = {};
    },
    async loadPreviews() {
      const next = { ...this.previews };
      let changed = false;
      const live = new Set();
      for (const item of this.slots) {
        const versions = item.image && Array.isArray(item.image.versions) ? item.image.versions : [];
        for (let index = 0; index < versions.length; index += 1) {
          const version = versions[index];
          const key = `${version.path}@${version.revisedAt || 0}`;
          live.add(key);
          if (next[key]) continue;
          const result = await this.call('previewImage', {
            slot: item.slot,
            index: item.index,
            version: index + 1,
          });
          if (result && result.ok && result.dataUrl) {
            next[key] = result.dataUrl;
            changed = true;
          }
        }
      }
      for (const key of Object.keys(next)) {
        if (live.has(key)) continue;
        delete next[key];
        changed = true;
      }
      if (changed) this.previews = next;
    },
    setSlotPrompt(item) {
      const value = String(item.prompt || '');
      const editor = this.editor && typeof this.editor === 'object'
        ? this.editor
        : { cover: '', gallery: [] };
      if (item.slot === 'cover') {
        this.editor = { ...editor, cover: value };
        return;
      }
      const gallery = Array.isArray(editor.gallery) ? editor.gallery.slice() : [];
      while (gallery.length < item.index) gallery.push('');
      gallery[item.index - 1] = value;
      this.editor = { ...editor, gallery };
    },
    slotDrawDisabled(item) {
      return !this.hostReady
        || this.job.running
        || this.pendingCall
        || !this.draft;
    },
    drawLabel(item) {
      return item.image && item.image.status === '成功' ? '再画一张' : '画这张';
    },
    async onDraw(item) {
      if (!item || this.slotDrawDisabled(item)) return;
      this.pendingCall = true;
      try {
        const result = await this.call('generateImages', {
          slot: item.slot,
          index: item.index,
          look: this.selectedLook,
          promptEdits: {
            cover: this.editor && this.editor.cover ? this.editor.cover : '',
            gallery: this.editor && Array.isArray(this.editor.gallery) ? this.editor.gallery.slice() : [],
          },
        });
        if (this.noteRejection(result)) return;
        this.ensurePoll();
        await this.refresh();
      } finally {
        this.pendingCall = false;
      }
    },
    async onChooseVersion(item, version) {
      if (!this.hostReady || this.job.running || !item) return;
      const result = await this.call('chooseImage', {
        slot: item.slot,
        index: item.index,
        version,
      });
      if (result && result.ok === false) {
        this.showToast(result.message || '没有这一张');
        return;
      }
      await this.refresh();
    },
    async onReveal(item) {
      if (!this.hostReady || !item) return;
      const result = await this.call('revealImage', { slot: item.slot, index: item.index });
      if (result && result.ok === false) this.showToast(result.message || '打不开文件夹');
    },
    async onCopyPost() {
      const text = this.postText();
      if (!text) return;
      await this.writeClipboard(text);
    },
    markCopyFeedback(key, ok) {
      if (this.copyFeedbackTimer) {
        clearTimeout(this.copyFeedbackTimer);
        this.copyFeedbackTimer = null;
      }
      this.copyFeedbackKey = key;
      this.copyFeedbackOk = ok;
      this.copyFeedbackTimer = setTimeout(() => {
        this.copyFeedbackKey = '';
        this.copyFeedbackOk = null;
        this.copyFeedbackTimer = null;
      }, 2000);
    },
    async dataUrlToPngBlob(dataUrl) {
      const raw = String(dataUrl || '').trim();
      if (!raw) throw new Error('empty');
      const img = new Image();
      img.decoding = 'async';
      img.src = raw;
      if (typeof img.decode === 'function') await img.decode();
      else {
        await new Promise((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('load'));
        });
      }
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      if (!canvas.width || !canvas.height) throw new Error('size');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('ctx');
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((part) => {
          if (part) resolve(part);
          else reject(new Error('toBlob'));
        }, 'image/png');
      });
      return blob;
    },
    async onCopySlotImage(item) {
      if (!this.slotCanCopy(item)) return;
      const key = this.promptKey(item);
      const dataUrl = this.slotPreview(item);
      try {
        const blob = await this.dataUrlToPngBlob(dataUrl);
        if (!navigator.clipboard || typeof navigator.clipboard.write !== 'function' || typeof ClipboardItem === 'undefined') {
          throw new Error('clipboard');
        }
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        this.markCopyFeedback(key, true);
        this.showToast('已复制', { type: 'success' });
      } catch (err) {
        this.markCopyFeedback(key, false);
        this.showToast('没有复制成功');
      }
    },
    closePublishNote() {
      this.stopPublishExpiryTick();
      this.publishOpen = false;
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
          this.openPublishNote();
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
    publishImagesReady() {
      const slots = Array.isArray(this.slots) ? this.slots : [];
      if (!slots.length) return false;
      return slots.every((item) => {
        const image = item && item.image;
        return Boolean(
          image
          && image.status === '成功'
          && image.path
          && this.slotPreview(item),
        );
      });
    },
    async openPublishNote() {
      if (!this.hostReady) return;
      this.stopPublishExpiryTick();
      this.publishOpen = true;
      this.publishUrl = '';
      this.publishExpiresAt = '';
      this.publishQr = '';
      this.publishError = '';
      this.publishSawLiveCountdown = false;
      if (!this.publishImagesReady()) {
        this.publishBusy = false;
        this.publishRegenOnExpire = false;
        this.publishError = '把每一张图片都补全';
        return;
      }
      this.publishBusy = true;
      try {
        const result = await this.call('publishNote', {});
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
    publishExpiresLabel() {
      const raw = String(this.publishExpiresAt || '').trim();
      if (!raw) return '';
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) return raw;
      const pad = (part) => String(part).padStart(2, '0');
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    },
    openImageFullscreen() {
      const src = this.activeSlot ? this.slotPreview(this.activeSlot) : '';
      if (!src) return;
      this.fullscreenPreview = src;
      const dialog = this.$refs.imageFullscreen;
      if (!dialog || typeof dialog.showModal !== 'function') return;
      if (!dialog.open) dialog.showModal();
      this.ensureFullscreenLightDismiss(dialog);
    },
    closeImageFullscreen() {
      const dialog = this.$refs.imageFullscreen;
      if (dialog && dialog.open) dialog.close();
    },
    onFullscreenDialogClick(event) {
      const dialog = this.$refs.imageFullscreen;
      if (!dialog) return;
      if (event.target === dialog) dialog.close();
    },
    ensureFullscreenLightDismiss(dialog) {
      if (!dialog || dialog.dataset.lightDismissBound === '1') return;
      if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
        dialog.dataset.lightDismissBound = '1';
        return;
      }
      const outside = (e, node) => {
        const r = node.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog) && dialog.open) dialog.close();
      });
      dialog.dataset.lightDismissBound = '1';
    },
    async writeClipboard(text) {
      try {
        await navigator.clipboard.writeText(text);
        this.showToast('已复制', { type: 'success' });
      } catch (err) {
        this.showToast('没有复制成功');
      }
    },
  };
};
