// Right-Side Drawers: Search History, Notes, Albums, Media Vault, Group Settings (Minimalist SVG UI)

import {
  apiJson,
  uploadFile,
  escapeHtml,
  formatShortDateTime,
  formatDuration,
  formatFileSize,
  renderAvatarHtml,
  showToast
} from './api.js';
import { iconSvg } from './icons.js';
import { createVoiceBubbleHtml, bindVoicePlayerEvents } from './voice.js';

export class DrawerController {
  constructor({ getState, onJumpToMessage, onOpenLightbox, onOpenSaveToAlbum, onApplyTheme }) {
    this.getState = getState;
    this.onJumpToMessage = onJumpToMessage;
    this.onOpenLightbox = onOpenLightbox;
    this.onOpenSaveToAlbum = onOpenSaveToAlbum;
    this.onApplyTheme = onApplyTheme;

    this.drawerEl = document.getElementById('side-drawer');
    this.titleEl = document.getElementById('drawer-title');
    this.actionsEl = document.getElementById('drawer-header-actions');
    this.bodyEl = document.getElementById('drawer-body');
    this.backBtn = document.getElementById('btn-drawer-back');

    this.activeTab = null;
    this.activeAlbumId = null;
    this.mediaSubTab = 'photos';

    this.searchQuery = '';
    this.searchType = 'all';
    this.searchSender = 'all';
    this.searchDateFrom = '';
    this.searchDateTo = '';

    this.noteModalImages = [];
    this.albumNewFiles = [];
    this.savePhotoTarget = null;

    bindVoicePlayerEvents(this.bodyEl);
    this.bindStaticEvents();
  }

