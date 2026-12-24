// Main Application Controller for Trio AI Workspace

import {
  apiJson,
  uploadFile,
  escapeHtml,
  linkifyText,
  formatTime,
  formatDateDivider,
  formatDuration,
  formatFileSize,
  renderAvatarHtml,
  showToast
} from './api.js';
import { iconSvg } from './icons.js';
import { renderMarkdown } from './markdown.js';
import { BUILTIN_STICKERS, BUILTIN_PACK_ICON, COMMON_EMOJIS, resolveStickerUrl } from './stickers.js';
import { VoiceRecorderController, createVoiceBubbleHtml, bindVoicePlayerEvents } from './voice.js';
import { StickerStudio } from './sticker-studio.js';
import { DrawerController } from './drawers.js';

const QUICK_REACTIONS = ['❤️', '😂', '👍', '😮', '😢'];
const THEME_STORAGE_KEY = 'trio_ai_theme_v1';

const state = {
  group: { id: 'g-trio', name: '三人小天地', announcement: null },
  members: [],
  messages: [],
  notes: [],
  albums: [],
  stickerPacks: [],
  aiThreads: [],
  aiConfig: { hasApiKey: false, lockedByEnv: false, model: 'gemini-2.5-flash' },
  activeChannel: 'group', // 'group' | 'ai'
  activeAiThreadId: null,
  aiThinking: false,
  groupUnreadCount: 0,
  onlineMembers: [],
  security: { authRequired: false, lockedByEnv: false },
  storage: { provider: 'local', enabled: false, connected: false, lastSyncAt: null },
  serverInfo: null,
  currentMemberId: sessionStorage.getItem('trio_member_id') || null,
  replyTo: null,
  editingMessageId: null,
  pendingFiles: [],
  activeStickerTab: 'builtin',
  announcementHidden: false,
  typingMap: {},
  lightboxItems: [],
  lightboxIndex: 0,
  theme: loadThemePref()
};

let sse = null;
let typingSentAt = 0;
let typingStopTimer = null;
let drawer = null;
let stickerStudio = null;
let voiceRecorder = null;

// --- Theme System (Light / Dark / Presets / Custom Background Color) ---
function loadThemePref() {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        mode: parsed.mode === 'light' ? 'light' : 'dark',
        preset: parsed.preset || (parsed.mode === 'light' ? 'light-pure' : 'dark-charcoal'),
        customBg: parsed.customBg || ''
      };
    }
  } catch (_) {}
  return { mode: 'dark', preset: 'dark-charcoal', customBg: '' };
}

function hexLuminance(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return 0;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function applyTheme(nextPatch = {}) {
  state.theme = { ...state.theme, ...nextPatch };

  if (state.theme.customBg) {
    const lum = hexLuminance(state.theme.customBg);
    state.theme.mode = lum >= 145 ? 'light' : 'dark';
    state.theme.preset = 'custom';
  }

  localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(state.theme));

  const root = document.documentElement;
  root.dataset.theme = state.theme.mode;
  root.dataset.themePreset = state.theme.preset || '';

  if (state.theme.customBg) {
    root.style.setProperty('--bg-canvas', state.theme.customBg);
  } else {
    root.style.removeProperty('--bg-canvas');
  }

  // Update header toggle button icon
  const toggleBtn = document.getElementById('btn-theme-toggle');
  if (toggleBtn) {
    toggleBtn.innerHTML = iconSvg(state.theme.mode === 'dark' ? 'sun' : 'moon', 16);
    toggleBtn.title = state.theme.mode === 'dark' ? '切換為淺色背景' : '切換為深色背景';
  }

  // Update sidebar light/dark segmented buttons
  document.querySelectorAll('[data-set-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.setMode === state.theme.mode);
  });

  drawer?.refreshIfOpen(['settings']);
}

function isMobileTouchInput() {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    window.innerWidth <= 780 ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  );
}

function setMobileSidebarOpen(open) {
  const sidebar = document.getElementById('sidebar-panel');
  const backdrop = document.getElementById('sidebar-backdrop');
  sidebar.classList.toggle('open', open);
  backdrop?.classList.toggle('hidden', !open);
}

function hydrateStaticIcons() {
  document.querySelectorAll('[data-icon]').forEach((el) => {
    const name = el.dataset.icon;
    const size = Number(el.dataset.iconSize) || 18;
    el.innerHTML = iconSvg(name, size);
  });
}

function getMember(id) {
  return state.members.find((m) => m.id === id) || null;
}

function isNearBottom(el, threshold = 130) {
  return el.scrollHeight - el.scrollTop - el.clientHeight < threshold;
}

function scrollToBottom(instant = false) {
  const feed = document.getElementById('chat-feed');
  if (!feed) return;
  feed.scrollTo({ top: feed.scrollHeight, behavior: instant ? 'auto' : 'smooth' });
  document.getElementById('btn-scroll-bottom').classList.add('hidden');
}

function jumpToMessage(msgId) {
  if (state.activeChannel !== 'group') {
    switchChannel('group');
  }
  const row = document.querySelector(`[data-msg-id="${msgId}"]`);
  if (!row) {
    showToast('找不到該則訊息');
    return;
  }
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.classList.remove('highlight-flash');
  void row.offsetWidth;
  row.classList.add('highlight-flash');
}

// --- Bootstrap ---
async function init() {
  hydrateStaticIcons();
  applyTheme();

  drawer = new DrawerController({
    getState: () => state,
    onJumpToMessage: (id) => jumpToMessage(id),
    onOpenLightbox: (items, idx) => openLightbox(items, idx),
    onOpenSaveToAlbum: (photoObj) => drawer.openSaveToAlbumModal(photoObj),
    onApplyTheme: (patch) => applyTheme(patch)
  });

  stickerStudio = new StickerStudio({
    getState: () => state,
    onStickerSavedAndSend: async (sticker) => {
      await sendStickerMessage({
        id: sticker.id,
        url: sticker.url,
        name: sticker.name,
        isCustom: true
      });
    },
    onPackSelected: (packId) => {
      state.activeStickerTab = packId;
      renderStickerTray();
    }
  });

  voiceRecorder = new VoiceRecorderController({
    onSendBlob: async (blob, durationSec, waveform) => {
      await sendVoiceBlob(blob, durationSec, waveform);
    },
    onClose: () => {
      document.getElementById('btn-voice-toggle').classList.remove('active');
    }
  });

  bindGlobalEvents();
  bindVoicePlayerEvents(document.getElementById('chat-feed'));
  bindAuthGateEvents();

  await bootstrapWorkspace();
}

function bindAuthGateEvents() {
  const form = document.getElementById('auth-login-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = document.getElementById('auth-passcode-input');
    const errEl = document.getElementById('auth-error-msg');
    const btn = document.getElementById('btn-auth-submit');
    errEl.classList.add('hidden');
    btn.disabled = true;
    try {
      await apiJson('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ passcode: inp.value })
      });
      inp.value = '';
      document.getElementById('auth-gate-modal').classList.add('hidden');
      await bootstrapWorkspace();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
      inp.focus();
      inp.select();
    } finally {
      btn.disabled = false;
    }
  });
}

async function bootstrapWorkspace() {
  try {
    const auth = await apiJson('/api/auth/status');
    state.security = { authRequired: auth.authRequired, lockedByEnv: auth.lockedByEnv };
    if (auth.authRequired && !auth.authenticated) {
      document.getElementById('auth-gate-modal').classList.remove('hidden');
      setTimeout(() => document.getElementById('auth-passcode-input')?.focus(), 50);
      return;
    }

    const data = await apiJson('/api/state');
    state.group = data.group;
    state.members = data.members;
    state.messages = data.messages;
    state.notes = data.notes;
    state.albums = data.albums;
    state.stickerPacks = data.stickerPacks || [];
    state.aiThreads = data.aiThreads || [];
    state.aiConfig = data.aiConfig || state.aiConfig;
    if (!state.activeAiThreadId && state.aiThreads.length > 0) {
      state.activeAiThreadId = state.aiThreads[0].id;
    }
    state.onlineMembers = data.onlineMembers || [];
    state.security = data.security || state.security;
    state.storage = data.storage || state.storage;
    state.serverInfo = data.serverInfo;

    if (state.stickerPacks.length > 0) {
      state.activeStickerTab = state.stickerPacks[0].id;
    }

    if (!state.currentMemberId || !getMember(state.currentMemberId)) {
      renderAll();
      openIdentityModal();
    } else {
      renderAll();
      scrollToBottom(true);
      connectSSE();
      markAllRead();
    }
  } catch (err) {
    showToast(`無法連線至伺服器：${err.message}`);
  }
}

// --- Identity Selection ---
function openIdentityModal() {
  document.getElementById('welcome-group-name').textContent = state.group.name;
  const container = document.getElementById('identity-cards');
  container.innerHTML = state.members.map((m) => `
    <button class="identity-choice" data-choose-member="${m.id}">
      ${renderAvatarHtml(m, 'avatar-lg')}
      <div class="identity-choice-name">${escapeHtml(m.name)}</div>
      <div class="identity-choice-bio">${escapeHtml(m.bio || '')}</div>
    </button>
  `).join('');

  container.querySelectorAll('[data-choose-member]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectIdentity(btn.dataset.chooseMember);
      document.getElementById('identity-modal').classList.add('hidden');
    });
  });

  document.getElementById('identity-modal').classList.remove('hidden');
}

