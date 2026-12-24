// API client, streaming upload, and utility helpers

export async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `請求失敗 (${res.status})`);
  }
  return data;
}

export function uploadFile(file, prefix = 'media', onProgress = null) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const qs = new URLSearchParams({
      name: file.name || `${prefix}.bin`,
      mime: file.type || 'application/octet-stream',
      prefix
    });
    xhr.open('POST', `/api/upload?${qs.toString()}`);

    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
    }

    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(json);
        } else {
          reject(new Error(json.error || `上傳失敗 (${xhr.status})`));
        }
      } catch (_) {
        reject(new Error('伺服器回應格式錯誤'));
      }
    };
    xhr.onerror = () => reject(new Error('網路連線異常，上傳失敗'));
    xhr.send(file);
  });
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function linkifyText(str) {
  const escaped = escapeHtml(str);
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });
}

export function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const period = h < 12 ? '上午' : '下午';
  const h12 = h % 12 || 12;
  return `${period} ${h12}:${m}`;
}

export function formatDateDivider(iso) {
  const d = new Date(iso);
  const days = ['日', '一', '二', '三', '四', '五', '六'];
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 (${days[d.getDay()]})`;
}

export function formatShortDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatDuration(sec) {
  if (!sec || !isFinite(sec) || sec < 0) return '0:00';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function showToast(message, duration = 2400) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, duration);
}

function getMemberInitial(member) {
  const name = String(member?.name || '?').trim();
  if (!name) return '?';
  // For Chinese 2-char names like 小明/小美/阿傑, last char is distinctive; otherwise first char
  return name.length >= 2 && /[\u4e00-\u9fff]/.test(name) ? name.slice(-1) : name.slice(0, 1).toUpperCase();
}

export function renderAvatarHtml(member, sizeClass = '') {
  if (!member) {
    return `<div class="avatar ${sizeClass}">?</div>`;
  }
  if (member.avatar) {
    return `<div class="avatar ${sizeClass}" style="background:${escapeHtml(member.color)}"><img src="${escapeHtml(member.avatar)}" alt="${escapeHtml(member.name)}"/></div>`;
  }
  const initial = getMemberInitial(member);
  return `<div class="avatar ${sizeClass}" style="background:${escapeHtml(member.color)}">${escapeHtml(initial)}</div>`;
}

export function renderGroupCollageHtml(members) {
  return members.slice(0, 3).map((m) => {
    if (m.avatar) {
      return `<div class="mini-av" style="background:${escapeHtml(m.color)}"><img src="${escapeHtml(m.avatar)}" alt="${escapeHtml(m.name)}"/></div>`;
    }
    return `<div class="mini-av" style="background:${escapeHtml(m.color)}">${escapeHtml(getMemberInitial(m))}</div>`;
  }).join('');
}