  bindStaticEvents() {
    document.getElementById('btn-close-drawer').addEventListener('click', () => this.close());
    this.backBtn.addEventListener('click', () => {
      if (this.activeTab === 'albums' && this.activeAlbumId) {
        this.activeAlbumId = null;
        this.render();
      }
    });

    document.getElementById('note-img-input').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      for (const f of files) {
        try {
          const uploaded = await uploadFile(f, 'note');
          this.noteModalImages.push({ url: uploaded.url, name: uploaded.name });
          this.renderNoteModalThumbs();
        } catch (err) {
          showToast(`照片上傳失敗：${err.message}`);
        }
      }
      e.target.value = '';
    });

    document.getElementById('btn-save-note').addEventListener('click', () => this.submitNoteModal());

    document.getElementById('album-photos-input').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      this.albumNewFiles.push(...files);
      this.renderAlbumCreatorThumbs();
      e.target.value = '';
    });
    document.getElementById('btn-create-album').addEventListener('click', () => this.submitAlbumModal());

    document.getElementById('btn-save-new-album').addEventListener('click', async () => {
      const titleInput = document.getElementById('save-new-album-title');
      const title = titleInput.value.trim();
      if (!title) {
        showToast('請輸入新相簿名稱');
        return;
      }
      if (!this.savePhotoTarget) return;
      const { currentMemberId } = this.getState();
      try {
        await apiJson('/api/albums', {
          method: 'POST',
          body: JSON.stringify({
            title,
            creatorId: currentMemberId,
            photos: [{ url: this.savePhotoTarget.url, name: this.savePhotoTarget.name, uploaderId: currentMemberId }],
            shareToChat: true
          })
        });
        titleInput.value = '';
        document.getElementById('save-to-album-modal').classList.add('hidden');
        showToast(`已建立相簿「${title}」並存入照片`);
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  open(tab, opts = {}) {
    this.activeTab = tab;
    if (tab === 'albums' && opts.albumId) this.activeAlbumId = opts.albumId;
    else if (tab !== 'albums') this.activeAlbumId = null;

    this.drawerEl.classList.remove('hidden');
    this.render();

    if (tab === 'search') {
      setTimeout(() => this.bodyEl.querySelector('#drawer-search-input')?.focus(), 40);
    }
    if (tab === 'notes' && opts.highlightNoteId) {
      setTimeout(() => {
        const card = this.bodyEl.querySelector(`[data-note-id="${opts.highlightNoteId}"]`);
        if (card) {
          card.scrollIntoView({ behavior: 'smooth', block: 'center' });
          card.style.boxShadow = '0 0 0 2px #0F766E';
          setTimeout(() => (card.style.boxShadow = ''), 1800);
        }
      }, 60);
    }
  }

  close() {
    this.activeTab = null;
    this.activeAlbumId = null;
    this.drawerEl.classList.add('hidden');
  }

  refreshIfOpen(targetTabs = null) {
    if (!this.activeTab) return;
    if (targetTabs && !targetTabs.includes(this.activeTab)) return;
    this.render();
  }

  render() {
    if (!this.activeTab) return;
    this.backBtn.classList.add('hidden');
    this.actionsEl.innerHTML = '';

    if (this.activeTab === 'search') this.renderSearch();
    else if (this.activeTab === 'notes') this.renderNotes();
    else if (this.activeTab === 'albums') this.renderAlbums();
    else if (this.activeTab === 'media') this.renderMedia();
    else if (this.activeTab === 'settings') this.renderSettings();
  }

  // ==================== 1. SEARCH PAST MESSAGES ====================
  renderSearch() {
    this.titleEl.textContent = '搜尋過去訊息';
    const { members } = this.getState();

    this.bodyEl.innerHTML = `
      <div class="search-box-wrap">
        <input id="drawer-search-input" class="form-input" type="search" placeholder="輸入關鍵字（對話、檔案名、貼圖名）" value="${escapeHtml(this.searchQuery)}" />
      </div>
      <div class="search-filter-block">
        <div class="filter-label">訊息類型</div>
        <div class="chip-row">
          ${[
            ['all', '全部'],
            ['text', '文字'],
            ['image', '照片'],
            ['video', '影片'],
            ['audio', '語音'],
            ['sticker', '貼圖']
          ].map(([k, lbl]) => `<button class="chip ${this.searchType === k ? 'active' : ''}" data-stype="${k}">${lbl}</button>`).join('')}
        </div>
        <div class="filter-label" style="margin-top:4px">傳送成員</div>
        <div class="chip-row">
          <button class="chip ${this.searchSender === 'all' ? 'active' : ''}" data-ssender="all">全部成員</button>
          ${members.map((m) => `<button class="chip ${this.searchSender === m.id ? 'active' : ''}" data-ssender="${m.id}">${escapeHtml(m.name)}</button>`).join('')}
        </div>
        <div class="filter-label" style="margin-top:4px">日期區間（選填）</div>
        <div class="form-row-2">
          <input type="date" id="search-date-from" class="form-input" value="${escapeHtml(this.searchDateFrom)}" />
          <input type="date" id="search-date-to" class="form-input" value="${escapeHtml(this.searchDateTo)}" />
        </div>
      </div>
      <div id="search-results-wrap"></div>
    `;

    const inp = this.bodyEl.querySelector('#drawer-search-input');
    inp.addEventListener('input', () => {
      this.searchQuery = inp.value;
      this.renderSearchResults();
    });

    this.bodyEl.querySelectorAll('[data-stype]').forEach((b) => {
      b.addEventListener('click', () => {
        this.searchType = b.dataset.stype;
        this.bodyEl.querySelectorAll('[data-stype]').forEach((x) => x.classList.toggle('active', x === b));
        this.renderSearchResults();
      });
    });

    this.bodyEl.querySelectorAll('[data-ssender]').forEach((b) => {
      b.addEventListener('click', () => {
        this.searchSender = b.dataset.ssender;
        this.bodyEl.querySelectorAll('[data-ssender]').forEach((x) => x.classList.toggle('active', x === b));
        this.renderSearchResults();
      });
    });

    this.bodyEl.querySelector('#search-date-from').addEventListener('change', (e) => {
      this.searchDateFrom = e.target.value;
      this.renderSearchResults();
    });
    this.bodyEl.querySelector('#search-date-to').addEventListener('change', (e) => {
      this.searchDateTo = e.target.value;
      this.renderSearchResults();
    });

    this.renderSearchResults();
  }

  renderSearchResults() {
    const wrap = this.bodyEl.querySelector('#search-results-wrap');
    if (!wrap) return;
    const { messages, members } = this.getState();
    const memberMap = Object.fromEntries(members.map((m) => [m.id, m]));
    const q = this.searchQuery.trim().toLowerCase();

    const filtered = messages.filter((m) => {
      if (m.unsent || m.type === 'system') return false;
      if (this.searchType !== 'all' && m.type !== this.searchType) return false;
      if (this.searchSender !== 'all' && m.senderId !== this.searchSender) return false;
      if (this.searchDateFrom && m.createdAt.slice(0, 10) < this.searchDateFrom) return false;
      if (this.searchDateTo && m.createdAt.slice(0, 10) > this.searchDateTo) return false;
      if (q) {
        const hay = [
          m.text || '',
          m.mediaName || '',
          m.sticker?.name || '',
          m.cardRef?.title || '',
          m.cardRef?.preview || ''
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).slice().reverse();

    if (filtered.length === 0) {
      wrap.innerHTML = `<div class="empty-state">沒有找到符合條件的訊息</div>`;
      return;
    }

    const highlight = (str) => {
      const safe = escapeHtml(str);
      if (!q) return safe;
      const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
      return safe.replace(re, '<mark>$1</mark>');
    };

    wrap.innerHTML = `
      <div class="search-summary">
        <span>共找到 <strong>${filtered.length}</strong> 筆訊息</span>
        <span>點擊可定位</span>
      </div>
      ${filtered.map((m) => {
        const sender = memberMap[m.senderId];
        const previewText = m.type === 'image'
          ? (m.text || `[照片] ${m.mediaName || ''}`)
          : m.type === 'video'
            ? (m.text || `[影片] ${m.mediaName || ''}`)
            : m.type === 'audio'
              ? `[語音訊息] ${formatDuration(m.duration)}`
              : m.type === 'sticker'
                ? `[貼圖] ${m.sticker?.name || ''}`
                : (m.text || '');
        const thumb = m.type === 'image' && m.mediaUrl
          ? `<img class="search-result-thumb" src="${escapeHtml(m.mediaUrl)}" alt=""/>`
          : '';
        return `
          <div class="search-result-item" data-jump-msg="${escapeHtml(m.id)}">
            ${renderAvatarHtml(sender, 'avatar-sm')}
            <div class="search-result-main">
              <div class="search-result-top">
                <span class="search-result-sender">${escapeHtml(sender?.name || '成員')}</span>
                <span class="search-result-time">${formatShortDateTime(m.createdAt)}</span>
              </div>
              <div class="search-result-text">${highlight(previewText)}</div>
            </div>
            ${thumb}
          </div>
        `;
      }).join('')}
    `;

    wrap.querySelectorAll('[data-jump-msg]').forEach((item) => {
      item.addEventListener('click', () => this.onJumpToMessage(item.dataset.jumpMsg));
    });
  }

  // ==================== 2. GROUP NOTES ====================
  openNoteModal(note = null) {
    document.getElementById('note-modal-title').textContent = note ? '編輯記事本' : '新增記事本';
    document.getElementById('note-edit-id').value = note ? note.id : '';
    document.getElementById('note-title-input').value = note ? note.title : '';
    document.getElementById('note-content-input').value = note ? note.content : '';
    document.getElementById('note-pin-check').checked = Boolean(note?.pinned);
    document.getElementById('note-share-wrap').classList.toggle('hidden', Boolean(note));
    document.getElementById('note-share-check').checked = true;
    this.noteModalImages = note ? (note.images || []).map((x) => ({ ...x })) : [];
    this.renderNoteModalThumbs();
    document.getElementById('note-editor-modal').classList.remove('hidden');
  }

  renderNoteModalThumbs() {
    const strip = document.getElementById('note-img-preview');
    strip.innerHTML = this.noteModalImages.map((img, i) => `
      <div class="thumb-item">
        <img src="${escapeHtml(img.url)}" alt=""/>
        <button type="button" data-rm-note-img="${i}">×</button>
      </div>
    `).join('');
    strip.querySelectorAll('[data-rm-note-img]').forEach((b) => {
      b.addEventListener('click', () => {
        this.noteModalImages.splice(Number(b.dataset.rmNoteImg), 1);
        this.renderNoteModalThumbs();
      });
    });
  }

  async submitNoteModal() {
    const id = document.getElementById('note-edit-id').value;
    const title = document.getElementById('note-title-input').value.trim();
    const content = document.getElementById('note-content-input').value.trim();
    const pinned = document.getElementById('note-pin-check').checked;
    const shareToChat = document.getElementById('note-share-check').checked;
    const { currentMemberId } = this.getState();

    if (!title && !content && this.noteModalImages.length === 0) {
      showToast('請輸入記事內容或附加照片');
      return;
    }

    try {
      if (id) {
        await apiJson(`/api/notes/${id}`, {
          method: 'PUT',
          body: JSON.stringify({ title, content, images: this.noteModalImages, pinned })
        });
        showToast('記事本已更新');
      } else {
        await apiJson('/api/notes', {
          method: 'POST',
          body: JSON.stringify({
            authorId: currentMemberId,
            title,
            content,
            images: this.noteModalImages,
            pinned,
            shareToChat
          })
        });
        showToast('已新增記事本');
      }
      document.getElementById('note-editor-modal').classList.add('hidden');
    } catch (err) {
      showToast(err.message);
    }
  }

  renderNotes() {
    const { notes, members, currentMemberId } = this.getState();
    const memberMap = Object.fromEntries(members.map((m) => [m.id, m]));
    this.titleEl.textContent = `群組記事本 (${notes.length})`;
    this.actionsEl.innerHTML = `<button id="btn-new-note" class="btn-primary-sm">新增記事</button>`;
    this.actionsEl.querySelector('#btn-new-note').addEventListener('click', () => this.openNoteModal(null));

    const sorted = notes.slice().sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

    if (sorted.length === 0) {
      this.bodyEl.innerHTML = `<div class="empty-state">尚未建立任何記事本<br/>點右上角「新增記事」記錄群組事項</div>`;
      return;
    }

    this.bodyEl.innerHTML = sorted.map((note) => {
      const author = memberMap[note.authorId];
      const liked = note.likes.includes(currentMemberId);
      const likeNames = note.likes.map((id) => memberMap[id]?.name).filter(Boolean).join('、');
      return `
        <article class="note-card ${note.pinned ? 'pinned' : ''}" data-note-id="${escapeHtml(note.id)}">
          <div class="note-card-head">
            ${renderAvatarHtml(author, 'avatar-sm')}
            <div class="note-meta">
              <div class="note-author">
                <span>${escapeHtml(author?.name || '成員')}</span>
                ${note.pinned ? '<span class="pin-badge">置頂</span>' : ''}
              </div>
              <div class="note-time">${formatShortDateTime(note.createdAt)}</div>
            </div>
            <button class="icon-btn sm" data-edit-note="${escapeHtml(note.id)}" title="編輯">${iconSvg('edit', 14)}</button>
            <button class="icon-btn sm danger" data-del-note="${escapeHtml(note.id)}" title="刪除">${iconSvg('trash', 14)}</button>
          </div>
          ${note.title ? `<div class="note-title">${escapeHtml(note.title)}</div>` : ''}
          ${note.content ? `<div class="note-body">${escapeHtml(note.content)}</div>` : ''}
          ${note.images?.length ? `
            <div class="note-img-grid">
              ${note.images.map((im, idx) => `<img src="${escapeHtml(im.url)}" data-note-img="${escapeHtml(note.id)}" data-idx="${idx}" alt=""/>`).join('')}
            </div>
          ` : ''}
          <div class="note-actions-row">
            <button class="note-act-btn ${liked ? 'liked' : ''}" data-like-note="${escapeHtml(note.id)}" title="${escapeHtml(likeNames || '按讚')}">
              ${iconSvg(liked ? 'heartFilled' : 'heart', 14)}
              <span>讚 ${note.likes.length || ''}</span>
            </button>
            <span class="note-act-btn" style="cursor:default">留言 ${note.comments.length}</span>
          </div>
          <div class="note-comments">
            ${note.comments.map((c) => {
              const ca = memberMap[c.authorId];
              return `
                <div class="note-cmt">
                  ${renderAvatarHtml(ca, 'avatar-xs')}
                  <div class="note-cmt-bubble">
                    <div class="note-cmt-head">
                      <span>${escapeHtml(ca?.name || '成員')}</span>
                      <span class="note-cmt-time">${formatShortDateTime(c.createdAt)}</span>
                    </div>
                    <div>${escapeHtml(c.text)}</div>
                  </div>
                </div>
              `;
            }).join('')}
            <form class="note-cmt-form" data-cmt-note="${escapeHtml(note.id)}">
              <input class="form-input" placeholder="寫下留言..." style="padding:5px 9px;font-size:12.5px" />
              <button class="btn-primary-sm" type="submit">送出</button>
            </form>
          </div>
        </article>
      `;
    }).join('');

    this.bodyEl.querySelectorAll('[data-edit-note]').forEach((b) => {
      b.addEventListener('click', () => {
        const note = notes.find((n) => n.id === b.dataset.editNote);
        if (note) this.openNoteModal(note);
      });
    });

    this.bodyEl.querySelectorAll('[data-del-note]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!confirm('確定要刪除這則記事本嗎？')) return;
        await apiJson(`/api/notes/${b.dataset.delNote}`, { method: 'DELETE' });
        showToast('已刪除記事本');
      });
    });

    this.bodyEl.querySelectorAll('[data-like-note]').forEach((b) => {
      b.addEventListener('click', async () => {
        await apiJson(`/api/notes/${b.dataset.likeNote}/like`, {
          method: 'POST',
          body: JSON.stringify({ memberId: currentMemberId })
        });
      });
    });

    this.bodyEl.querySelectorAll('[data-cmt-note]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = form.querySelector('input');
        const text = input.value.trim();
        if (!text) return;
        input.value = '';
        await apiJson(`/api/notes/${form.dataset.cmtNote}/comments`, {
          method: 'POST',
          body: JSON.stringify({ authorId: currentMemberId, text })
        });
      });
    });

    this.bodyEl.querySelectorAll('[data-note-img]').forEach((img) => {
      img.addEventListener('click', () => {
        const note = notes.find((n) => n.id === img.dataset.noteImg);
        if (!note) return;
        this.onOpenLightbox(
          note.images.map((im) => ({ url: im.url, name: im.name, caption: note.title || '記事本照片' })),
          Number(img.dataset.idx)
        );
      });
    });
  }

  // ==================== 3. GROUP ALBUMS ====================
  openAlbumCreatorModal() {
    this.albumNewFiles = [];
    document.getElementById('album-title-input').value = '';
    document.getElementById('album-share-check').checked = true;
    this.renderAlbumCreatorThumbs();
    document.getElementById('album-creator-modal').classList.remove('hidden');
  }

  renderAlbumCreatorThumbs() {
    const strip = document.getElementById('album-photos-preview');
    strip.innerHTML = this.albumNewFiles.map((file, idx) => {
      const url = URL.createObjectURL(file);
      return `
        <div class="thumb-item">
          <img src="${url}" alt=""/>
          <button type="button" data-rm-alb-f="${idx}">×</button>
        </div>
      `;
    }).join('');
    strip.querySelectorAll('[data-rm-alb-f]').forEach((b) => {
      b.addEventListener('click', () => {
        this.albumNewFiles.splice(Number(b.dataset.rmAlbF), 1);
        this.renderAlbumCreatorThumbs();
      });
    });
  }

  async submitAlbumModal() {
    const title = document.getElementById('album-title-input').value.trim();
    const shareToChat = document.getElementById('album-share-check').checked;
    const { currentMemberId } = this.getState();
    if (!title) {
      showToast('請輸入相簿名稱');
      return;
    }

    const uploadedPhotos = [];
    for (const file of this.albumNewFiles) {
      try {
        const up = await uploadFile(file, 'alb');
        uploadedPhotos.push({ url: up.url, name: up.name, uploaderId: currentMemberId });
      } catch (err) {
        showToast(`照片上傳失敗：${err.message}`);
      }
    }

    try {
      await apiJson('/api/albums', {
        method: 'POST',
        body: JSON.stringify({ title, creatorId: currentMemberId, photos: uploadedPhotos, shareToChat })
      });
      document.getElementById('album-creator-modal').classList.add('hidden');
      showToast(`已建立相簿「${title}」`);
    } catch (err) {
      showToast(err.message);
    }
  }

  openSaveToAlbumModal(photoObj) {
    this.savePhotoTarget = photoObj;
    const { albums, currentMemberId } = this.getState();
    document.getElementById('save-album-img-preview').src = photoObj.url;
    const list = document.getElementById('save-album-list');

    if (albums.length === 0) {
      list.innerHTML = '<div style="font-size:12px;color:#8B95A5;padding:6px 0">尚無現有相簿，請於下方建立</div>';
    } else {
      list.innerHTML = albums.map((a) => `
        <button class="save-album-row" data-pick-alb="${escapeHtml(a.id)}">
          <span>${escapeHtml(a.title)}</span>
          <span style="font-size:11.5px;color:#64748B">${a.photos.length} 張</span>
        </button>
      `).join('');

      list.querySelectorAll('[data-pick-alb]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const albId = btn.dataset.pickAlb;
          try {
            await apiJson(`/api/albums/${albId}/photos`, {
              method: 'POST',
              body: JSON.stringify({
                uploaderId: currentMemberId,
                photos: [{ url: photoObj.url, name: photoObj.name || 'chat-photo.jpg' }]
              })
            });
            document.getElementById('save-to-album-modal').classList.add('hidden');
            showToast('已存入群組相簿');
          } catch (err) {
            showToast(err.message);
          }
        });
      });
    }
    document.getElementById('save-to-album-modal').classList.remove('hidden');
  }

  renderAlbums() {
    const { albums, currentMemberId } = this.getState();

    if (this.activeAlbumId) {
      const album = albums.find((a) => a.id === this.activeAlbumId);
      if (!album) {
        this.activeAlbumId = null;
        return this.renderAlbums();
      }
      this.backBtn.classList.remove('hidden');
      this.titleEl.textContent = album.title;
      this.actionsEl.innerHTML = `
        <label class="btn-primary-sm file-label">
          新增照片
          <input type="file" id="album-add-photos-input" accept="image/*" multiple hidden />
        </label>
      `;

      this.actionsEl.querySelector('#album-add-photos-input').addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        const photos = [];
        for (const f of files) {
          const up = await uploadFile(f, 'alb');
          photos.push({ url: up.url, name: up.name });
        }
        if (photos.length > 0) {
          await apiJson(`/api/albums/${album.id}/photos`, {
            method: 'POST',
            body: JSON.stringify({ uploaderId: currentMemberId, photos })
          });
          showToast(`已新增 ${photos.length} 張照片`);
        }
        e.target.value = '';
      });

      this.bodyEl.innerHTML = `
        <div class="album-detail-bar">
          <span style="font-size:12px;color:#64748B">共 ${album.photos.length} 張 · ${formatShortDateTime(album.updatedAt)}</span>
          <div style="display:flex;gap:6px">
            <button id="btn-rename-album" class="btn-secondary-sm">重新命名</button>
            <button id="btn-delete-album" class="btn-danger-sm">刪除相簿</button>
          </div>
        </div>
        ${album.photos.length === 0
          ? '<div class="empty-state">這本相簿還沒有照片</div>'
          : `<div class="photo-gallery-grid">
              ${album.photos.map((p, idx) => `
                <div class="gallery-tile" data-alb-photo="${idx}">
                  <img src="${escapeHtml(p.url)}" alt="${escapeHtml(p.name)}"/>
                  <button class="gallery-tile-del" data-del-photo="${escapeHtml(p.id)}" title="移除照片">${iconSvg('close', 12)}</button>
                </div>
              `).join('')}
            </div>`
        }
      `;

      this.bodyEl.querySelector('#btn-rename-album').addEventListener('click', async () => {
        const next = prompt('輸入新的相簿名稱：', album.title);
        if (!next || !next.trim()) return;
        await apiJson(`/api/albums/${album.id}`, {
          method: 'PUT',
          body: JSON.stringify({ title: next.trim() })
        });
        showToast('相簿名稱已更新');
      });

      this.bodyEl.querySelector('#btn-delete-album').addEventListener('click', async () => {
        if (!confirm(`確定要刪除相簿「${album.title}」嗎？`)) return;
        await apiJson(`/api/albums/${album.id}`, { method: 'DELETE' });
        this.activeAlbumId = null;
        showToast('已刪除相簿');
      });

      this.bodyEl.querySelectorAll('[data-alb-photo]').forEach((tile) => {
        tile.addEventListener('click', (e) => {
          if (e.target.closest('[data-del-photo]')) return;
          this.onOpenLightbox(
            album.photos.map((p) => ({ url: p.url, name: p.name, caption: `${album.title} · ${p.name}` })),
            Number(tile.dataset.albPhoto)
          );
        });
      });

      this.bodyEl.querySelectorAll('[data-del-photo]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (!confirm('要從相簿移除這張照片嗎？')) return;
          await apiJson(`/api/albums/${album.id}/photos/${btn.dataset.delPhoto}`, { method: 'DELETE' });
          showToast('已移除照片');
        });
      });
      return;
    }

    this.titleEl.textContent = `群組相簿 (${albums.length})`;
    this.actionsEl.innerHTML = `<button id="btn-open-new-album" class="btn-primary-sm">建立相簿</button>`;
    this.actionsEl.querySelector('#btn-open-new-album').addEventListener('click', () => this.openAlbumCreatorModal());

    if (albums.length === 0) {
      this.bodyEl.innerHTML = `<div class="empty-state">尚未建立群組相簿<br/>點右上角「建立相簿」開始收藏照片</div>`;
      return;
    }

    this.bodyEl.innerHTML = `
      <div class="album-grid">
        ${albums.map((a) => `
          <div class="album-card" data-open-album="${escapeHtml(a.id)}">
            <div class="album-cover">
              ${a.photos[0] ? `<img src="${escapeHtml(a.photos[0].url)}" alt=""/>` : iconSvg('album', 28)}
            </div>
            <div class="album-card-info">
              <div class="album-card-title">${escapeHtml(a.title)}</div>
              <div class="album-card-meta">${a.photos.length} 張照片 · ${formatShortDateTime(a.updatedAt)}</div>
            </div>
          </div>
        `).join('')}
      </div>
    `;

    this.bodyEl.querySelectorAll('[data-open-album]').forEach((card) => {
      card.addEventListener('click', () => {
        this.activeAlbumId = card.dataset.openAlbum;
        this.render();
      });
    });
  }

  // ==================== 4. MEDIA VAULT ====================
  renderMedia() {
    const { messages, members } = this.getState();
    const memberMap = Object.fromEntries(members.map((m) => [m.id, m]));
    const photos = messages.filter((m) => !m.unsent && m.type === 'image' && m.mediaUrl).reverse();
    const videos = messages.filter((m) => !m.unsent && m.type === 'video' && m.mediaUrl).reverse();
    const audios = messages.filter((m) => !m.unsent && m.type === 'audio' && m.mediaUrl).reverse();

    this.titleEl.textContent = '媒體與語音庫';
    this.bodyEl.innerHTML = `
      <div class="media-tabs">
        <button class="chip ${this.mediaSubTab === 'photos' ? 'active' : ''}" data-mtab="photos">照片 (${photos.length})</button>
        <button class="chip ${this.mediaSubTab === 'videos' ? 'active' : ''}" data-mtab="videos">影片 (${videos.length})</button>
        <button class="chip ${this.mediaSubTab === 'audio' ? 'active' : ''}" data-mtab="audio">語音 (${audios.length})</button>
      </div>
      <div id="media-tab-content"></div>
    `;

    this.bodyEl.querySelectorAll('[data-mtab]').forEach((b) => {
      b.addEventListener('click', () => {
        this.mediaSubTab = b.dataset.mtab;
        this.renderMedia();
      });
    });

    const content = this.bodyEl.querySelector('#media-tab-content');
    if (this.mediaSubTab === 'photos') {
      if (photos.length === 0) {
        content.innerHTML = '<div class="empty-state">聊天室中尚未傳送照片</div>';
        return;
      }
      content.innerHTML = `
        <div class="photo-gallery-grid">
          ${photos.map((m, idx) => `
            <div class="gallery-tile" data-vault-photo="${idx}">
              <img src="${escapeHtml(m.mediaUrl)}" alt=""/>
            </div>
          `).join('')}
        </div>
      `;
      content.querySelectorAll('[data-vault-photo]').forEach((tile) => {
        tile.addEventListener('click', () => {
          this.onOpenLightbox(
            photos.map((m) => ({
              url: m.mediaUrl,
              name: m.mediaName || 'photo.jpg',
              caption: `${memberMap[m.senderId]?.name || ''} · ${formatShortDateTime(m.createdAt)}`
            })),
            Number(tile.dataset.vaultPhoto)
          );
        });
      });
    } else if (this.mediaSubTab === 'videos') {
      if (videos.length === 0) {
        content.innerHTML = '<div class="empty-state">聊天室中尚未傳送影片</div>';
        return;
      }
      content.innerHTML = videos.map((m) => `
        <div class="media-video-item">
          <video controls preload="metadata" src="${escapeHtml(m.mediaUrl)}"></video>
          <div class="media-video-meta">
            <span>${escapeHtml(memberMap[m.senderId]?.name || '')} · ${escapeHtml(m.mediaName || '影片')} (${formatFileSize(m.mediaSize)})</span>
            <button class="btn-secondary-sm" data-jump-m="${escapeHtml(m.id)}">定位</button>
          </div>
        </div>
      `).join('');
      content.querySelectorAll('[data-jump-m]').forEach((b) => {
        b.addEventListener('click', () => this.onJumpToMessage(b.dataset.jumpM));
      });
    } else {
      if (audios.length === 0) {
        content.innerHTML = '<div class="empty-state">聊天室中尚未傳送語音</div>';
        return;
      }
      content.innerHTML = audios.map((m) => `
        <div class="media-voice-item">
          <div style="display:flex;justify-content:space-between;font-size:12px">
            <strong>${escapeHtml(memberMap[m.senderId]?.name || '')}</strong>
            <span style="color:#8B95A5">${formatShortDateTime(m.createdAt)}</span>
          </div>
          ${createVoiceBubbleHtml(m)}
        </div>
      `).join('');
    }
  }

  // ==================== 5. APPEARANCE, WORKSPACE & MEMBER SETTINGS ====================
  renderSettings() {
    const { group, members, serverInfo, theme, security, storage, aiConfig } = this.getState();
    this.titleEl.textContent = '外觀與工作區設定';

    const presets = [
      { id: 'light-pure', mode: 'light', label: '純淨淺色', color: '#FFFFFF' },
      { id: 'light-warm', mode: 'light', label: '暖紙淺色', color: '#FAF9F5' },
      { id: 'dark-charcoal', mode: 'dark', label: '經典深灰', color: '#212121' },
      { id: 'dark-midnight', mode: 'dark', label: '午夜深藍', color: '#0F172A' }
    ];

    this.bodyEl.innerHTML = `
      <div class="settings-card">
        <h3>背景外觀（深色 / 淺色）</h3>
        <div class="theme-preset-grid">
          ${presets.map((p) => `
            <button class="theme-preset-btn ${theme.preset === p.id ? 'active' : ''}" data-theme-preset="${p.id}" data-theme-mode="${p.mode}">
              <span class="preset-dot" style="background:${p.color}"></span>
              <span>${p.label}</span>
            </button>
          `).join('')}
        </div>
        <div class="custom-bg-row">
          <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;flex:1">
            <span>自訂背景色</span>
            <input type="color" id="set-custom-bg" value="${escapeHtml(theme.customBg || (theme.mode === 'dark' ? '#212121' : '#ffffff'))}" />
          </label>
          <button id="btn-reset-custom-bg" class="btn-secondary-xs">恢復預設</button>
        </div>
      </div>

      <div class="settings-card">
        <h3>工作區名稱</h3>
        <div class="form-group" style="margin-bottom:0">
          <div style="display:flex;gap:6px">
            <input id="set-group-name" class="form-input" value="${escapeHtml(group.name)}" maxlength="40" />
            <button id="btn-save-group-name" class="btn-primary-sm">儲存</button>
          </div>
        </div>
      </div>

      <div class="settings-card">
        <h3>三位協作者資料</h3>
        ${members.map((m) => `
          <div class="member-edit-card">
            <div class="member-edit-top">
              ${renderAvatarHtml(m, 'avatar-sm')}
              <label class="btn-secondary-sm file-label" style="font-size:11.5px">
                上傳頭像
                <input type="file" accept="image/*" data-m-avatar="${m.id}" hidden />
              </label>
              <input type="color" data-m-color="${m.id}" value="${escapeHtml(m.color)}" title="代表色" />
            </div>
            <div class="form-row-2" style="margin-bottom:6px">
              <input class="form-input" data-m-name="${m.id}" value="${escapeHtml(m.name)}" placeholder="名稱" maxlength="20" />
              <button class="btn-primary-sm" data-m-save="${m.id}">更新</button>
            </div>
            <input class="form-input" data-m-bio="${m.id}" value="${escapeHtml(m.bio || '')}" placeholder="備註說明..." maxlength="60" />
          </div>
        `).join('')}
      </div>

      <div class="settings-card">
        <h3>AI 助手設定（Gemini API）</h3>
        <p style="font-size:12px;color:var(--text-muted);margin-bottom:8px;line-height:1.5">
          ${aiConfig?.hasApiKey
            ? `已連結 <strong>Gemini API</strong>（模型：${escapeHtml(aiConfig.model || 'gemini-2.5-flash')}），AI 討論區可直接即時智慧對話與看圖分析。`
            : '目前為示範模式。可到 <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" style="color:var(--brand)">Google AI Studio</a> 免費取得 Gemini API Key 貼於下方，即可啟用完整 AI 討論區！'}
        </p>
        <div class="form-group" style="margin-bottom:8px">
          <label>AI 模型</label>
          <select id="set-ai-model" class="form-input">
            ${['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-pro'].map((m) => `
              <option value="${m}" ${aiConfig?.model === m ? 'selected' : ''}>${m}${m === 'gemini-2.5-flash' ? '（推薦・快速）' : ''}</option>
            `).join('')}
          </select>
        </div>
        ${aiConfig?.lockedByEnv ? '' : `
          <div style="display:flex;gap:6px;margin-bottom:6px">
            <input type="password" id="set-ai-key" class="form-input" placeholder="${aiConfig?.hasApiKey ? '已設定（輸入新 Key 可覆蓋）' : '貼上 Gemini API Key (AIza...)'}" />
            <button id="btn-save-ai-config" class="btn-primary-sm">儲存</button>
          </div>
          ${aiConfig?.hasApiKey ? '<button id="btn-clear-ai-key" class="btn-danger-sm">移除 API Key</button>' : ''}
        `}
      </div>

      <div class="settings-card">
        <h3>雲端資料儲存狀態</h3>
        <p style="font-size:12px;color:var(--text-muted);margin-bottom:8px;line-height:1.5">
          ${storage?.enabled
            ? `已連結 <strong>Google 雲端硬碟</strong>${storage.lastSyncAt ? `（最後同步：${formatShortDateTime(storage.lastSyncAt)}）` : ''}${storage.lastError ? `<br/><span style="color:var(--danger)">上次同步異常：${escapeHtml(storage.lastError)}</span>` : ''}`
            : '目前使用本機／伺服器磁碟儲存（可透過 GDRIVE_BRIDGE_URL 連結 Google 雲端硬碟永久備份）。'}
        </p>
        ${storage?.enabled ? `
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button id="btn-sync-gdrive-now" class="btn-secondary-sm">立即同步至 Google 雲端</button>
            ${storage.folderUrl ? `<a class="btn-secondary-sm" style="text-decoration:none" href="${escapeHtml(storage.folderUrl)}" target="_blank" rel="noopener noreferrer">開啟雲端資料夾</a>` : ''}
          </div>
        ` : ''}
      </div>

      <div class="settings-card">
        <h3>工作區存取密碼保護</h3>
        <p style="font-size:12px;color:var(--text-muted);margin-bottom:8px;line-height:1.5">
          ${security?.lockedByEnv
            ? '目前已透過雲端環境變數 ACCESS_CODE 強制啟用通關密碼保護。'
            : security?.authRequired
              ? '已啟用通關密碼保護，陌生人無法瀏覽對話或圖片檔案。'
              : '部署到公開雲端前，建議設定一組通關密碼供三人登入使用。'}
        </p>
        ${security?.lockedByEnv ? '' : `
          <div style="display:flex;gap:6px;margin-bottom:8px">
            <input type="password" id="set-passcode-input" class="form-input" placeholder="輸入新通關密碼（至少 4 碼）" />
            <button id="btn-save-passcode" class="btn-primary-sm">設定密碼</button>
          </div>
          ${security?.authRequired ? `
            <div style="display:flex;gap:6px">
              <button id="btn-clear-passcode" class="btn-danger-sm">關閉密碼鎖</button>
              <button id="btn-lock-now" class="btn-secondary-sm">立即登出鎖定</button>
            </div>
          ` : ''}
        `}
      </div>

      <div class="settings-card">
        <h3>邀請連線網址</h3>
        <p style="font-size:12px;color:var(--text-muted);margin-bottom:8px;line-height:1.5">
          將下列網址傳給另外兩位協作者（若已設定密碼，記得一併告知通關密碼）：
        </p>
        ${(serverInfo?.urls || [window.location.origin]).map((u) => `
          <div class="url-copy-row">
            <div class="url-code">${escapeHtml(u)}</div>
            <button class="btn-secondary-sm" data-copy-url="${escapeHtml(u)}">複製</button>
          </div>
        `).join('')}
      </div>
    `;

    this.bodyEl.querySelectorAll('[data-theme-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.onApplyTheme?.({
          mode: btn.dataset.themeMode,
          preset: btn.dataset.themePreset,
          customBg: ''
        });
        showToast(`已切換為「${btn.textContent.trim()}」`);
      });
    });

    this.bodyEl.querySelector('#set-custom-bg').addEventListener('input', (e) => {
      this.onApplyTheme?.({ customBg: e.target.value });
    });

    this.bodyEl.querySelector('#btn-reset-custom-bg').addEventListener('click', () => {
      this.onApplyTheme?.({ mode: 'dark', preset: 'dark-charcoal', customBg: '' });
      showToast('已恢復預設深色背景');
    });

    this.bodyEl.querySelector('#btn-save-group-name').addEventListener('click', async () => {
      const name = this.bodyEl.querySelector('#set-group-name').value.trim();
      if (!name) return;
      await apiJson('/api/group', { method: 'POST', body: JSON.stringify({ name }) });
      showToast('工作區名稱已更新');
    });

    this.bodyEl.querySelector('#btn-save-ai-config')?.addEventListener('click', async () => {
      const model = this.bodyEl.querySelector('#set-ai-model')?.value || 'gemini-2.5-flash';
      const keyInp = this.bodyEl.querySelector('#set-ai-key');
      const payload = { model };
      if (keyInp && keyInp.value.trim()) payload.apiKey = keyInp.value.trim();
      try {
        const res = await apiJson('/api/ai/config', { method: 'POST', body: JSON.stringify(payload) });
        this.getState().aiConfig = res.aiConfig;
        if (keyInp) keyInp.value = '';
        showToast('AI 助手設定已儲存');
        this.renderSettings();
      } catch (err) {
        showToast(err.message);
      }
    });

    this.bodyEl.querySelector('#set-ai-model')?.addEventListener('change', async (e) => {
      try {
        const res = await apiJson('/api/ai/config', { method: 'POST', body: JSON.stringify({ model: e.target.value }) });
        this.getState().aiConfig = res.aiConfig;
        showToast(`已切換模型為 ${e.target.value}`);
      } catch (err) {
        showToast(err.message);
      }
    });

    this.bodyEl.querySelector('#btn-clear-ai-key')?.addEventListener('click', async () => {
      if (!confirm('確定要移除 Gemini API Key 嗎？')) return;
      const res = await apiJson('/api/ai/config', { method: 'POST', body: JSON.stringify({ apiKey: '' }) });
      this.getState().aiConfig = res.aiConfig;
      showToast('已移除 API Key');
      this.renderSettings();
    });

    this.bodyEl.querySelector('#btn-sync-gdrive-now')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '同步中...';
      try {
        const res = await apiJson('/api/storage/sync', { method: 'POST' });
        this.getState().storage = res.storage;
        showToast('已同步備份至 Google 雲端硬碟');
        this.renderSettings();
      } catch (err) {
        showToast(`同步失敗：${err.message}`);
        btn.disabled = false;
        btn.textContent = '立即同步至 Google 雲端';
      }
    });

    this.bodyEl.querySelector('#btn-save-passcode')?.addEventListener('click', async () => {
      const inp = this.bodyEl.querySelector('#set-passcode-input');
      const code = inp.value.trim();
      if (code.length < 4) {
        showToast('密碼至少需要 4 個字元');
        return;
      }
      try {
        await apiJson('/api/auth/passcode', { method: 'POST', body: JSON.stringify({ passcode: code }) });
        this.getState().security.authRequired = true;
        inp.value = '';
        showToast('已啟用通關密碼保護');
        this.renderSettings();
      } catch (err) {
        showToast(err.message);
      }
    });

    this.bodyEl.querySelector('#btn-clear-passcode')?.addEventListener('click', async () => {
      if (!confirm('確定要關閉通關密碼保護嗎？')) return;
      await apiJson('/api/auth/passcode', { method: 'POST', body: JSON.stringify({ passcode: '' }) });
      this.getState().security.authRequired = false;
      showToast('已關閉通關密碼保護');
      this.renderSettings();
    });

    this.bodyEl.querySelector('#btn-lock-now')?.addEventListener('click', async () => {
      await apiJson('/api/auth/logout', { method: 'POST' });
      window.location.reload();
    });

    this.bodyEl.querySelectorAll('[data-m-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.mSave;
        const name = this.bodyEl.querySelector(`[data-m-name="${id}"]`).value.trim();
        const bio = this.bodyEl.querySelector(`[data-m-bio="${id}"]`).value.trim();
        const color = this.bodyEl.querySelector(`[data-m-color="${id}"]`).value;
        await apiJson(`/api/members/${id}`, {
          method: 'PUT',
          body: JSON.stringify({ name, bio, color })
        });
        showToast(`已更新「${name}」資料`);
      });
    });

    this.bodyEl.querySelectorAll('[data-m-avatar]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const id = inp.dataset.mAvatar;
        const reader = new FileReader();
        reader.onload = async () => {
          await apiJson(`/api/members/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ avatarDataUrl: reader.result })
          });
          showToast('已更新成員頭像');
        };
        reader.readAsDataURL(file);
        e.target.value = '';
      });
    });

    this.bodyEl.querySelectorAll('[data-copy-url]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.copyUrl);
          showToast('已複製網址');
        } catch (_) {
          showToast('請手動選取網址複製');
        }
      });
    });
  }
}