function selectIdentity(memberId, silent = false) {
  if (!getMember(memberId)) return;
  const changed = state.currentMemberId !== memberId;
  state.currentMemberId = memberId;
  state.editingMessageId = null;
  sessionStorage.setItem('trio_member_id', memberId);

  renderAll();
  scrollToBottom(true);
  connectSSE();
  markAllRead();
  if (changed && !silent) {
    showToast(`已切換工作區身分為「${getMember(memberId).name}」`);
  }
}

// --- Real-time SSE ---
function connectSSE() {
  if (sse) {
    sse.close();
    sse = null;
  }
  const memberId = state.currentMemberId || '';
  sse = new EventSource(`/api/events?memberId=${encodeURIComponent(memberId)}`);

  const statusEl = document.getElementById('connection-status');
  const setConn = (ok, text) => {
    statusEl.innerHTML = `<span class="conn-dot ${ok ? 'connected' : ''}"></span><span class="conn-text">${text}</span>`;
  };

  sse.addEventListener('connected', () => setConn(true, '即時同步中'));
  sse.onerror = () => setConn(false, '重新連線中...');

  sse.addEventListener('presence', (e) => {
    state.onlineMembers = JSON.parse(e.data).onlineMembers || [];
    renderSidebarMembers();
    renderHeader();
  });

  sse.addEventListener('typing', (e) => {
    const { memberId: who, isTyping } = JSON.parse(e.data);
    if (!who || who === state.currentMemberId) return;
    if (state.typingMap[who]) clearTimeout(state.typingMap[who]);
    if (isTyping) {
      state.typingMap[who] = setTimeout(() => {
        delete state.typingMap[who];
        renderTypingBar();
      }, 3500);
    } else {
      delete state.typingMap[who];
    }
    renderTypingBar();
  });

  sse.addEventListener('message_created', (e) => {
    const { message } = JSON.parse(e.data);
    if (state.messages.some((m) => m.id === message.id)) return;
    const feed = document.getElementById('chat-feed');
    const shouldStick = state.activeChannel === 'group' && (isNearBottom(feed) || message.senderId === state.currentMemberId);
    state.messages.push(message);
    renderSidebarSummary();
    drawer.refreshIfOpen(['search', 'media']);

    if (state.activeChannel === 'ai') {
      if (message.senderId !== state.currentMemberId && message.senderId !== 'system') {
        state.groupUnreadCount += 1;
        renderGroupUnreadBadge();
      }
      return;
    }

    renderChatFeed();

    if (shouldStick) {
      scrollToBottom(false);
    } else {
      const btn = document.getElementById('btn-scroll-bottom');
      btn.textContent = '↓ 有新回應';
      btn.classList.remove('hidden');
    }

    if (document.visibilityState === 'visible' && state.currentMemberId) {
      markAllRead();
    }
  });

  sse.addEventListener('message_updated', (e) => {
    const { message } = JSON.parse(e.data);
    const idx = state.messages.findIndex((m) => m.id === message.id);
    if (idx >= 0) state.messages[idx] = message;
    if (state.editingMessageId === message.id && message.unsent) {
      state.editingMessageId = null;
    }
    renderChatFeed();
    renderSidebarSummary();
    drawer.refreshIfOpen(['search', 'media']);
  });

  sse.addEventListener('messages_read', (e) => {
    const { memberId: readerId, messageIds } = JSON.parse(e.data);
    const idSet = new Set(messageIds || []);
    for (const msg of state.messages) {
      if (idSet.has(msg.id) && !msg.readBy.includes(readerId)) {
        msg.readBy.push(readerId);
      }
    }
    renderChatFeed();
  });

  sse.addEventListener('group_updated', (e) => {
    state.group = JSON.parse(e.data).group;
    state.announcementHidden = false;
    renderHeader();
    renderAnnouncement();
    renderSidebarSummary();
    drawer.refreshIfOpen(['settings']);
  });

  sse.addEventListener('member_updated', (e) => {
    const { member } = JSON.parse(e.data);
    const idx = state.members.findIndex((m) => m.id === member.id);
    if (idx >= 0) state.members[idx] = member;
    renderAll();
    drawer.refreshIfOpen();
  });

  sse.addEventListener('note_created', (e) => {
    const { note } = JSON.parse(e.data);
    if (!state.notes.some((n) => n.id === note.id)) state.notes.unshift(note);
    renderBadges();
    drawer.refreshIfOpen(['notes']);
  });
  sse.addEventListener('note_updated', (e) => {
    const { note } = JSON.parse(e.data);
    const idx = state.notes.findIndex((n) => n.id === note.id);
    if (idx >= 0) state.notes[idx] = note;
    drawer.refreshIfOpen(['notes']);
  });
  sse.addEventListener('note_deleted', (e) => {
    state.notes = state.notes.filter((n) => n.id !== JSON.parse(e.data).noteId);
    renderBadges();
    drawer.refreshIfOpen(['notes']);
  });

  sse.addEventListener('album_created', (e) => {
    const { album } = JSON.parse(e.data);
    if (!state.albums.some((a) => a.id === album.id)) state.albums.unshift(album);
    renderBadges();
    drawer.refreshIfOpen(['albums']);
  });
  sse.addEventListener('album_updated', (e) => {
    const { album } = JSON.parse(e.data);
    const idx = state.albums.findIndex((a) => a.id === album.id);
    if (idx >= 0) state.albums[idx] = album;
    drawer.refreshIfOpen(['albums']);
  });
  sse.addEventListener('album_deleted', (e) => {
    state.albums = state.albums.filter((a) => a.id !== JSON.parse(e.data).albumId);
    renderBadges();
    drawer.refreshIfOpen(['albums']);
  });

  sse.addEventListener('sticker_pack_created', (e) => {
    const { pack } = JSON.parse(e.data);
    if (!state.stickerPacks.some((p) => p.id === pack.id)) state.stickerPacks.unshift(pack);
    renderStickerTray();
    stickerStudio.refreshPacksUi();
  });
  sse.addEventListener('sticker_pack_updated', (e) => {
    const { pack } = JSON.parse(e.data);
    const idx = state.stickerPacks.findIndex((p) => p.id === pack.id);
    if (idx >= 0) state.stickerPacks[idx] = pack;
    else state.stickerPacks.unshift(pack);
    renderStickerTray();
    stickerStudio.refreshPacksUi();
  });
  sse.addEventListener('sticker_pack_deleted', (e) => {
    const { packId } = JSON.parse(e.data);
    state.stickerPacks = state.stickerPacks.filter((p) => p.id !== packId);
    if (state.activeStickerTab === packId) {
      state.activeStickerTab = state.stickerPacks[0]?.id || 'builtin';
    }
    renderStickerTray();
    stickerStudio.refreshPacksUi();
  });

  // Independent AI discussion threads SSE events
  sse.addEventListener('ai_config_updated', (e) => {
    state.aiConfig = JSON.parse(e.data).aiConfig;
    renderHeader();
    renderSidebarAiThreads();
    drawer.refreshIfOpen(['settings']);
  });
  sse.addEventListener('ai_thread_created', (e) => {
    const { thread } = JSON.parse(e.data);
    if (!state.aiThreads.some((t) => t.id === thread.id)) state.aiThreads.unshift(thread);
    renderSidebarAiThreads();
  });
  sse.addEventListener('ai_thread_updated', (e) => {
    const { thread } = JSON.parse(e.data);
    const idx = state.aiThreads.findIndex((t) => t.id === thread.id);
    if (idx >= 0) state.aiThreads[idx] = thread;
    else state.aiThreads.unshift(thread);
    renderSidebarAiThreads();
    if (state.activeChannel === 'ai' && state.activeAiThreadId === thread.id) {
      renderHeader();
      renderChatFeed();
      scrollToBottom(false);
    }
  });
  sse.addEventListener('ai_thread_deleted', (e) => {
    const { threadId } = JSON.parse(e.data);
    state.aiThreads = state.aiThreads.filter((t) => t.id !== threadId);
    if (state.activeChannel === 'ai' && state.activeAiThreadId === threadId) {
      if (state.aiThreads.length > 0) {
        state.activeAiThreadId = state.aiThreads[0].id;
      } else {
        state.activeChannel = 'group';
        state.activeAiThreadId = null;
      }
      renderAll();
    } else {
      renderSidebarAiThreads();
    }
  });
}

async function markAllRead() {
  if (!state.currentMemberId) return;
  const hasUnread = state.messages.some(
    (m) => m.senderId !== 'system' && !m.readBy.includes(state.currentMemberId)
  );
  if (!hasUnread) return;
  try {
    await apiJson('/api/messages/read', {
      method: 'POST',
      body: JSON.stringify({ memberId: state.currentMemberId })
    });
  } catch (_) {}
}

// --- Renderers ---
function getActiveAiThread() {
  return state.aiThreads.find((t) => t.id === state.activeAiThreadId) || state.aiThreads[0] || null;
}

function switchChannel(channel, aiThreadId = null) {
  state.activeChannel = channel;
  if (channel === 'ai') {
    if (aiThreadId) state.activeAiThreadId = aiThreadId;
    else if (!getActiveAiThread() && state.aiThreads.length > 0) state.activeAiThreadId = state.aiThreads[0].id;
    clearReply();
    document.getElementById('sticker-tray').classList.add('hidden');
    document.getElementById('btn-sticker-toggle').classList.remove('active');
    voiceRecorder?.cancel();
  } else {
    state.groupUnreadCount = 0;
    markAllRead();
  }
  state.editingMessageId = null;
  renderAll();
  scrollToBottom(true);
}

