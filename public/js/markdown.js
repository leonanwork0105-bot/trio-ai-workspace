// Lightweight, XSS-safe Markdown renderer for AI assistant responses

import { escapeHtml } from './api.js';

function formatInline(raw) {
  let s = escapeHtml(raw);
  // Inline code
  s = s.replace(/`([^`]+)`/g, '<code class="md-inline-code">$1</code>');
  // Bold
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic
  s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
  // Links
  s = s.replace(/(https?:\/\/[^\s<)]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
  return s;
}

export function renderMarkdown(text) {
  const src = String(text || '').replace(/\r\n/g, '\n');
  const blocks = [];
  let codeFenceRe = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let lastIdx = 0;
  let m;

  while ((m = codeFenceRe.exec(src)) !== null) {
    if (m.index > lastIdx) {
      blocks.push({ type: 'text', content: src.slice(lastIdx, m.index) });
    }
    blocks.push({ type: 'code', lang: m[1] || 'text', content: m[2].replace(/\n$/, '') });
    lastIdx = codeFenceRe.lastIndex;
  }
  if (lastIdx < src.length) {
    blocks.push({ type: 'text', content: src.slice(lastIdx) });
  }

  return blocks.map((b) => {
    if (b.type === 'code') {
      return `
        <div class="md-code-block">
          <div class="md-code-head">
            <span>${escapeHtml(b.lang)}</span>
            <button type="button" class="md-code-copy" data-copy-code>複製</button>
          </div>
          <pre><code>${escapeHtml(b.content)}</code></pre>
        </div>
      `;
    }

    const lines = b.content.split('\n');
    let out = '';
    let inUl = false;
    let inOl = false;

    const closeLists = () => {
      if (inUl) { out += '</ul>'; inUl = false; }
      if (inOl) { out += '</ol>'; inOl = false; }
    };

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        closeLists();
        continue;
      }
      if (/^###\s+(.+)/.test(trimmed)) {
        closeLists();
        out += `<h4 class="md-h4">${formatInline(trimmed.replace(/^###\s+/, ''))}</h4>`;
      } else if (/^##\s+(.+)/.test(trimmed)) {
        closeLists();
        out += `<h3 class="md-h3">${formatInline(trimmed.replace(/^##\s+/, ''))}</h3>`;
      } else if (/^#\s+(.+)/.test(trimmed)) {
        closeLists();
        out += `<h3 class="md-h3">${formatInline(trimmed.replace(/^#\s+/, ''))}</h3>`;
      } else if (/^>\s?(.+)/.test(trimmed)) {
        closeLists();
        out += `<blockquote class="md-quote">${formatInline(trimmed.replace(/^>\s?/, ''))}</blockquote>`;
      } else if (/^[-*•]\s+(.+)/.test(trimmed)) {
        if (inOl) { out += '</ol>'; inOl = false; }
        if (!inUl) { out += '<ul class="md-list">'; inUl = true; }
        out += `<li>${formatInline(trimmed.replace(/^[-*•]\s+/, ''))}</li>`;
      } else if (/^\d+\.\s+(.+)/.test(trimmed)) {
        if (inUl) { out += '</ul>'; inUl = false; }
        if (!inOl) { out += '<ol class="md-list">'; inOl = true; }
        out += `<li>${formatInline(trimmed.replace(/^\d+\.\s+/, ''))}</li>`;
      } else {
        closeLists();
        out += `<p class="md-p">${formatInline(trimmed)}</p>`;
      }
    }
    closeLists();
    return out;
  }).join('');
}
