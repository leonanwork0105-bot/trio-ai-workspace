// Minimalist, tasteful built-in vector sticker pack + Emoji catalog + pack sticker URL resolver

function makeCleanSticker({ bg, stroke, title, sub = '', faceType = 'happy' }) {
  const faces = {
    happy: '<circle cx="96" cy="96" r="5" fill="#1E293B"/><circle cx="144" cy="96" r="5" fill="#1E293B"/><path d="M100 118 Q120 136 140 118" fill="none" stroke="#1E293B" stroke-width="5" stroke-linecap="round"/>',
    wink: '<circle cx="96" cy="96" r="5" fill="#1E293B"/><path d="M136 96 Q144 90 152 96" fill="none" stroke="#1E293B" stroke-width="4.5" stroke-linecap="round"/><path d="M102 118 Q120 132 138 118" fill="none" stroke="#1E293B" stroke-width="5" stroke-linecap="round"/>',
    calm: '<path d="M88 98 Q96 91 104 98" fill="none" stroke="#1E293B" stroke-width="4.5" stroke-linecap="round"/><path d="M136 98 Q144 91 152 98" fill="none" stroke="#1E293B" stroke-width="4.5" stroke-linecap="round"/><path d="M106 120 Q120 128 134 120" fill="none" stroke="#1E293B" stroke-width="4.5" stroke-linecap="round"/>',
    surprised: '<circle cx="96" cy="96" r="5.5" fill="#1E293B"/><circle cx="144" cy="96" r="5.5" fill="#1E293B"/><circle cx="120" cy="122" r="9" fill="none" stroke="#1E293B" stroke-width="4.5"/>',
    laugh: '<path d="M88 94 L104 100 L88 106" fill="none" stroke="#1E293B" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M152 94 L136 100 L152 106" fill="none" stroke="#1E293B" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M98 118 Q120 142 142 118 Z" fill="#1E293B"/>',
    sleep: '<path d="M88 100 Q96 106 104 100" fill="none" stroke="#1E293B" stroke-width="4.5" stroke-linecap="round"/><path d="M136 100 Q144 106 152 100" fill="none" stroke="#1E293B" stroke-width="4.5" stroke-linecap="round"/><line x1="112" y1="122" x2="128" y2="122" stroke="#1E293B" stroke-width="4.5" stroke-linecap="round"/>'
  };

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240">
  <defs>
    <filter id="s" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#0f172a" flood-opacity="0.12"/>
    </filter>
  </defs>
  <g filter="url(#s)">
    <rect x="24" y="20" width="192" height="192" rx="44" fill="#FFFFFF"/>
    <rect x="32" y="28" width="176" height="176" rx="38" fill="${bg}"/>
    <circle cx="120" cy="104" r="52" fill="#FFFFFF" stroke="${stroke}" stroke-width="4"/>
    <circle cx="82" cy="112" r="7" fill="${stroke}" opacity="0.22"/>
    <circle cx="158" cy="112" r="7" fill="${stroke}" opacity="0.22"/>
    ${faces[faceType] || faces.happy}
    <rect x="38" y="164" width="164" height="38" rx="19" fill="${stroke}"/>
    <text x="120" y="189" font-family="'Noto Sans TC','Microsoft JhengHei',sans-serif" font-size="20" font-weight="800" fill="#FFFFFF" text-anchor="middle">${title}</text>
    ${sub ? `<text x="180" y="64" font-family="sans-serif" font-size="16" font-weight="800" fill="${stroke}" text-anchor="middle">${sub}</text>` : ''}
  </g>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const BUILTIN_PACK_ICON = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="12" fill="#E6F4F1"/><circle cx="24" cy="24" r="14" fill="#FFFFFF" stroke="#0D9488" stroke-width="2.6"/><circle cx="19" cy="22" r="1.8" fill="#1E293B"/><circle cx="29" cy="22" r="1.8" fill="#1E293B"/><path d="M19 28 Q24 32 29 28" fill="none" stroke="#1E293B" stroke-width="2.4" stroke-linecap="round"/></svg>`
)}`;

export const BUILTIN_STICKERS = [
  { id: 'builtin_morning', name: '早安', url: makeCleanSticker({ bg: '#FEF9E7', stroke: '#D97706', title: '早安', faceType: 'happy' }) },
  { id: 'builtin_ok', name: 'OK 沒問題', url: makeCleanSticker({ bg: '#E6F4F1', stroke: '#0D9488', title: 'OK 沒問題', faceType: 'wink' }) },
  { id: 'builtin_awesome', name: '太讚了', url: makeCleanSticker({ bg: '#EFF6FF', stroke: '#2563EB', title: '太讚了', faceType: 'happy', sub: '+1' }) },
  { id: 'builtin_haha', name: '哈哈笑死', url: makeCleanSticker({ bg: '#FDF2F8', stroke: '#DB2777', title: '哈哈笑死', faceType: 'laugh' }) },
  { id: 'builtin_thanks', name: '謝謝你', url: makeCleanSticker({ bg: '#FFF1F2', stroke: '#E11D48', title: '謝謝你', faceType: 'calm' }) },
  { id: 'builtin_hungry', name: '肚子餓了', url: makeCleanSticker({ bg: '#FFF7ED', stroke: '#EA580C', title: '肚子餓了', faceType: 'surprised' }) },
  { id: 'builtin_cheer', name: '加油', url: makeCleanSticker({ bg: '#F0FDF4', stroke: '#16A34A', title: '加油！', faceType: 'wink' }) },
  { id: 'builtin_otw', name: '馬上到', url: makeCleanSticker({ bg: '#F0F9FF', stroke: '#0284C7', title: '馬上就到', faceType: 'happy' }) },
  { id: 'builtin_shock', name: '真的假的', url: makeCleanSticker({ bg: '#F5F3FF', stroke: '#7C3AED', title: '真的假的', faceType: 'surprised', sub: '?!' }) },
  { id: 'builtin_tired', name: '辛苦了', url: makeCleanSticker({ bg: '#F8FAFC', stroke: '#475569', title: '辛苦了', faceType: 'calm' }) },
  { id: 'builtin_roger', name: '收到', url: makeCleanSticker({ bg: '#ECFDF5', stroke: '#059669', title: '收到！', faceType: 'wink' }) },
  { id: 'builtin_night', name: '晚安', url: makeCleanSticker({ bg: '#EEF2FF', stroke: '#4F46E5', title: '晚安', faceType: 'sleep', sub: 'Zzz' }) }
];

export const COMMON_EMOJIS = [
  '😀', '😂', '🤣', '😊', '😍', '🥰', '😘', '😋', '😎', '🤩',
  '🥳', '🤔', '😮', '😱', '😭', '😤', '🥺', '😴', '🤯', '🫡',
  '👍', '👎', '👌', '✌️', '🙏', '👏', '🙌', '💪', '❤️', '🧡',
  '💛', '💚', '💙', '💜', '✨', '🔥', '🎉', '💯', '⭐', '☕'
];

export function resolveStickerUrl(stickerObj, stickerPacks = []) {
  if (!stickerObj) return '';
  if (stickerObj.url) return stickerObj.url;
  const builtIn = BUILTIN_STICKERS.find((s) => s.id === stickerObj.id);
  if (builtIn) return builtIn.url;
  for (const pack of stickerPacks || []) {
    const found = (pack.stickers || []).find((s) => s.id === stickerObj.id);
    if (found) return found.url;
  }
  return '';
}