function renderAll() {
  renderHeader();
  renderAnnouncement();
  renderSidebarAiThreads();
  renderSidebarSummary();
  renderGroupUnreadBadge();
  renderSidebarMembers();
  renderBadges();
  renderComposerMode();
  renderChatFeed();
  renderStickerTray();
}

function renderGroupUnreadBadge() {
  const el = document.getElementById('group-unread-badge');
  if (!el) return;
  el.textContent = String(state.groupUnreadCount);
  el.classList.toggle('hidden', state.groupUnreadCount <= 0);
}

function renderComposerMode() {
  const isAi = state.activeChannel === 'ai';
  for (const id of ['btn-attach-video', 'btn-voice-toggle', 'btn-sticker-toggle', 'btn-open-studio', 'btn-quick-note']) {
    document.getElementById(id)?.classList.toggle('ai-mode-hide', isAi);
  }
  document.getElementById('btn-clear-ai-thread')?.classList.toggle('hidden', !isAi);
  const msgInput = document.getElementById('message-input');
  if (msgInput) {
    if (isAi) {
      msgInput.placeholder = isMobileTouchInput()
        ? '向 Trio AI 提問或討論（按 Enter 換行，點「發送」送出）'
        : '向 Trio AI 提問或討論想法…（Enter 送出，Shift+Enter 換行）';
    } else {
      msgInput.placeholder = isMobileTouchInput()
        ? '輸入訊息（按 Enter 換行，點「發送」送出）'
        : '輸入提示或訊息給工作區…（Enter 送出，Shift+Enter 換行）';
    }
  }
}

function renderSidebarAiThreads() {
  const list = document.getElementById('sidebar-ai-threads');
  const badge = document.getElementById('ai-mode-badge');
  if (badge) badge.textContent = state.aiConfig.hasApiKey ? 'Gemini' : '示範模式';
  if (!list) return;

  const groupCard = document.getElementById('active-group-card');
  if (groupCard) groupCard.classList.toggle('active', state.activeChannel === 'group');

  if (state.aiThreads.length === 0) {
    list.innerHTML = '<div style="font-size:11.5px;color:var(--text-muted);padding:6px 10px">點上方「新增 AI 對話」開始討論</div>';
    return;
  }

  list.innerHTML = state.aiThreads.map((t) => {
    const isActive = state.activeChannel === 'ai' && state.activeAiThreadId === t.id;
    return `
      <div class="ai-thread-row ${isActive ? 'active' : ''}">
        <button class="ai-thread-row-btn" data-open-ai-thread="${escapeHtml(t.id)}" title="${escapeHtml(t.title)}">
          <span style="color:var(--brand);display:inline-flex">${iconSvg('sparkles', 14)}</span>
          <span class="ai-thread-row-title">${escapeHtml(t.title || '新 AI 對話')}</span>
        </button>
        <button class="ai-thread-del" data-del-ai-thread="${escapeHtml(t.id)}" title="刪除此 AI 對話">${iconSvg('trash', 13)}</button>
      </div>
    `;
  }).join('');

  list.querySelectorAll('[data-open-ai-thread]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchChannel('ai', btn.dataset.openAiThread);
      if (window.innerWidth <= 960) setMobileSidebarOpen(false);
    });
  });

  list.querySelectorAll('[data-del-ai-thread]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm('確定要刪除這個 AI 討論串嗎？')) return;
      try {
        await apiJson(`/api/ai/threads/${btn.dataset.delAiThread}`, { method: 'DELETE' });
        showToast('已刪除 AI 討論串');
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

function renderBadges() {
  const bNotes = document.getElementById('badge-notes');
  bNotes.textContent = String(state.notes.length);
  bNotes.classList.toggle('hidden', state.notes.length === 0);

  const bAlbums = document.getElementById('badge-albums');
  bAlbums.textContent = String(state.albums.length);
  bAlbums.classList.toggle('hidden', state.albums.length === 0);
}

function renderHeader() {
  const me = getMember(state.currentMemberId) || state.members[0];
  if (state.activeChannel === 'ai') {
    const t = getActiveAiThread();
    document.getElementById('header-group-name').textContent = t ? t.title : 'Trio AI 助手';
    document.title = `Trio AI — ${t ? t.title : 'AI 討論區'}`;
    document.getElementById('header-subtitle').textContent = state.aiConfig.hasApiKey
      ? `AI 討論區 · ${state.aiConfig.model || 'gemini-2.5-flash'}`
      : 'AI 討論區 · 示範模式（可填 Gemini Key）';
  } else {
    document.getElementById('header-group-name').textContent = state.group.name;
    document.title = `Trio AI — ${state.group.name}`;
    const onlineCount = Math.max(1, state.onlineMembers.length);
    document.getElementById('header-subtitle').textContent = `${state.members.length} 位協作者 · ${onlineCount} 在線`;
  }

  if (me) {
    document.getElementById('pill-avatar').innerHTML = renderAvatarHtml(me, 'avatar-xs');
    document.getElementById('pill-name').textContent = me.name;
  }

  const menu = document.getElementById('identity-menu');
  menu.innerHTML = `
    <div class="identity-menu-title">切換工作區身分</div>
    ${state.members.map((m) => `
      <button class="identity-menu-item ${m.id === state.currentMemberId ? 'active' : ''}" data-switch-id="${m.id}">
        ${renderAvatarHtml(m, 'avatar-xs')}
        <span style="flex:1">${escapeHtml(m.name)}</span>
        ${m.id === state.currentMemberId ? '<span style="font-size:11px">使用中</span>' : ''}
      </button>
    `).join('')}
  `;
  menu.querySelectorAll('[data-switch-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectIdentity(btn.dataset.switchId);
      menu.classList.add('hidden');
    });
  });
}

function renderAnnouncement() {
  const bar = document.getElementById('announcement-bar');
  const ann = state.group.announcement;
  if (state.activeChannel === 'ai' || !ann || !ann.text || state.announcementHidden) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  document.getElementById('announcement-text').textContent = ann.text;
}

function renderSidebarSummary() {
  document.getElementById('sidebar-group-name').textContent = state.group.name;
  const last = state.messages[state.messages.length - 1];
  if (!last) {
    document.getElementById('sidebar-last-preview').textContent = '開始新的對話';
    document.getElementById('sidebar-last-time').textContent = '';
    return;
  }
  const sender = getMember(last.senderId);
  const prefix = sender ? `${sender.name}: ` : '';
  let preview = last.text;
  if (last.unsent) preview = `${sender?.name || '成員'} 已收回訊息`;
  else if (last.type === 'image') preview = `${prefix}[圖片]`;
  else if (last.type === 'video') preview = `${prefix}[影片]`;
  else if (last.type === 'audio') preview = `${prefix}[語音] ${formatDuration(last.duration)}`;
  else if (last.type === 'sticker') preview = `${prefix}[貼圖] ${last.sticker?.name || ''}`;
  else if (last.type === 'note_card') preview = `[記事本] ${last.cardRef?.title || ''}`;
  else if (last.type === 'album_card') preview = `[相簿] ${last.cardRef?.title || ''}`;
  else preview = `${prefix}${last.text}`;

  document.getElementById('sidebar-last-preview').textContent = preview;
  document.getElementById('sidebar-last-time').textContent = formatTime(last.createdAt);
}

function renderSidebarMembers() {
  const list = document.getElementById('sidebar-member-list');
  list.innerHTML = state.members.map((m) => {
    const isMe = m.id === state.currentMemberId;
    const isOnline = isMe || state.onlineMembers.includes(m.id);
    return `
      <div class="member-row ${isMe ? 'is-me' : ''}" data-sidebar-switch="${m.id}" title="${isMe ? '目前使用中身分' : '切換為 ' + escapeHtml(m.name)}">
        <div class="member-av-wrap">
          ${renderAvatarHtml(m, 'avatar-sm')}
          <span class="member-status-dot ${isOnline ? 'online' : ''}"></span>
        </div>
        <div class="member-info">
          <div class="member-name-row">
            <span class="member-name">${escapeHtml(m.name)}</span>
            ${isMe ? '<span class="me-tag">目前</span>' : '<span class="switch-tag">切換</span>'}
          </div>
          <div class="member-bio">${escapeHtml(m.bio || '')}</div>
        </div>
      </div>
    `;
  }).join('');

  list.querySelectorAll('[data-sidebar-switch]').forEach((row) => {
    row.addEventListener('click', () => {
      const id = row.dataset.sidebarSwitch;
      if (id !== state.currentMemberId) selectIdentity(id);
      setMobileSidebarOpen(false);
    });
  });
}

function renderTypingBar() {
  const ids = Object.keys(state.typingMap);
  const bar = document.getElementById('typing-bar');
  if (ids.length === 0) {
    bar.classList.add('hidden');
    return;
  }
  const names = ids.map((id) => getMember(id)?.name).filter(Boolean);
  document.getElementById('typing-text').textContent = `${names.join('、')} 正在輸入回應...`;
  bar.classList.remove('hidden');
}

// --- AI Conversation Feed Renderer ---
const AI_QUICK_PROMPTS = [
  { title: '整理會議重點', text: '請幫我設計一份簡潔的會議紀要與待辦事項範本，包含負責人與截止日期。' },
  { title: '潤飾工作回覆', text: '請幫我把這段口語回覆改寫成有禮貌又專業的職場訊息：「這週太趕了，下週二再給你。」' },
  { title: '規劃週末行程', text: '幫我們規劃一個輕鬆的台北半日散步與咖啡廳行程，適合三個人聊天放鬆。' },
  { title: '拆解專案思路', text: '如果要在兩週內完成一個小型網頁工具專案，建議怎麼拆解里程碑與分工？' }
];

