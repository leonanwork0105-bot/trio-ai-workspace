// Sticker Center:
//  Tab A: Full Sticker Pack Manager (Cover image, Tab Icon, batch multi-image upload, manage existing packs)
//  Tab B: Single Sticker Canvas Studio (512x512 photo/brush/text/cutout/outline -> save into any pack)

import { apiJson, uploadFile, escapeHtml, showToast } from './api.js';

const SIZE = 512;

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function addWhiteOutlineToImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const art = document.createElement('canvas');
      art.width = SIZE;
      art.height = SIZE;
      const actx = art.getContext('2d');
      const maxDim = SIZE - 44;
      const scale = Math.min(maxDim / img.width, maxDim / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      actx.drawImage(img, (SIZE - dw) / 2, (SIZE - dh) / 2, dw, dh);

      // Build white die-cut silhouette
      const sil = document.createElement('canvas');
      sil.width = SIZE;
      sil.height = SIZE;
      const sctx = sil.getContext('2d');
      sctx.drawImage(art, 0, 0);
      sctx.globalCompositeOperation = 'source-in';
      sctx.fillStyle = '#FFFFFF';
      sctx.fillRect(0, 0, SIZE, SIZE);

      const out = document.createElement('canvas');
      out.width = SIZE;
      out.height = SIZE;
      const octx = out.getContext('2d');
      const ring = document.createElement('canvas');
      ring.width = SIZE;
      ring.height = SIZE;
      const rctx = ring.getContext('2d');
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        rctx.drawImage(sil, Math.cos(a) * 9, Math.sin(a) * 9);
      }
      octx.save();
      octx.shadowColor = 'rgba(15, 23, 42, 0.22)';
      octx.shadowBlur = 10;
      octx.shadowOffsetY = 4;
      octx.drawImage(ring, 0, 0);
      octx.restore();
      octx.drawImage(art, 0, 0);
      resolve(out.toDataURL('image/png'));
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

export class StickerStudio {
  constructor({ getState, onStickerSavedAndSend, onPackSelected }) {
    this.getState = getState;
    this.onStickerSavedAndSend = onStickerSavedAndSend;
    this.onPackSelected = onPackSelected;

    this.modal = document.getElementById('sticker-studio-modal');
    this.activeCenterTab = 'packs'; // 'packs' | 'single'

    // --- Pack Manager State ---
    this.editingPackId = null; // null = create new pack
    this.packCoverData = null; // { previewUrl, file?, dataUrl?, existingUrl? }
    this.packIconData = null;
    this.packPendingStickers = []; // newly added before saving: { tempId, name, previewUrl, file?, dataUrl? }

    // --- Single Sticker Canvas State ---
    this.canvas = document.getElementById('studio-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.drawCanvas = document.createElement('canvas');
    this.drawCanvas.width = SIZE;
    this.drawCanvas.height = SIZE;
    this.drawCtx = this.drawCanvas.getContext('2d');
    this.drawHistory = [];
    this.processedImgCanvas = null;

    this.mode = 'move';
    this.baseImage = null;
    this.imgX = SIZE / 2;
    this.imgY = SIZE / 2 - 14;
    this.imgScale = 1.0;
    this.imgRot = 0;
    this.shape = 'none';
    this.outline = true;
    this.removeBg = false;
    this.bgTolerance = 38;
    this.brushColor = '#0f766e';
    this.brushSize = 10;
    this.text = '';
    this.textX = SIZE / 2;
    this.textY = SIZE - 62;
    this.textColor = '#ffffff';
    this.textStroke = '#1e293b';
    this.textSize = 62;

    this.isPointerDown = false;
    this.dragTarget = null;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.origTargetX = 0;
    this.origTargetY = 0;
    this.lastDrawPt = null;

    this.bindCenterTabs();
    this.bindPackManagerControls();
    this.bindSingleStudioControls();
    this.renderSingleCanvas();
  }

  open(tab = 'packs', packId = null) {
    this.modal.classList.remove('hidden');
    this.switchCenterTab(tab);
    this.refreshPacksUi();
    if (tab === 'packs') {
      if (packId) this.loadPackIntoForm(packId);
      else this.resetPackForm();
    }
    this.renderSingleCanvas();
  }

  close() {
    this.modal.classList.add('hidden');
  }

  switchCenterTab(tab) {
    this.activeCenterTab = tab;
    document.querySelectorAll('[data-center-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.centerTab === tab);
    });
    document.getElementById('center-tab-packs').classList.toggle('hidden', tab !== 'packs');
    document.getElementById('center-tab-single').classList.toggle('hidden', tab !== 'single');
    if (tab === 'single') this.populateTargetPackSelect();
  }