function renderAiThreadFeed() {
  const feed = document.getElementById('chat-feed');
  const thread = getActiveAiThread();
  if (!thread || (thread.messages.length === 0 && !state.aiThinking)) {
    feed.innerHTML = `
      <div class="ai-welcome-stage">
        <img src="/favicon.svg" width="46" height="46" alt="Trio AI" />
        <div class="ai-welcome-title">今天想跟 Trio AI 討論什麼？</div>
        <div class="ai-welcome-sub">
          這裡是獨立的 AI 討論區，與三人協作聊天分開。支援多輪對話、Markdown 整理與圖片提問，也能一鍵將重點轉貼到三人協作區。
        </div>
        <div class="ai-prompt-chips">
          ${AI_QUICK_PROMPTS.map((p, idx) => `
            <button type="button" class="ai-prompt-chip" data-quick-prompt="${idx}">
              <strong>${escapeHtml(p.title)}</strong>
              <span>${escapeHtml(p.text)}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
    feed.querySelectorAll('[data-quick-prompt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prompt = AI_QUICK_PROMPTS[Number(btn.dataset.quickPrompt)];
        if (!prompt) return;
        const inp = document.getElementById('message-input');
        inp.value = prompt.text;
        autoResizeTextarea(inp);
        sendCurrentComposer();
      });
    });
    return;
  }

  let html = '';
  for (const msg of thread.messages) {
    if (msg.role === 'user') {
      const sender = getMember(msg.senderId);
      html += `
        <article class="ai-turn is-me" data-ai-msg-id="${escapeHtml(msg.id)}">
          <div class="turn-body-wrap">
            ${msg.imageUrl ? `
              <div class="msg-photo-card" style="margin-bottom:6px" data-open-ai-photo="${escapeHtml(msg.imageUrl)}">
                <img src="${escapeHtml(msg.imageUrl)}" alt="提問附圖" />
              </div>
            ` : ''}
            ${msg.text ? `<div class="turn-text-box">${escapeHtml(msg.text)}</div>` : ''}
            <div class="turn-footer-bar">
              <div class="turn-meta-inline">${sender ? `${escapeHtml(sender.name)} · ` : ''}${formatTime(msg.createdAt)}</div>
            </div>
          </div>
        </article>
      `;
    } else {
      html += `
        <article class="ai-turn is-other" data-ai-msg-id="${escapeHtml(msg.id)}">
          <div class="turn-avatar-col">
            <div class="ai-bot-avatar">${iconSvg('sparkles', 14)}</div>
          </div>
          <div class="turn-body-wrap">
            <div class="turn-header-line">
              <span class="turn-author">Trio AI</span>
              <span class="turn-time">${escapeHtml(msg.model || thread.model || 'Gemini')} · ${formatTime(msg.createdAt)}</span>
            </div>
            <div class="ai-md-body">${renderMarkdown(msg.text)}</div>
            <div class="turn-footer-bar">
              <div class="turn-actions-group">
                <button class="turn-act-btn" data-copy-ai-msg="${escapeHtml(msg.id)}">${iconSvg('copy', 13)}<span>複製</span></button>
                <button class="turn-act-btn" data-forward-ai-msg="${escapeHtml(msg.id)}">${iconSvg('reply', 13)}<span>轉貼到三人區</span></button>
              </div>
            </div>
          </div>
        </article>
      `;
    }
  }

  if (state.aiThinking) {
    html += `
      <article class="ai-turn is-other">
        <div class="turn-avatar-col">
          <div class="ai-bot-avatar">${iconSvg('sparkles', 14)}</div>
        </div>
        <div class="turn-body-wrap">
          <div class="turn-header-line"><span class="turn-author">Trio AI</span></div>
          <div class="ai-thinking-row">
            <span class="typing-dots"><i></i><i></i><i></i></span>
            <span>正在思考回覆...</span>
          </div>
        </div>
      </article>
    `;
  }

  feed.innerHTML = html;
}

function renderChatFeed() {
  if (state.activeChannel === 'ai') {
    renderAiThreadFeed();
    return;
  }
  const feed = document.getElementById('chat-feed');
  const meId = state.currentMemberId;

  let html = '';
  let lastDateKey = '';

  for (const msg of state.messages) {
    const dKey = msg.createdAt.slice(0, 10);
    if (dKey !== lastDateKey) {
      html += `<div class="date-divider">${formatDateDivider(msg.createdAt)}</div>`;
      lastDateKey = dKey;
    }

    if (msg.type === 'system') {
      html += `<div class="system-notice">${escapeHtml(msg.text)}</div>`;
      continue;
    }

    const isMe = msg.senderId === meId;
    const sender = getMember(msg.senderId);
    const readers = (msg.readBy || []).filter((id) => id !== msg.senderId);
    const readerNames = readers.map((id) => getMember(id)?.name).filter(Boolean).join('、');
    const isEditing = state.editingMessageId === msg.id;

    const bodyHtml = isEditing ? renderInlineEditorHtml(msg) : renderTurnBody(msg, sender);
    const reactionsHtml = msg.unsent ? '' : renderReactionsHtml(msg);
    const footerBarHtml = isEditing ? '' : renderTurnFooterBar(msg, isMe, readers, readerNames);

    if (isMe) {
      html += `
        <article class="ai-turn is-me" data-msg-id="${escapeHtml(msg.id)}">
          <div class="turn-body-wrap">
            ${bodyHtml}
            ${reactionsHtml}
            ${footerBarHtml}
          </div>
        </article>
      `;
    } else {
      html += `
        <article class="ai-turn is-other" data-msg-id="${escapeHtml(msg.id)}">
          <div class="turn-avatar-col">
            ${renderAvatarHtml(sender, 'avatar-sm')}
          </div>
          <div class="turn-body-wrap">
            <div class="turn-header-line">
              <span class="turn-author">${escapeHtml(sender?.name || '成員')}</span>
              <span class="turn-time">${formatTime(msg.createdAt)}</span>
            </div>
            ${bodyHtml}
            ${reactionsHtml}
            ${footerBarHtml}
          </div>
        </article>
      `;
    }
  }

  feed.innerHTML = html;

  if (state.editingMessageId) {
    const ta = feed.querySelector('[data-inline-edit-input]');
    if (ta) {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          cancelInlineEdit();
        } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isMobileTouchInput()) {
          e.preventDefault();
          commitInlineEdit(state.editingMessageId, ta.value);
        }
      });
    }
  }
}

function renderTurnFooterBar(msg, isMe, readers, readerNames) {
  if (msg.unsent) {
    return `
      <div class="turn-footer-bar">
        <span class="turn-meta-inline">${formatTime(msg.createdAt)}</span>
      </div>
    `;
  }

  const canEdit = isMe && (msg.type === 'text' || msg.type === 'image' || msg.type === 'video');
  const canCopy = Boolean(msg.text && msg.type === 'text');
  const metaParts = [];
  if (isMe) metaParts.push(`<span>${formatTime(msg.createdAt)}</span>`);
  if (msg.editedAt) metaParts.push(`<span class="turn-edited-tag" title="編輯於 ${formatTime(msg.editedAt)}">已編輯</span>`);
  if (isMe && readers.length > 0) {
    metaParts.push(`<span class="turn-read-tag" title="已讀：${escapeHtml(readerNames)}">已讀 ${readers.length}</span>`);
  }

  return `
    <div class="turn-footer-bar">
      ${metaParts.length ? `<div class="turn-meta-inline">${metaParts.join(' · ')}</div>` : ''}
      <div class="turn-actions-group">
        ${canCopy ? `<button class="turn-act-btn" data-copy-msg="${escapeHtml(msg.id)}" title="複製文字">${iconSvg('copy', 13)}<span>複製</span></button>` : ''}
        <button class="turn-act-btn" data-reply-msg="${escapeHtml(msg.id)}" title="回覆引用">${iconSvg('reply', 13)}<span>回覆</span></button>
        ${canEdit ? `<button class="turn-act-btn" data-edit-msg="${escapeHtml(msg.id)}" title="編輯訊息">${iconSvg('edit', 13)}<span>編輯</span></button>` : ''}
        <div class="turn-react-trigger">
          <button class="turn-act-btn" type="button" title="表情回應">${iconSvg('smile', 13)}</button>
          <div class="turn-react-popover">
            ${QUICK_REACTIONS.map((em) => `<button class="hover-react-btn" data-react-msg="${escapeHtml(msg.id)}" data-emoji="${em}">${em}</button>`).join('')}
          </div>
        </div>
        ${msg.type === 'image' ? `<button class="turn-act-btn" data-save-album-msg="${escapeHtml(msg.id)}">存相簿</button>` : ''}
        ${msg.type === 'text' ? `<button class="turn-act-btn" data-pin-msg="${escapeHtml(msg.id)}">公告</button>` : ''}
        ${isMe ? `<button class="turn-act-btn danger" data-unsend-msg="${escapeHtml(msg.id)}" title="收回訊息">收回</button>` : ''}
      </div>
    </div>
  `;
}

function renderInlineEditorHtml(msg) {
  return `
    <div class="msg-inline-editor">
      <textarea data-inline-edit-input rows="2">${escapeHtml(msg.text || '')}</textarea>
      <div class="msg-inline-editor-actions">
        <span class="msg-inline-hint">Enter 儲存 · Esc 取消</span>
        <div style="display:flex;gap:6px">
          <button class="btn-secondary-sm" type="button" data-cancel-inline-edit>取消</button>
          <button class="btn-primary-sm" type="button" data-save-inline-edit="${escapeHtml(msg.id)}">儲存</button>
        </div>
      </div>
    </div>
  `;
}

function startInlineEdit(msgId) {
  const msg = state.messages.find((m) => m.id === msgId);
  if (!msg || msg.unsent || msg.senderId !== state.currentMemberId) return;
  state.editingMessageId = msgId;
  renderChatFeed();
}

function cancelInlineEdit() {
  state.editingMessageId = null;
  renderChatFeed();
}

async function commitInlineEdit(msgId, rawText) {
  const text = rawText.trim();
  const msg = state.messages.find((m) => m.id === msgId);
  if (!msg) return;
  if (msg.type === 'text' && !text) {
    showToast('訊息內容不能為空白（若要撤回請點「收回」）');
    return;
  }
  try {
    await apiJson(`/api/messages/${msgId}`, {
      method: 'PUT',
      body: JSON.stringify({ memberId: state.currentMemberId, text })
    });
    state.editingMessageId = null;
    renderChatFeed();
    showToast('訊息已更新');
  } catch (err) {
    showToast(err.message);
  }
}

function renderQuoteHtml(replyTo) {
  if (!replyTo) return '';
  const origSender = getMember(replyTo.senderId);
  const thumb = replyTo.mediaUrl || replyTo.stickerUrl;
  const label = replyTo.type === 'image'
    ? (replyTo.text || '[圖片]')
    : replyTo.type === 'video'
      ? '[影片]'
      : replyTo.type === 'audio'
        ? '[語音訊息]'
        : replyTo.type === 'sticker'
          ? '[貼圖]'
          : (replyTo.text || '');

  return `
    <div class="msg-quote" data-jump-reply="${escapeHtml(replyTo.id)}">
      ${thumb ? `<img class="msg-quote-thumb" src="${escapeHtml(thumb)}" alt=""/>` : ''}
      <div style="min-width:0">
        <div class="msg-quote-sender">${escapeHtml(origSender?.name || '成員')}</div>
        <div class="msg-quote-text">${escapeHtml(label)}</div>
      </div>
    </div>
  `;
}

function renderTurnBody(msg, sender) {
  if (msg.unsent) {
    return `<div class="turn-unsent">${escapeHtml(sender?.name || '成員')} 已收回訊息</div>`;
  }

  const quote = renderQuoteHtml(msg.replyTo);

  if (msg.type === 'sticker') {
    const url = resolveStickerUrl(msg.sticker, state.stickerPacks);
    return `
      <div class="msg-media-wrap">
        ${quote}
        <div class="msg-sticker-wrap" title="${escapeHtml(msg.sticker?.name || '貼圖')}">
          <img class="msg-sticker-img" src="${escapeHtml(url)}" alt="${escapeHtml(msg.sticker?.name || '貼圖')}" />
        </div>
      </div>
    `;
  }

  if (msg.type === 'image') {
    return `
      <div class="msg-media-wrap">
        ${quote}
        <div class="msg-photo-card" data-open-photo="${escapeHtml(msg.id)}">
          <img src="${escapeHtml(msg.mediaUrl)}" alt="${escapeHtml(msg.mediaName || '圖片')}" loading="lazy" />
          <div class="photo-hover-bar">
            <button class="photo-mini-btn" data-save-album-msg="${escapeHtml(msg.id)}" type="button">存入相簿</button>
          </div>
        </div>
        ${msg.text ? `<div class="turn-text-box">${linkifyText(msg.text)}</div>` : ''}
      </div>
    `;
  }

  if (msg.type === 'video') {
    return `
      <div class="msg-media-wrap">
        ${quote}
        <div class="msg-video-card">
          <video controls preload="metadata" src="${escapeHtml(msg.mediaUrl)}"></video>
          <div class="msg-video-footer">
            <span>${escapeHtml(msg.mediaName || '影片')} ${formatFileSize(msg.mediaSize)}</span>
            <a href="${escapeHtml(msg.mediaUrl)}" download="${escapeHtml(msg.mediaName || 'video.mp4')}">下載</a>
          </div>
        </div>
        ${msg.text ? `<div class="turn-text-box">${linkifyText(msg.text)}</div>` : ''}
      </div>
    `;
  }

  if (msg.type === 'audio') {
    return `
      <div class="msg-media-wrap">
        ${quote}
        <div class="voice-card-shell">${createVoiceBubbleHtml(msg)}</div>
      </div>
    `;
  }

  if (msg.type === 'note_card') {
    const ref = msg.cardRef || {};
    return `
      <div class="msg-rich-card" data-open-note-card="${escapeHtml(ref.noteId || '')}">
        <div class="rich-card-head">${iconSvg('note', 14)}<span>知識記事本</span></div>
        ${msg.mediaUrl ? `<img class="rich-card-cover" src="${escapeHtml(msg.mediaUrl)}" alt=""/>` : ''}
        <div class="rich-card-body">
          <div class="rich-card-title">${escapeHtml(ref.title || '記事本')}</div>
          <div class="rich-card-preview">${escapeHtml(ref.preview || '')}</div>
        </div>
        <div class="rich-card-cta">開啟檢視</div>
      </div>
    `;
  }

  if (msg.type === 'album_card') {
    const ref = msg.cardRef || {};
    return `
      <div class="msg-rich-card" data-open-album-card="${escapeHtml(ref.albumId || '')}">
        <div class="rich-card-head">${iconSvg('album', 14)}<span>共用相簿</span></div>
        ${ref.coverUrl ? `<img class="rich-card-cover" src="${escapeHtml(ref.coverUrl)}" alt=""/>` : ''}
        <div class="rich-card-body">
          <div class="rich-card-title">${escapeHtml(ref.title || '相簿')}</div>
          <div class="rich-card-preview">共 ${ref.photoCount ?? 0} 張圖片</div>
        </div>
        <div class="rich-card-cta">開啟相簿</div>
      </div>
    `;
  }

  return `${quote}<div class="turn-text-box">${linkifyText(msg.text)}</div>`;
}

function renderReactionsHtml(msg) {
  const reactions = msg.reactions || {};
  const entries = Object.entries(reactions).filter(([, list]) => list && list.length > 0);
  if (entries.length === 0) return '';
  return `
    <div class="msg-reactions">
      ${entries.map(([emoji, list]) => {
        const mine = list.includes(state.currentMemberId);
        const names = list.map((id) => getMember(id)?.name).filter(Boolean).join('、');
        return `
          <button class="react-chip ${mine ? 'mine' : ''}" data-react-msg="${escapeHtml(msg.id)}" data-emoji="${emoji}" title="${escapeHtml(names)}">
            <span>${emoji}</span>
            <span class="cnt">${list.length}</span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

// --- Sticker Tray ---
function renderStickerTray() {
  const tabsEl = document.getElementById('sticker-pack-tabs');
  const bodyEl = document.getElementById('sticker-tray-body');
  if (!tabsEl || !bodyEl) return;

  const validPackIds = new Set(state.stickerPacks.map((p) => p.id));
  if (state.activeStickerTab !== 'builtin' && state.activeStickerTab !== 'emoji' && !validPackIds.has(state.activeStickerTab)) {
    state.activeStickerTab = state.stickerPacks[0]?.id || 'builtin';
  }

  const packTabsHtml = state.stickerPacks.map((p) => `
    <button class="pack-icon-tab ${state.activeStickerTab === p.id ? 'active' : ''}" data-stk-tab="${escapeHtml(p.id)}" title="${escapeHtml(p.name)}">
      ${p.iconUrl || p.coverUrl
        ? `<img src="${escapeHtml(p.iconUrl || p.coverUrl)}" alt="${escapeHtml(p.name)}"/>`
        : `<span>${escapeHtml(p.name.slice(0, 2))}</span>`
      }
    </button>
  `).join('');

  tabsEl.innerHTML = `
    ${packTabsHtml}
    <button class="pack-icon-tab ${state.activeStickerTab === 'builtin' ? 'active' : ''}" data-stk-tab="builtin" title="內建經典貼圖">
      <img src="${BUILTIN_PACK_ICON}" alt="經典"/>
      <span>經典</span>
    </button>
    <button class="pack-icon-tab ${state.activeStickerTab === 'emoji' ? 'active' : ''}" data-stk-tab="emoji" title="表情符號">
      ${iconSvg('smile', 15)}
      <span>表情</span>
    </button>
  `;

  tabsEl.querySelectorAll('[data-stk-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeStickerTab = btn.dataset.stkTab;
      renderStickerTray();
    });
  });

  if (state.activeStickerTab === 'builtin') {
    bodyEl.innerHTML = `
      <div class="sticker-grid">
        ${BUILTIN_STICKERS.map((s) => `
          <button class="sticker-cell" data-send-builtin-stk="${s.id}" title="${escapeHtml(s.name)}">
            <img src="${s.url}" alt="${escapeHtml(s.name)}" />
            <span>${escapeHtml(s.name)}</span>
          </button>
        `).join('')}
      </div>
    `;
    bodyEl.querySelectorAll('[data-send-builtin-stk]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = BUILTIN_STICKERS.find((x) => x.id === btn.dataset.sendBuiltinStk);
        if (s) sendStickerMessage({ id: s.id, name: s.name, isCustom: false });
      });
    });
    return;
  }

  if (state.activeStickerTab === 'emoji') {
    bodyEl.innerHTML = `
      <div class="emoji-grid">
        ${COMMON_EMOJIS.map((em) => `<button class="emoji-btn" data-ins-emoji="${em}">${em}</button>`).join('')}
      </div>
    `;
    bodyEl.querySelectorAll('[data-ins-emoji]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = document.getElementById('message-input');
        const start = inp.selectionStart ?? inp.value.length;
        const end = inp.selectionEnd ?? inp.value.length;
        inp.value = inp.value.slice(0, start) + btn.dataset.insEmoji + inp.value.slice(end);
        inp.focus();
        inp.selectionStart = inp.selectionEnd = start + btn.dataset.insEmoji.length;
        autoResizeTextarea(inp);
      });
    });
    return;
  }

  const pack = state.stickerPacks.find((p) => p.id === state.activeStickerTab);
  if (!pack) return;
  const author = getMember(pack.authorId);

  bodyEl.innerHTML = `
    <div class="tray-pack-banner">
      ${pack.coverUrl ? `<img class="tray-pack-cover" src="${escapeHtml(pack.coverUrl)}" alt="${escapeHtml(pack.name)}"/>` : ''}
      <div class="tray-pack-meta">
        <div class="tray-pack-name">${escapeHtml(pack.name)}</div>
        <div class="tray-pack-desc">
          ${pack.description ? `${escapeHtml(pack.description)} · ` : ''}共 ${(pack.stickers || []).length} 張${author ? ` · ${escapeHtml(author.name)}` : ''}
        </div>
      </div>
      <button class="btn-secondary-xs" id="btn-edit-this-pack">管理此組</button>
    </div>
    ${(pack.stickers || []).length === 0
      ? '<div class="empty-state" style="padding:20px">這組貼圖包尚無圖片，點「管理此組」上傳</div>'
      : `<div class="sticker-grid">
          ${pack.stickers.map((s) => `
            <button class="sticker-cell" data-send-pack-stk="${escapeHtml(s.id)}" title="${escapeHtml(s.name)}">
              <img src="${escapeHtml(s.url)}" alt="${escapeHtml(s.name)}" />
              <span>${escapeHtml(s.name)}</span>
            </button>
          `).join('')}
        </div>`
    }
  `;

  bodyEl.querySelector('#btn-edit-this-pack').addEventListener('click', () => {
    stickerStudio.open('packs', pack.id);
  });

  bodyEl.querySelectorAll('[data-send-pack-stk]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const s = pack.stickers.find((x) => x.id === btn.dataset.sendPackStk);
      if (s) sendStickerMessage({ id: s.id, url: s.url, name: s.name, packId: pack.id, isCustom: true });
    });
  });
}