  bindCenterTabs() {
    document.querySelectorAll('[data-center-tab]').forEach((btn) => {
      btn.addEventListener('click', () => this.switchCenterTab(btn.dataset.centerTab));
    });
  }

  // ==========================================================
  // TAB A: STICKER PACK MANAGER (整組貼圖包：封面、圖示、多圖上傳)
  // ==========================================================
  bindPackManagerControls() {
    document.getElementById('btn-new-pack-form').addEventListener('click', () => {
      this.resetPackForm();
      this.renderPackManagerList();
    });

    document.getElementById('pack-cover-input').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const dataUrl = await readFileAsDataUrl(file);
      this.packCoverData = { previewUrl: dataUrl, file };
      this.renderPackBrandPreviews();
      e.target.value = '';
    });

    document.getElementById('pack-icon-input').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const dataUrl = await readFileAsDataUrl(file);
      this.packIconData = { previewUrl: dataUrl, file };
      this.renderPackBrandPreviews();
      e.target.value = '';
    });

    document.getElementById('pack-batch-files').addEventListener('change', async (e) => {
      await this.queueBatchStickerFiles(e.target.files);
      e.target.value = '';
    });

    const dropzone = document.getElementById('pack-dropzone');
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      if (e.dataTransfer?.files?.length) {
        await this.queueBatchStickerFiles(e.dataTransfer.files);
      }
    });

    document.getElementById('btn-save-pack').addEventListener('click', () => this.savePackForm());

    document.getElementById('btn-delete-active-pack').addEventListener('click', async () => {
      if (!this.editingPackId) return;
      const pack = this.getState().stickerPacks.find((p) => p.id === this.editingPackId);
      if (!confirm(`確定要刪除整組貼圖包「${pack?.name || ''}」嗎？`)) return;
      try {
        await apiJson(`/api/sticker-packs/${this.editingPackId}`, { method: 'DELETE' });
        showToast('已刪除貼圖組');
        this.resetPackForm();
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  async queueBatchStickerFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) {
      showToast('請選擇圖片檔（PNG / WebP / JPG / GIF）');
      return;
    }
    const autoOutline = document.getElementById('pack-auto-outline').checked;
    for (const file of files) {
      const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 20) || '貼圖';
      if (autoOutline) {
        try {
          const outlinedUrl = await addWhiteOutlineToImageFile(file);
          this.packPendingStickers.push({
            tempId: `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: baseName,
            previewUrl: outlinedUrl,
            dataUrl: outlinedUrl
          });
        } catch (_) {
          const url = URL.createObjectURL(file);
          this.packPendingStickers.push({
            tempId: `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: baseName,
            previewUrl: url,
            file
          });
        }
      } else {
        const url = URL.createObjectURL(file);
        this.packPendingStickers.push({
          tempId: `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: baseName,
          previewUrl: url,
          file
        });
      }
    }
    this.renderPackStickersGrid();
  }

  resetPackForm() {
    this.editingPackId = null;
    this.packCoverData = null;
    this.packIconData = null;
    this.packPendingStickers = [];
    document.getElementById('pack-edit-id').value = '';
    document.getElementById('pack-form-heading').textContent = '建立新的整組貼圖包';
    document.getElementById('btn-delete-active-pack').classList.add('hidden');
    document.getElementById('pack-name-input').value = '';
    document.getElementById('pack-desc-input').value = '';
    document.getElementById('btn-save-pack').textContent = '儲存並上架貼圖組';
    this.renderPackBrandPreviews();
    this.renderPackStickersGrid();
  }

  loadPackIntoForm(packId) {
    const pack = (this.getState().stickerPacks || []).find((p) => p.id === packId);
    if (!pack) {
      this.resetPackForm();
      return;
    }
    this.editingPackId = pack.id;
    this.packPendingStickers = [];
    this.packCoverData = pack.coverUrl ? { previewUrl: pack.coverUrl, existingUrl: pack.coverUrl } : null;
    this.packIconData = pack.iconUrl ? { previewUrl: pack.iconUrl, existingUrl: pack.iconUrl } : null;

    document.getElementById('pack-edit-id').value = pack.id;
    document.getElementById('pack-form-heading').textContent = `編輯貼圖組：${pack.name}`;
    document.getElementById('btn-delete-active-pack').classList.remove('hidden');
    document.getElementById('pack-name-input').value = pack.name || '';
    document.getElementById('pack-desc-input').value = pack.description || '';
    document.getElementById('btn-save-pack').textContent = '儲存變更';

    this.renderPackManagerList();
    this.renderPackBrandPreviews();
    this.renderPackStickersGrid();
  }

  refreshPacksUi() {
    this.renderPackManagerList();
    this.populateTargetPackSelect();
    if (this.editingPackId) {
      const stillExists = (this.getState().stickerPacks || []).some((p) => p.id === this.editingPackId);
      if (!stillExists) this.resetPackForm();
      else this.renderPackStickersGrid();
    }
  }

  renderPackManagerList() {
    const listEl = document.getElementById('pack-manager-list');
    if (!listEl) return;
    const packs = this.getState().stickerPacks || [];
    if (packs.length === 0) {
      listEl.innerHTML = '<div class="empty-state" style="padding:20px 8px;font-size:12px">尚未建立自訂貼圖組<br/>請於右側建立第一組</div>';
      return;
    }
    listEl.innerHTML = packs.map((p) => `
      <button class="pack-list-item ${this.editingPackId === p.id ? 'active' : ''}" data-edit-pack="${escapeHtml(p.id)}">
        ${p.iconUrl || p.coverUrl
          ? `<img class="pack-list-thumb" src="${escapeHtml(p.iconUrl || p.coverUrl)}" alt=""/>`
          : `<div class="pack-list-thumb"></div>`
        }
        <div class="pack-list-info">
          <div class="pack-list-name">${escapeHtml(p.name)}</div>
          <div class="pack-list-sub">${(p.stickers || []).length} 張貼圖</div>
        </div>
      </button>
    `).join('');

    listEl.querySelectorAll('[data-edit-pack]').forEach((btn) => {
      btn.addEventListener('click', () => this.loadPackIntoForm(btn.dataset.editPack));
    });
  }

  renderPackBrandPreviews() {
    const coverEl = document.getElementById('pack-cover-preview');
    const iconEl = document.getElementById('pack-icon-preview');
    coverEl.innerHTML = this.packCoverData?.previewUrl
      ? `<img src="${escapeHtml(this.packCoverData.previewUrl)}" alt="封面"/>`
      : '<span class="placeholder-text">封面預覽</span>';
    iconEl.innerHTML = this.packIconData?.previewUrl
      ? `<img src="${escapeHtml(this.packIconData.previewUrl)}" alt="圖示"/>`
      : '<span class="placeholder-text">圖示</span>';
  }

  renderPackStickersGrid() {
    const grid = document.getElementById('pack-stickers-grid');
    if (!grid) return;
    const existingPack = this.editingPackId
      ? (this.getState().stickerPacks || []).find((p) => p.id === this.editingPackId)
      : null;
    const savedStickers = existingPack?.stickers || [];

    if (savedStickers.length === 0 && this.packPendingStickers.length === 0) {
      grid.innerHTML = '';
      return;
    }

    const savedHtml = savedStickers.map((s) => `
      <div class="pack-stk-card">
        <img src="${escapeHtml(s.url)}" alt="${escapeHtml(s.name)}" />
        <div style="font-size:11.5px;color:#5A6577;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(s.name)}</div>
        <button class="pack-stk-remove" type="button" data-del-saved-stk="${escapeHtml(s.id)}" title="移除這張貼圖">×</button>
      </div>
    `).join('');

    const pendingHtml = this.packPendingStickers.map((s, idx) => `
      <div class="pack-stk-card" style="border-color:#0F766E;background:#F7FDFB">
        <img src="${escapeHtml(s.previewUrl)}" alt="${escapeHtml(s.name)}" />
        <input type="text" value="${escapeHtml(s.name)}" data-rename-pending="${idx}" maxlength="20" placeholder="名稱" />
        <button class="pack-stk-remove" type="button" data-del-pending-stk="${idx}" title="取消上傳">×</button>
      </div>
    `).join('');

    grid.innerHTML = savedHtml + pendingHtml;

    grid.querySelectorAll('[data-rename-pending]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.dataset.renamePending);
        if (this.packPendingStickers[idx]) this.packPendingStickers[idx].name = inp.value;
      });
    });

    grid.querySelectorAll('[data-del-pending-stk]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.packPendingStickers.splice(Number(btn.dataset.delPendingStk), 1);
        this.renderPackStickersGrid();
      });
    });

    grid.querySelectorAll('[data-del-saved-stk]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!this.editingPackId) return;
        if (!confirm('要從貼圖組移除這張貼圖嗎？')) return;
        try {
          await apiJson(`/api/sticker-packs/${this.editingPackId}/stickers/${btn.dataset.delSavedStk}`, {
            method: 'DELETE'
          });
          showToast('已移除貼圖');
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  async savePackForm() {
    const name = document.getElementById('pack-name-input').value.trim();
    const description = document.getElementById('pack-desc-input').value.trim();
    const { currentMemberId } = this.getState();

    if (!name) {
      showToast('請輸入貼圖組名稱');
      return;
    }

    const saveBtn = document.getElementById('btn-save-pack');
    saveBtn.disabled = true;
    const origLabel = saveBtn.textContent;
    saveBtn.textContent = '上傳處理中...';

    try {
      // Upload cover & icon files via binary streaming endpoint if new files were chosen
      let coverUrl = this.packCoverData?.existingUrl || null;
      if (this.packCoverData?.file) {
        const up = await uploadFile(this.packCoverData.file, 'pack_cover');
        coverUrl = up.url;
      }

      let iconUrl = this.packIconData?.existingUrl || null;
      if (this.packIconData?.file) {
        const up = await uploadFile(this.packIconData.file, 'pack_icon');
        iconUrl = up.url;
      }

      // Upload all queued batch stickers
      const uploadedStickers = [];
      for (const item of this.packPendingStickers) {
        if (item.file) {
          const up = await uploadFile(item.file, 'stk');
          uploadedStickers.push({ name: item.name.trim() || '貼圖', url: up.url });
        } else if (item.dataUrl) {
          uploadedStickers.push({ name: item.name.trim() || '貼圖', dataUrl: item.dataUrl });
        }
      }

      if (this.editingPackId) {
        await apiJson(`/api/sticker-packs/${this.editingPackId}`, {
          method: 'PUT',
          body: JSON.stringify({ name, description, coverUrl, iconUrl })
        });
        if (uploadedStickers.length > 0) {
          await apiJson(`/api/sticker-packs/${this.editingPackId}/stickers`, {
            method: 'POST',
            body: JSON.stringify({ creatorId: currentMemberId, stickers: uploadedStickers })
          });
        }
        this.packPendingStickers = [];
        showToast(`貼圖組「${name}」已更新`);
        this.loadPackIntoForm(this.editingPackId);
      } else {
        if (uploadedStickers.length === 0) {
          showToast('請至少上傳一張貼圖');
          saveBtn.disabled = false;
          saveBtn.textContent = origLabel;
          return;
        }
        const { pack } = await apiJson('/api/sticker-packs', {
          method: 'POST',
          body: JSON.stringify({
            name,
            description,
            authorId: currentMemberId,
            coverUrl,
            iconUrl,
            stickers: uploadedStickers
          })
        });
        this.packPendingStickers = [];
        showToast(`整組貼圖包「${pack.name}」已上架（共 ${pack.stickers.length} 張）`);
        if (this.onPackSelected) this.onPackSelected(pack.id);
        this.loadPackIntoForm(pack.id);
      }
    } catch (err) {
      showToast(`儲存失敗：${err.message}`);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = this.editingPackId ? '儲存變更' : '儲存並上架貼圖組';
    }
  }

  // ==========================================================
  // TAB B: SINGLE STICKER STUDIO (單張繪製工坊)
  // ==========================================================
  populateTargetPackSelect() {
    const sel = document.getElementById('studio-target-pack');
    const newWrap = document.getElementById('studio-new-pack-wrap');
    if (!sel) return;
    const packs = this.getState().stickerPacks || [];
    const prev = sel.value;

    sel.innerHTML = [
      ...packs.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${(p.stickers || []).length}張)</option>`),
      `<option value="__new__">+ 建立新貼圖組</option>`
    ].join('');

    if (prev && Array.from(sel.options).some((o) => o.value === prev)) {
      sel.value = prev;
    } else if (packs.length > 0) {
      sel.value = packs[0].id;
    } else {
      sel.value = '__new__';
    }
    newWrap.classList.toggle('hidden', sel.value !== '__new__');
  }

  resetSingleCanvas() {
    this.baseImage = null;
    this.processedImgCanvas = null;
    this.imgX = SIZE / 2;
    this.imgY = SIZE / 2 - 14;
    this.imgScale = 1.0;
    this.imgRot = 0;
    this.shape = 'none';
    this.text = '';
    this.textX = SIZE / 2;
    this.textY = SIZE - 62;
    this.drawCtx.clearRect(0, 0, SIZE, SIZE);
    this.drawHistory = [];

    document.getElementById('studio-img-scale').value = '100';
    document.getElementById('val-img-scale').textContent = '100%';
    document.getElementById('studio-img-rot').value = '0';
    document.getElementById('val-img-rot').textContent = '0°';
    document.getElementById('studio-text-input').value = '';
    document.getElementById('studio-sticker-name').value = '';
    document.getElementById('studio-remove-bg').checked = false;
    document.getElementById('studio-bg-tol-wrap').classList.add('hidden');
    this.removeBg = false;

    document.querySelectorAll('#studio-shape-chips .chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.shape === 'none');
    });
    this.renderSingleCanvas();
  }

  bindSingleStudioControls() {
    document.getElementById('studio-target-pack').addEventListener('change', (e) => {
      document.getElementById('studio-new-pack-wrap').classList.toggle('hidden', e.target.value !== '__new__');
    });

    document.getElementById('studio-upload-img').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          this.baseImage = img;
          this.imgX = SIZE / 2;
          this.imgY = SIZE / 2 - 10;
          this.imgScale = 1.0;
          this.imgRot = 0;
          document.getElementById('studio-img-scale').value = '100';
          document.getElementById('val-img-scale').textContent = '100%';
          document.getElementById('studio-img-rot').value = '0';
          document.getElementById('val-img-rot').textContent = '0°';
          this.rebuildProcessedImage();
          this.renderSingleCanvas();
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    });

    document.getElementById('studio-btn-blank').addEventListener('click', () => {
      this.resetSingleCanvas();
      showToast('已清空畫布');
    });

    document.getElementById('studio-btn-undo').addEventListener('click', () => {
      if (this.drawHistory.length === 0) return;
      const prev = this.drawHistory.pop();
      this.drawCtx.clearRect(0, 0, SIZE, SIZE);
      if (prev) this.drawCtx.putImageData(prev, 0, 0);
      this.renderSingleCanvas();
    });

    document.getElementById('studio-btn-clear-draw').addEventListener('click', () => {
      this.pushDrawHistory();
      this.drawCtx.clearRect(0, 0, SIZE, SIZE);
      this.renderSingleCanvas();
    });

    document.querySelectorAll('[data-studio-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mode = btn.dataset.studioMode;
        document.querySelectorAll('[data-studio-mode]').forEach((b) => b.classList.toggle('active', b === btn));
        this.canvas.classList.toggle('drawing', this.mode === 'draw' || this.mode === 'erase');
      });
    });

    document.querySelectorAll('#studio-shape-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.shape = chip.dataset.shape;
        document.querySelectorAll('#studio-shape-chips .chip').forEach((c) => c.classList.toggle('active', c === chip));
        this.renderSingleCanvas();
      });
    });

    document.getElementById('studio-img-scale').addEventListener('input', (e) => {
      this.imgScale = Number(e.target.value) / 100;
      document.getElementById('val-img-scale').textContent = `${e.target.value}%`;
      this.renderSingleCanvas();
    });
    document.getElementById('studio-img-rot').addEventListener('input', (e) => {
      this.imgRot = Number(e.target.value);
      document.getElementById('val-img-rot').textContent = `${e.target.value}°`;
      this.renderSingleCanvas();
    });
    document.getElementById('studio-outline').addEventListener('change', (e) => {
      this.outline = e.target.checked;
      this.renderSingleCanvas();
    });
    document.getElementById('studio-remove-bg').addEventListener('change', (e) => {
      this.removeBg = e.target.checked;
      document.getElementById('studio-bg-tol-wrap').classList.toggle('hidden', !this.removeBg);
      this.rebuildProcessedImage();
      this.renderSingleCanvas();
    });
    document.getElementById('studio-bg-tol').addEventListener('input', (e) => {
      this.bgTolerance = Number(e.target.value);
      document.getElementById('val-bg-tol').textContent = e.target.value;
      this.rebuildProcessedImage();
      this.renderSingleCanvas();
    });

    document.getElementById('studio-brush-color').addEventListener('input', (e) => (this.brushColor = e.target.value));
    document.getElementById('studio-brush-size').addEventListener('input', (e) => (this.brushSize = Number(e.target.value)));

    document.getElementById('studio-text-input').addEventListener('input', (e) => {
      this.text = e.target.value;
      this.renderSingleCanvas();
    });
    document.getElementById('studio-text-color').addEventListener('input', (e) => {
      this.textColor = e.target.value;
      this.renderSingleCanvas();
    });
    document.getElementById('studio-text-stroke').addEventListener('input', (e) => {
      this.textStroke = e.target.value;
      this.renderSingleCanvas();
    });
    document.getElementById('studio-text-size').addEventListener('input', (e) => {
      this.textSize = Number(e.target.value);
      this.renderSingleCanvas();
    });

    document.getElementById('studio-btn-save').addEventListener('click', () => this.saveSingleSticker(false));
    document.getElementById('studio-btn-save-send').addEventListener('click', () => this.saveSingleSticker(true));

    this.canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    window.addEventListener('pointerup', () => this.onPointerUp());
  }

  getCanvasPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * SIZE,
      y: ((e.clientY - rect.top) / rect.height) * SIZE
    };
  }

  pushDrawHistory() {
    try {
      this.drawHistory.push(this.drawCtx.getImageData(0, 0, SIZE, SIZE));
      if (this.drawHistory.length > 20) this.drawHistory.shift();
    } catch (_) {}
  }

  onPointerDown(e) {
    const pt = this.getCanvasPoint(e);
    this.isPointerDown = true;

    if (this.mode === 'draw' || this.mode === 'erase') {
      this.pushDrawHistory();
      this.lastDrawPt = pt;
      this.drawStrokeSegment(pt, pt);
      this.renderSingleCanvas();
      return;
    }

    this.dragStartX = pt.x;
    this.dragStartY = pt.y;
    if (this.text.trim()) {
      const distText = Math.hypot(pt.x - this.textX, pt.y - this.textY);
      if (distText < Math.max(85, this.text.length * this.textSize * 0.45) && Math.abs(pt.y - this.textY) < this.textSize * 0.85) {
        this.dragTarget = 'text';
        this.origTargetX = this.textX;
        this.origTargetY = this.textY;
        return;
      }
    }
    if (this.baseImage) {
      this.dragTarget = 'image';
      this.origTargetX = this.imgX;
      this.origTargetY = this.imgY;
    }
  }

  onPointerMove(e) {
    if (!this.isPointerDown) return;
    const pt = this.getCanvasPoint(e);
    if (this.mode === 'draw' || this.mode === 'erase') {
      if (this.lastDrawPt) {
        this.drawStrokeSegment(this.lastDrawPt, pt);
        this.lastDrawPt = pt;
        this.renderSingleCanvas();
      }
      return;
    }
    const dx = pt.x - this.dragStartX;
    const dy = pt.y - this.dragStartY;
    if (this.dragTarget === 'text') {
      this.textX = this.origTargetX + dx;
      this.textY = this.origTargetY + dy;
      this.renderSingleCanvas();
    } else if (this.dragTarget === 'image') {
      this.imgX = this.origTargetX + dx;
      this.imgY = this.origTargetY + dy;
      this.renderSingleCanvas();
    }
  }

  onPointerUp() {
    this.isPointerDown = false;
    this.dragTarget = null;
    this.lastDrawPt = null;
  }

  drawStrokeSegment(a, b) {
    const ctx = this.drawCtx;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = this.mode === 'erase' ? this.brushSize * 2.2 : this.brushSize;
    if (this.mode === 'erase') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = this.brushColor;
    }
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  }

  rebuildProcessedImage() {
    if (!this.baseImage) {
      this.processedImgCanvas = null;
      return;
    }
    const img = this.baseImage;
    const maxDim = 480;
    const ratio = Math.min(maxDim / img.width, maxDim / img.height, 1);
    const w = Math.max(1, Math.round(img.width * ratio));
    const h = Math.max(1, Math.round(img.height * ratio));

    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d');
    octx.drawImage(img, 0, 0, w, h);

    if (this.removeBg) {
      const imgData = octx.getImageData(0, 0, w, h);
      const d = imgData.data;
      const bgR = d[0], bgG = d[1], bgB = d[2];
      const tol = this.bgTolerance;
      for (let i = 0; i < d.length; i += 4) {
        const dist = Math.hypot(d[i] - bgR, d[i + 1] - bgG, d[i + 2] - bgB);
        if (dist < tol) d[i + 3] = 0;
        else if (dist < tol + 18) d[i + 3] = Math.round(((dist - tol) / 18) * d[i + 3]);
      }
      octx.putImageData(imgData, 0, 0);
    }
    this.processedImgCanvas = off;
  }

  applyShapeClip(ctx, x, y, w, h) {
    if (this.shape === 'none') return;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const r = Math.min(w, h) / 2;
    ctx.beginPath();
    if (this.shape === 'circle') ctx.arc(cx, cy, r, 0, Math.PI * 2);
    else if (this.shape === 'rounded') ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.22);
    else if (this.shape === 'heart') {
      const topY = cy - r * 0.32;
      ctx.moveTo(cx, cy + r * 0.92);
      ctx.bezierCurveTo(cx - r * 1.25, cy + r * 0.15, cx - r * 0.95, topY - r * 0.72, cx, topY);
      ctx.bezierCurveTo(cx + r * 0.95, topY - r * 0.72, cx + r * 1.25, cy + r * 0.15, cx, cy + r * 0.92);
    } else if (this.shape === 'star') {
      let rot = -Math.PI / 2;
      const step = Math.PI / 5;
      ctx.moveTo(cx, cy - r);
      for (let i = 0; i < 5; i++) {
        ctx.lineTo(cx + Math.cos(rot) * r, cy + Math.sin(rot) * r);
        rot += step;
        ctx.lineTo(cx + Math.cos(rot) * (r * 0.48), cy + Math.sin(rot) * (r * 0.48));
        rot += step;
      }
      ctx.closePath();
    }
    ctx.clip();
  }

  composeArtworkCanvas() {
    const art = document.createElement('canvas');
    art.width = SIZE;
    art.height = SIZE;
    const actx = art.getContext('2d');

    const src = this.processedImgCanvas || this.baseImage;
    if (src) {
      const fit = Math.min(350 / src.width, 350 / src.height);
      const dw = src.width * fit * this.imgScale;
      const dh = src.height * fit * this.imgScale;
      actx.save();
      actx.translate(this.imgX, this.imgY);
      actx.rotate((this.imgRot * Math.PI) / 180);
      this.applyShapeClip(actx, -dw / 2, -dh / 2, dw, dh);
      actx.drawImage(src, -dw / 2, -dh / 2, dw, dh);
      actx.restore();
    }

    actx.drawImage(this.drawCanvas, 0, 0);

    if (this.text.trim()) {
      actx.save();
      actx.font = `900 ${this.textSize}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
      actx.textAlign = 'center';
      actx.textBaseline = 'middle';
      actx.lineJoin = 'round';
      actx.lineWidth = Math.max(8, Math.round(this.textSize * 0.2));
      actx.strokeStyle = this.textStroke;
      actx.strokeText(this.text, this.textX, this.textY);
      actx.fillStyle = this.textColor;
      actx.fillText(this.text, this.textX, this.textY);
      actx.restore();
    }
    return art;
  }

  renderSingleCanvas() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, SIZE, SIZE);
    const art = this.composeArtworkCanvas();

    if (this.outline) {
      const sil = document.createElement('canvas');
      sil.width = SIZE;
      sil.height = SIZE;
      const sctx = sil.getContext('2d');
      sctx.drawImage(art, 0, 0);
      sctx.globalCompositeOperation = 'source-in';
      sctx.fillStyle = '#FFFFFF';
      sctx.fillRect(0, 0, SIZE, SIZE);

      const borderCanvas = document.createElement('canvas');
      borderCanvas.width = SIZE;
      borderCanvas.height = SIZE;
      const bctx = borderCanvas.getContext('2d');
      for (let i = 0; i < 16; i++) {
        const angle = (i / 16) * Math.PI * 2;
        bctx.drawImage(sil, Math.cos(angle) * 10, Math.sin(angle) * 10);
      }

      ctx.save();
      ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      ctx.drawImage(borderCanvas, 0, 0);
      ctx.restore();
    }
    ctx.drawImage(art, 0, 0);
  }

  isCanvasEmpty() {
    const data = this.ctx.getImageData(0, 0, SIZE, SIZE).data;
    for (let i = 3; i < data.length; i += 16) {
      if (data[i] > 10) return false;
    }
    return true;
  }

  exportTrimmedDataUrl() {
    const imgData = this.ctx.getImageData(0, 0, SIZE, SIZE).data;
    let minX = SIZE, minY = SIZE, maxX = 0, maxY = 0;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (imgData[(y * SIZE + x) * 4 + 3] > 10) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX <= minX || maxY <= minY) return this.canvas.toDataURL('image/png');

    const pad = 16;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(SIZE - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(SIZE - sy, maxY - minY + 1 + pad * 2);

    const out = document.createElement('canvas');
    out.width = SIZE;
    out.height = SIZE;
    const octx = out.getContext('2d');
    const scale = Math.min((SIZE - 24) / sw, (SIZE - 24) / sh, 1.8);
    const dw = sw * scale;
    const dh = sh * scale;
    octx.drawImage(this.canvas, sx, sy, sw, sh, (SIZE - dw) / 2, (SIZE - dh) / 2, dw, dh);
    return out.toDataURL('image/png');
  }

  async saveSingleSticker(sendImmediately) {
    if (this.isCanvasEmpty()) {
      showToast('畫布目前是空的，請先匯入圖片、手繪或輸入文字');
      return;
    }
    const { currentMemberId } = this.getState();
    const name = document.getElementById('studio-sticker-name').value.trim() || this.text.trim() || '自製貼圖';
    const targetPackVal = document.getElementById('studio-target-pack').value;
    const dataUrl = this.exportTrimmedDataUrl();

    try {
      let savedSticker = null;
      let targetPackId = targetPackVal;

      if (targetPackVal === '__new__') {
        const newPackName = document.getElementById('studio-new-pack-name').value.trim() || '三人自製貼圖';
        const { pack } = await apiJson('/api/sticker-packs', {
          method: 'POST',
          body: JSON.stringify({
            name: newPackName,
            authorId: currentMemberId,
            stickers: [{ name, dataUrl }]
          })
        });
        targetPackId = pack.id;
        savedSticker = pack.stickers[0];
      } else {
        const { added } = await apiJson(`/api/sticker-packs/${targetPackVal}/stickers`, {
          method: 'POST',
          body: JSON.stringify({
            creatorId: currentMemberId,
            stickers: [{ name, dataUrl }]
          })
        });
        savedSticker = added[0];
      }

      if (this.onPackSelected) this.onPackSelected(targetPackId);
      showToast(`已將「${name}」加入貼圖組`);

      if (sendImmediately && savedSticker && this.onStickerSavedAndSend) {
        await this.onStickerSavedAndSend(savedSticker);
        this.close();
      }
    } catch (err) {
      showToast(`儲存失敗：${err.message}`);
    }
  }
}