// --- Sending Messages ---
function buildReplyPayload() {
  if (!state.replyTo) return null;
  const r = state.replyTo;
  return {
    id: r.id,
    senderId: r.senderId,
    type: r.type,
    text: r.text,
    mediaUrl: r.type === 'image' ? r.mediaUrl : null,
    stickerUrl: r.type === 'sticker' ? resolveStickerUrl(r.sticker, state.stickerPacks) : null
  };
}

function clearReply() {
  state.replyTo = null;
  document.getElementById('reply-bar').classList.add('hidden');
}

function setReply(msg) {
  state.replyTo = msg;
  const sender = getMember(msg.senderId);
  document.getElementById('reply-bar-title').textContent = `回覆 ${sender?.name || '成員'}`;
  const preview = msg.type === 'image'
    ? (msg.text || '[圖片]')
    : msg.type === 'video'
      ? '[影片]'
      : msg.type === 'audio'
        ? '[語音訊息]'
        : msg.type === 'sticker'
          ? `[貼圖] ${msg.sticker?.name || ''}`
          : msg.text;
  document.getElementById('reply-bar-preview').textContent = preview;
  document.getElementById('reply-bar').classList.remove('hidden');
  document.getElementById('message-input').focus();
}

function setUploadProgress(visible, pct = 0, label = '上傳中...') {
  const bar = document.getElementById('upload-progress-bar');
  bar.classList.toggle('hidden', !visible);
  document.getElementById('upload-progress-fill').style.width = `${pct}%`;
  document.getElementById('upload-progress-label').textContent = label;
}

async function createNewAiThread(switchToIt = true) {
  try {
    const { thread } = await apiJson('/api/ai/threads', {
      method: 'POST',
      body: JSON.stringify({ title: '新 AI 對話', memberId: state.currentMemberId })
    });
    if (!state.aiThreads.some((t) => t.id === thread.id)) state.aiThreads.unshift(thread);
    if (switchToIt) switchChannel('ai', thread.id);
    return thread;
  } catch (err) {
    showToast(`建立 AI 對話失敗：${err.message}`);
    return null;
  }
}

async function sendAiPrompt(text, files) {
  let thread = getActiveAiThread();
  if (!thread) {
    thread = await createNewAiThread(true);
    if (!thread) return;
  }

  let imageUrl = null;
  if (files.length > 0 && files[0].type.startsWith('image/')) {
    setUploadProgress(true, 10, '上傳附圖中...');
    const up = await uploadFile(files[0], 'ai_img', (pct) => setUploadProgress(true, pct, `上傳附圖 ${pct}%`));
    imageUrl = up.url;
    setUploadProgress(false);
  }

  // Optimistic local display while Gemini thinks
  state.aiThinking = true;
  renderChatFeed();
  scrollToBottom(false);

  try {
    await apiJson(`/api/ai/threads/${thread.id}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        senderId: state.currentMemberId,
        text,
        imageUrl
      })
    });
  } catch (err) {
    showToast(`AI 回覆失敗：${err.message}`);
  } finally {
    state.aiThinking = false;
    renderChatFeed();
    scrollToBottom(false);
  }
}

async function sendCurrentComposer() {
  if (!state.currentMemberId) {
    openIdentityModal();
    return;
  }

  const inp = document.getElementById('message-input');
  const text = inp.value.trim();
  const files = state.pendingFiles.slice();
  if (!text && files.length === 0) return;

  if (state.activeChannel === 'ai') {
    if (state.aiThinking) {
      showToast('AI 正在回覆上一則提問，請稍候');
      return;
    }
    inp.value = '';
    autoResizeTextarea(inp);
    state.pendingFiles = [];
    renderPendingAttachments();
    await sendAiPrompt(text, files);
    return;
  }

  const replyPayload = buildReplyPayload();
  inp.value = '';
  autoResizeTextarea(inp);
  clearReply();
  state.pendingFiles = [];
  renderPendingAttachments();
  notifyTyping(false);

  try {
    if (files.length > 0) {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const kind = file.type.startsWith('video/')
          ? 'video'
          : file.type.startsWith('audio/')
            ? 'audio'
            : 'image';

        setUploadProgress(true, 5, `上傳中 (${i + 1}/${files.length}) ${file.name}...`);
        const up = await uploadFile(file, kind, (pct) => {
          setUploadProgress(true, pct, `上傳中 (${i + 1}/${files.length}) ${pct}%`);
        });

        let duration = null;
        if (kind === 'audio') duration = await probeAudioDuration(file);

        await apiJson('/api/messages', {
          method: 'POST',
          body: JSON.stringify({
            senderId: state.currentMemberId,
            type: kind,
            text: i === 0 ? text : '',
            mediaUrl: up.url,
            mediaName: up.name,
            mediaSize: up.size,
            mediaMime: up.mime,
            duration,
            replyTo: i === 0 ? replyPayload : null
          })
        });
      }
      setUploadProgress(false);
    } else {
      await apiJson('/api/messages', {
        method: 'POST',
        body: JSON.stringify({
          senderId: state.currentMemberId,
          type: 'text',
          text,
          replyTo: replyPayload
        })
      });
    }
  } catch (err) {
    setUploadProgress(false);
    showToast(`傳送失敗：${err.message}`);
  }
}

async function sendStickerMessage(stickerObj) {
  if (!state.currentMemberId) {
    openIdentityModal();
    return;
  }
  const replyPayload = buildReplyPayload();
  clearReply();
  try {
    await apiJson('/api/messages', {
      method: 'POST',
      body: JSON.stringify({
        senderId: state.currentMemberId,
        type: 'sticker',
        text: `[貼圖] ${stickerObj.name || ''}`,
        sticker: stickerObj,
        replyTo: replyPayload
      })
    });
    document.getElementById('sticker-tray').classList.add('hidden');
    document.getElementById('btn-sticker-toggle').classList.remove('active');
  } catch (err) {
    showToast(`傳送貼圖失敗：${err.message}`);
  }
}

async function sendVoiceBlob(blob, durationSec, waveform) {
  if (!state.currentMemberId) return;
  const ext = blob.type.includes('ogg') ? '.ogg' : blob.type.includes('mp4') ? '.m4a' : '.webm';
  const file = new File([blob], `voice_${Date.now()}${ext}`, { type: blob.type || 'audio/webm' });
  const replyPayload = buildReplyPayload();
  clearReply();

  try {
    setUploadProgress(true, 10, '上傳語音中...');
    const up = await uploadFile(file, 'voice', (pct) => setUploadProgress(true, pct, `上傳語音 ${pct}%`));
    await apiJson('/api/messages', {
      method: 'POST',
      body: JSON.stringify({
        senderId: state.currentMemberId,
        type: 'audio',
        text: '',
        mediaUrl: up.url,
        mediaName: up.name,
        mediaSize: up.size,
        mediaMime: up.mime,
        duration: durationSec,
        waveform,
        replyTo: replyPayload
      })
    });
    setUploadProgress(false);
  } catch (err) {
    setUploadProgress(false);
    showToast(`語音傳送失敗：${err.message}`);
  }
}

function probeAudioDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    a.onloadedmetadata = () => {
      const d = isFinite(a.duration) ? Math.round(a.duration) : 0;
      URL.revokeObjectURL(url);
      resolve(d);
    };
    a.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(0);
    };
    a.src = url;
  });
}

function addPendingFiles(fileList) {
  const arr = Array.from(fileList || []).filter(
    (f) => f.type.startsWith('image/') || f.type.startsWith('video/') || f.type.startsWith('audio/')
  );
  if (arr.length === 0) {
    showToast('請選擇圖片、影片或音訊檔案');
    return;
  }
  state.pendingFiles.push(...arr);
  renderPendingAttachments();
  document.getElementById('message-input').focus();
}

function renderPendingAttachments() {
  const bar = document.getElementById('attachment-bar');
  const list = document.getElementById('attachment-list');
  if (state.pendingFiles.length === 0) {
    bar.classList.add('hidden');
    list.innerHTML = '';
    return;
  }
  bar.classList.remove('hidden');
  list.innerHTML = state.pendingFiles.map((file, i) => {
    const url = URL.createObjectURL(file);
    let inner = `<span>${escapeHtml(file.name.slice(0, 8))}</span>`;
    if (file.type.startsWith('image/')) inner = `<img src="${url}" alt=""/>`;
    else if (file.type.startsWith('video/')) inner = `<video src="${url}" muted></video>`;
    else if (file.type.startsWith('audio/')) inner = `<span>語音檔</span>`;
    return `
      <div class="att-item">
        ${inner}
        <button class="att-remove" data-rm-att="${i}" title="移除">×</button>
      </div>
    `;
  }).join('');

  list.querySelectorAll('[data-rm-att]').forEach((b) => {
    b.addEventListener('click', () => {
      state.pendingFiles.splice(Number(b.dataset.rmAtt), 1);
      renderPendingAttachments();
    });
  });
}

function notifyTyping(isTyping) {
  if (!state.currentMemberId) return;
  const now = Date.now();
  if (isTyping && now - typingSentAt < 1800) return;
  typingSentAt = now;
  apiJson('/api/typing', {
    method: 'POST',
    body: JSON.stringify({ memberId: state.currentMemberId, isTyping })
  }).catch(() => {});
}

function autoResizeTextarea(el) {
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
}

// --- Lightbox ---
function openLightbox(items, index = 0) {
  if (!items || items.length === 0) return;
  state.lightboxItems = items;
  state.lightboxIndex = Math.max(0, Math.min(index, items.length - 1));
  updateLightboxView();
  document.getElementById('lightbox-modal').classList.remove('hidden');
}

function updateLightboxView() {
  const item = state.lightboxItems[state.lightboxIndex];
  if (!item) return;
  document.getElementById('lightbox-img').src = item.url;
  document.getElementById('lightbox-meta').textContent =
    `${item.caption || item.name || '圖片'} (${state.lightboxIndex + 1} / ${state.lightboxItems.length})`;
  const dl = document.getElementById('btn-lightbox-download');
  dl.href = item.url;
  dl.download = item.name || 'photo.jpg';

  const multi = state.lightboxItems.length > 1;
  document.getElementById('btn-lightbox-prev').classList.toggle('hidden', !multi);
  document.getElementById('btn-lightbox-next').classList.toggle('hidden', !multi);
}

// --- Bind All UI Events ---
function bindGlobalEvents() {
  // Light / Dark Mode Instant Switchers
  document.getElementById('btn-theme-toggle').addEventListener('click', () => {
    const nextMode = state.theme.mode === 'dark' ? 'light' : 'dark';
    applyTheme({
      mode: nextMode,
      preset: nextMode === 'dark' ? 'dark-charcoal' : 'light-pure',
      customBg: ''
    });
  });

  document.querySelectorAll('[data-set-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.setMode;
      applyTheme({
        mode,
        preset: mode === 'dark' ? 'dark-charcoal' : 'light-pure',
        customBg: ''
      });
    });
  });

  // Sidebar Collapse / Mobile Toggle
  const sidebar = document.getElementById('sidebar-panel');
  const backdrop = document.getElementById('sidebar-backdrop');
  backdrop?.addEventListener('click', () => setMobileSidebarOpen(false));

  document.getElementById('btn-collapse-sidebar').addEventListener('click', () => {
    if (window.innerWidth <= 960) setMobileSidebarOpen(false);
    else sidebar.classList.add('collapsed');
  });
  document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
    if (window.innerWidth <= 960) setMobileSidebarOpen(!sidebar.classList.contains('open'));
    else sidebar.classList.toggle('collapsed');
  });

  // Sidebar navigation items
  document.querySelectorAll('[data-rail]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.rail;
      if (target === 'sticker-studio') {
        stickerStudio.open('packs');
        if (window.innerWidth <= 960) setMobileSidebarOpen(false);
        return;
      }
      document.querySelectorAll('[data-rail]').forEach((b) => b.classList.toggle('active', b === btn));
      drawer.open(target);
      if (window.innerWidth <= 960) setMobileSidebarOpen(false);
    });
  });

  // New AI discussion thread & Clear AI thread buttons
  document.getElementById('btn-new-ai-thread')?.addEventListener('click', async () => {
    await createNewAiThread(true);
    if (window.innerWidth <= 960) setMobileSidebarOpen(false);
    document.getElementById('message-input')?.focus();
  });

  document.getElementById('btn-clear-ai-thread')?.addEventListener('click', async () => {
    const t = getActiveAiThread();
    if (!t || t.messages.length === 0) return;
    if (!confirm('確定要清空目前這個 AI 討論串的紀錄嗎？')) return;
    await apiJson(`/api/ai/threads/${t.id}`, {
      method: 'PUT',
      body: JSON.stringify({ clearMessages: true })
    });
    showToast('已清空 AI 對話紀錄');
  });

  document.getElementById('active-group-card').addEventListener('click', () => {
    drawer.close();
    document.querySelectorAll('[data-rail]').forEach((b) => b.classList.remove('active'));
    switchChannel('group');
    if (window.innerWidth <= 960) setMobileSidebarOpen(false);
  });

  document.querySelectorAll('[data-open-drawer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.openDrawer;
      if (drawer.activeTab === tab) drawer.close();
      else drawer.open(tab);
    });
  });

  document.getElementById('btn-sidebar-search').addEventListener('click', () => {
    drawer.open('search');
    if (window.innerWidth <= 960) setMobileSidebarOpen(false);
  });
  document.getElementById('btn-open-studio').addEventListener('click', () => stickerStudio.open('packs'));
  document.getElementById('btn-tray-manage-packs').addEventListener('click', () => stickerStudio.open('packs'));
  document.getElementById('btn-tray-create-sticker').addEventListener('click', () => stickerStudio.open('single'));
  document.getElementById('btn-quick-note').addEventListener('click', () => {
    drawer.open('notes');
    drawer.openNoteModal(null);
  });

  const pillBtn = document.getElementById('btn-identity-pill');
  const idMenu = document.getElementById('identity-menu');
  pillBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    idMenu.classList.toggle('hidden');
  });
  document.addEventListener('click', () => idMenu.classList.add('hidden'));

  document.getElementById('btn-ann-expand').addEventListener('click', () => {
    document.getElementById('announcement-bar').classList.toggle('expanded');
  });
  document.getElementById('btn-ann-close').addEventListener('click', () => {
    state.announcementHidden = true;
    renderAnnouncement();
  });

  const feed = document.getElementById('chat-feed');
  feed.addEventListener('scroll', () => {
    const btn = document.getElementById('btn-scroll-bottom');
    if (isNearBottom(feed)) {
      btn.classList.add('hidden');
      btn.textContent = '↓ 最新訊息';
    } else {
      btn.classList.remove('hidden');
    }
  });
  document.getElementById('btn-scroll-bottom').addEventListener('click', () => scrollToBottom(false));

  // Feed delegated clicks
  feed.addEventListener('click', async (e) => {
    const copyCodeBtn = e.target.closest('[data-copy-code]');
    if (copyCodeBtn) {
      const codeEl = copyCodeBtn.closest('.md-code-block')?.querySelector('code');
      if (codeEl) {
        navigator.clipboard?.writeText(codeEl.textContent || '').then(() => showToast('已複製程式碼')).catch(() => {});
      }
      return;
    }

    const copyAiBtn = e.target.closest('[data-copy-ai-msg]');
    if (copyAiBtn) {
      const t = getActiveAiThread();
      const m = t?.messages.find((x) => x.id === copyAiBtn.dataset.copyAiMsg);
      if (m?.text) navigator.clipboard?.writeText(m.text).then(() => showToast('已複製 AI 回覆')).catch(() => {});
      return;
    }

    const forwardAiBtn = e.target.closest('[data-forward-ai-msg]');
    if (forwardAiBtn) {
      const t = getActiveAiThread();
      const m = t?.messages.find((x) => x.id === forwardAiBtn.dataset.forwardAiMsg);
      if (m?.text) {
        await apiJson('/api/messages', {
          method: 'POST',
          body: JSON.stringify({
            senderId: state.currentMemberId,
            type: 'text',
            text: `【Trio AI 討論摘要】\n${m.text}`
          })
        });
        showToast('已轉貼到三人協作區');
      }
      return;
    }

    const openAiPhoto = e.target.closest('[data-open-ai-photo]');
    if (openAiPhoto) {
      openLightbox([{ url: openAiPhoto.dataset.openAiPhoto, name: 'ai-image.png', caption: 'AI 提問附圖' }], 0);
      return;
    }

    const cancelEditBtn = e.target.closest('[data-cancel-inline-edit]');
    if (cancelEditBtn) {
      cancelInlineEdit();
      return;
    }

    const saveEditBtn = e.target.closest('[data-save-inline-edit]');
    if (saveEditBtn) {
      const ta = feed.querySelector('[data-inline-edit-input]');
      if (ta) await commitInlineEdit(saveEditBtn.dataset.saveInlineEdit, ta.value);
      return;
    }

    const copyBtn = e.target.closest('[data-copy-msg]');
    if (copyBtn) {
      const msg = state.messages.find((m) => m.id === copyBtn.dataset.copyMsg);
      if (msg?.text) {
        navigator.clipboard?.writeText(msg.text).then(() => showToast('已複製內容')).catch(() => {});
      }
      return;
    }

    const editBtn = e.target.closest('[data-edit-msg]');
    if (editBtn) {
      startInlineEdit(editBtn.dataset.editMsg);
      return;
    }

    const reactBtn = e.target.closest('[data-react-msg]');
    if (reactBtn) {
      e.stopPropagation();
      await apiJson(`/api/messages/${reactBtn.dataset.reactMsg}/react`, {
        method: 'POST',
        body: JSON.stringify({ memberId: state.currentMemberId, emoji: reactBtn.dataset.emoji })
      });
      return;
    }

    const replyBtn = e.target.closest('[data-reply-msg]');
    if (replyBtn) {
      const msg = state.messages.find((m) => m.id === replyBtn.dataset.replyMsg);
      if (msg) setReply(msg);
      return;
    }

    const unsendBtn = e.target.closest('[data-unsend-msg]');
    if (unsendBtn) {
      if (!confirm('確定要收回這則訊息嗎？')) return;
      try {
        await apiJson(`/api/messages/${unsendBtn.dataset.unsendMsg}/unsend`, {
          method: 'POST',
          body: JSON.stringify({ memberId: state.currentMemberId })
        });
        showToast('已收回訊息');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const pinBtn = e.target.closest('[data-pin-msg]');
    if (pinBtn) {
      const msg = state.messages.find((m) => m.id === pinBtn.dataset.pinMsg);
      if (!msg) return;
      await apiJson('/api/group', {
        method: 'POST',
        body: JSON.stringify({
          announcement: {
            messageId: msg.id,
            text: msg.text,
            authorId: state.currentMemberId,
            updatedAt: new Date().toISOString()
          }
        })
      });
      showToast('已設為頂部備忘公告');
      return;
    }

    const saveAlbBtn = e.target.closest('[data-save-album-msg]');
    if (saveAlbBtn) {
      e.stopPropagation();
      const msg = state.messages.find((m) => m.id === saveAlbBtn.dataset.saveAlbumMsg);
      if (msg?.mediaUrl) {
        drawer.openSaveToAlbumModal({ url: msg.mediaUrl, name: msg.mediaName || 'photo.jpg' });
      }
      return;
    }

    const openPhoto = e.target.closest('[data-open-photo]');
    if (openPhoto) {
      const allPhotos = state.messages.filter((m) => !m.unsent && m.type === 'image' && m.mediaUrl);
      const idx = allPhotos.findIndex((m) => m.id === openPhoto.dataset.openPhoto);
      if (idx >= 0) {
        openLightbox(
          allPhotos.map((m) => ({
            url: m.mediaUrl,
            name: m.mediaName || 'photo.jpg',
            caption: `${getMember(m.senderId)?.name || ''} · ${formatTime(m.createdAt)}`
          })),
          idx
        );
      }
      return;
    }

    const noteCard = e.target.closest('[data-open-note-card]');
    if (noteCard) {
      drawer.open('notes', { highlightNoteId: noteCard.dataset.openNoteCard });
      return;
    }

    const albumCard = e.target.closest('[data-open-album-card]');
    if (albumCard) {
      drawer.open('albums', { albumId: albumCard.dataset.openAlbumCard });
      return;
    }

    const jumpReply = e.target.closest('[data-jump-reply]');
    if (jumpReply) jumpToMessage(jumpReply.dataset.jumpReply);
  });

  // Composer inputs (Mobile: Enter inserts newline, tap Send button to send; Desktop: Enter sends, Shift+Enter newline)
  const msgInput = document.getElementById('message-input');
  const syncInputPlaceholder = () => renderComposerMode();
  syncInputPlaceholder();
  window.addEventListener('resize', syncInputPlaceholder);

  msgInput.addEventListener('input', () => {
    autoResizeTextarea(msgInput);
    notifyTyping(true);
    clearTimeout(typingStopTimer);
    typingStopTimer = setTimeout(() => notifyTyping(false), 2200);
  });

  msgInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      if (isMobileTouchInput()) {
        // On mobile keyboards, Enter always creates a new line (use the Send button to send)
        return;
      }
      e.preventDefault();
      sendCurrentComposer();
    }
  });

  msgInput.addEventListener('paste', (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files = items.filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter(Boolean);
    if (files.length > 0) {
      e.preventDefault();
      addPendingFiles(files);
      showToast(`已貼上 ${files.length} 個附件`);
    }
  });

  document.getElementById('btn-send').addEventListener('click', () => sendCurrentComposer());
  document.getElementById('btn-cancel-reply').addEventListener('click', () => clearReply());
  document.getElementById('btn-clear-attachments').addEventListener('click', () => {
    state.pendingFiles = [];
    renderPendingAttachments();
  });

  document.getElementById('btn-attach-image').addEventListener('click', () => document.getElementById('input-image').click());
  document.getElementById('btn-attach-video').addEventListener('click', () => document.getElementById('input-video').click());

  document.getElementById('input-image').addEventListener('change', (e) => {
    if (e.target.files?.length) addPendingFiles(e.target.files);
    e.target.value = '';
  });
  document.getElementById('input-video').addEventListener('change', (e) => {
    if (e.target.files?.length) addPendingFiles(e.target.files);
    e.target.value = '';
  });
  document.getElementById('input-audio').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    voiceRecorder.cancel();
    const duration = await probeAudioDuration(file);
    await sendVoiceBlob(file, duration, null);
    e.target.value = '';
  });

  document.getElementById('btn-voice-toggle').addEventListener('click', () => {
    const btn = document.getElementById('btn-voice-toggle');
    if (btn.classList.contains('active')) {
      voiceRecorder.cancel();
    } else {
      btn.classList.add('active');
      document.getElementById('sticker-tray').classList.add('hidden');
      document.getElementById('btn-sticker-toggle').classList.remove('active');
      voiceRecorder.start();
    }
  });

  const tray = document.getElementById('sticker-tray');
  const stkToggle = document.getElementById('btn-sticker-toggle');
  stkToggle.addEventListener('click', () => {
    const feedEl = document.getElementById('chat-feed');
    const wasNearBottom = isNearBottom(feedEl);
    const willOpen = tray.classList.contains('hidden');
    tray.classList.toggle('hidden', !willOpen);
    stkToggle.classList.toggle('active', willOpen);
    if (willOpen) {
      renderStickerTray();
      if (wasNearBottom) requestAnimationFrame(() => scrollToBottom(true));
    }
  });
  document.getElementById('btn-close-tray').addEventListener('click', () => {
    tray.classList.add('hidden');
    stkToggle.classList.remove('active');
  });

  const feedWrap = document.getElementById('chat-feed-wrap');
  const dropOverlay = document.getElementById('drop-overlay');
  let dragDepth = 0;
  feedWrap.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    dropOverlay.classList.remove('hidden');
  });
  feedWrap.addEventListener('dragover', (e) => e.preventDefault());
  feedWrap.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.add('hidden');
  });
  feedWrap.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.add('hidden');
    if (e.dataTransfer?.files?.length) addPendingFiles(e.dataTransfer.files);
  });

  document.getElementById('btn-lightbox-close').addEventListener('click', () => {
    document.getElementById('lightbox-modal').classList.add('hidden');
  });
  document.getElementById('btn-lightbox-prev').addEventListener('click', () => {
    state.lightboxIndex = (state.lightboxIndex - 1 + state.lightboxItems.length) % state.lightboxItems.length;
    updateLightboxView();
  });
  document.getElementById('btn-lightbox-next').addEventListener('click', () => {
    state.lightboxIndex = (state.lightboxIndex + 1) % state.lightboxItems.length;
    updateLightboxView();
  });
  document.getElementById('btn-lightbox-save-album').addEventListener('click', () => {
    const item = state.lightboxItems[state.lightboxIndex];
    if (item) {
      document.getElementById('lightbox-modal').classList.add('hidden');
      drawer.openSaveToAlbumModal({ url: item.url, name: item.name || 'photo.jpg' });
    }
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.closeModal).classList.add('hidden');
    });
  });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      drawer.open('search');
      return;
    }
    const lb = document.getElementById('lightbox-modal');
    if (!lb.classList.contains('hidden')) {
      if (e.key === 'Escape') lb.classList.add('hidden');
      else if (e.key === 'ArrowLeft') document.getElementById('btn-lightbox-prev').click();
      else if (e.key === 'ArrowRight') document.getElementById('btn-lightbox-next').click();
    }
  });

  window.addEventListener('focus', () => markAllRead());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') markAllRead();
  });
}

init();
