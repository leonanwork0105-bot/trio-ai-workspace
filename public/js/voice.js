// Live Voice Recorder (MediaRecorder + Web Audio waveform) + Custom Voice Player

import { formatDuration, showToast } from './api.js';
import { iconSvg } from './icons.js';

export class VoiceRecorderController {
  constructor({ onSendBlob, onClose }) {
    this.onSendBlob = onSendBlob;
    this.onClose = onClose;

    this.mediaRecorder = null;
    this.stream = null;
    this.audioCtx = null;
    this.analyser = null;
    this.chunks = [];
    this.waveformSamples = [];
    this.rafId = null;
    this.timerId = null;
    this.elapsedMs = 0;
    this.lastTick = 0;
    this.isPaused = false;
    this.isRecording = false;
    this.shouldSend = false;

    this.rowEl = document.getElementById('voice-recorder-row');
    this.inputRowEl = document.getElementById('composer-input-row');
    this.timerEl = document.getElementById('voice-timer');
    this.dotEl = document.getElementById('voice-rec-dot');
    this.statusEl = document.getElementById('voice-status-text');
    this.canvas = document.getElementById('voice-wave-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.pauseBtn = document.getElementById('btn-voice-pause');
    this.sendBtn = document.getElementById('btn-voice-send');
    this.cancelBtn = document.getElementById('btn-voice-cancel');
    this.uploadBtn = document.getElementById('btn-voice-upload');
    this.audioFileInput = document.getElementById('input-audio');

    this.bindEvents();
  }

  bindEvents() {
    this.cancelBtn.addEventListener('click', () => this.cancel());
    this.pauseBtn.addEventListener('click', () => this.togglePause());
    this.sendBtn.addEventListener('click', () => this.finishAndSend());
    this.uploadBtn.addEventListener('click', () => this.audioFileInput.click());
  }

  async start() {
    this.inputRowEl.classList.add('hidden');
    this.rowEl.classList.remove('hidden');
    this.elapsedMs = 0;
    this.chunks = [];
    this.waveformSamples = [];
    this.isPaused = false;
    this.shouldSend = false;
    this.timerEl.textContent = '00:00';
    this.dotEl.classList.remove('paused');
    this.pauseBtn.innerHTML = iconSvg('pause', 16);
    this.sendBtn.disabled = false;
    this.pauseBtn.disabled = false;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.statusEl.textContent = '無法直接錄音，請改用「上傳語音檔」';
      this.dotEl.classList.add('paused');
      this.sendBtn.disabled = true;
      this.pauseBtn.disabled = true;
      this.drawIdleWave();
      return;
    }

    try {
      this.statusEl.textContent = '取得麥克風權限中...';
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      const mimeType = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4'
      ].find((m) => MediaRecorder.isTypeSupported(m)) || '';

      this.mediaRecorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this.chunks.push(e.data);
      };
      this.mediaRecorder.onstop = async () => {
        const sendNow = this.shouldSend;
        const durationSec = Math.max(1, Math.round(this.elapsedMs / 1000));
        const finalType = this.mediaRecorder?.mimeType || 'audio/webm';
        const blob = new Blob(this.chunks, { type: finalType });
        const wave = this.compressWaveform(this.waveformSamples, 28);
        this.cleanup();
        if (sendNow && blob.size > 0) {
          await this.onSendBlob(blob, durationSec, wave);
        }
      };

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.audioCtx = new AudioCtx();
        const src = this.audioCtx.createMediaStreamSource(this.stream);
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 128;
        src.connect(this.analyser);
      }

      this.mediaRecorder.start(200);
      this.isRecording = true;
      this.lastTick = performance.now();
      this.statusEl.textContent = '錄音中...';

      this.timerId = setInterval(() => {
        if (!this.isPaused && this.isRecording) {
          const now = performance.now();
          this.elapsedMs += now - this.lastTick;
          this.lastTick = now;
          const totalSec = Math.floor(this.elapsedMs / 1000);
          const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
          const ss = String(totalSec % 60).padStart(2, '0');
          this.timerEl.textContent = `${mm}:${ss}`;
          if (totalSec >= 180) {
            showToast('單則語音上限為 3 分鐘，已自動送出');
            this.finishAndSend();
          }
        } else {
          this.lastTick = performance.now();
        }
      }, 200);

      this.drawLiveWave();
    } catch (_) {
      this.statusEl.textContent = '無法使用麥克風，可改用「上傳語音檔」';
      this.dotEl.classList.add('paused');
      this.sendBtn.disabled = true;
      this.pauseBtn.disabled = true;
      this.drawIdleWave();
      showToast('麥克風無法啟用，可改用上傳語音檔');
    }
  }

  togglePause() {
    if (!this.mediaRecorder || !this.isRecording) return;
    if (this.isPaused) {
      this.mediaRecorder.resume();
      this.isPaused = false;
      this.lastTick = performance.now();
      this.pauseBtn.innerHTML = iconSvg('pause', 16);
      this.dotEl.classList.remove('paused');
      this.statusEl.textContent = '錄音中...';
    } else {
      this.mediaRecorder.pause();
      this.isPaused = true;
      this.pauseBtn.innerHTML = iconSvg('play', 16);
      this.dotEl.classList.add('paused');
      this.statusEl.textContent = '已暫停';
    }
  }

  finishAndSend() {
    if (!this.mediaRecorder || !this.isRecording) {
      this.cancel();
      return;
    }
    if (this.elapsedMs < 400) {
      showToast('錄音時間過短');
      return;
    }
    this.shouldSend = true;
    this.isRecording = false;
    this.mediaRecorder.stop();
  }

  cancel() {
    this.shouldSend = false;
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    } else {
      this.cleanup();
    }
  }

  cleanup() {
    this.isRecording = false;
    if (this.timerId) clearInterval(this.timerId);
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.timerId = null;
    this.rafId = null;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.mediaRecorder = null;
    this.rowEl.classList.add('hidden');
    this.inputRowEl.classList.remove('hidden');
    if (this.onClose) this.onClose();
  }

  drawIdleWave() {
    const { width, height } = this.canvas;
    this.ctx.clearRect(0, 0, width, height);
    this.ctx.fillStyle = '#FCA5A5';
    for (let x = 4; x < width; x += 8) {
      this.ctx.fillRect(x, height / 2 - 2, 4, 4);
    }
  }

  drawLiveWave() {
    if (!this.isRecording) return;
    const { width, height } = this.canvas;
    this.ctx.clearRect(0, 0, width, height);

    let level = 0.15;
    if (this.analyser && !this.isPaused) {
      const data = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      level = Math.min(1, Math.max(0.12, (sum / data.length) / 95));
      this.waveformSamples.push(level);
    }

    const bars = 32;
    const recent = this.waveformSamples.slice(-bars);
    const barW = 4;
    const gap = 3;
    const startX = Math.max(0, width - recent.length * (barW + gap));

    this.ctx.fillStyle = this.isPaused ? '#D97706' : '#DC2626';
    recent.forEach((v, idx) => {
      const h = Math.max(4, Math.round(v * (height - 4)));
      const x = startX + idx * (barW + gap);
      const y = (height - h) / 2;
      this.ctx.beginPath();
      this.ctx.roundRect(x, y, barW, h, 2);
      this.ctx.fill();
    });

    this.rafId = requestAnimationFrame(() => this.drawLiveWave());
  }

  compressWaveform(samples, targetCount = 28) {
    if (!samples || samples.length === 0) {
      return Array.from({ length: targetCount }, (_, i) => Number((0.25 + 0.55 * Math.abs(Math.sin(i * 0.7))).toFixed(2)));
    }
    const out = [];
    const step = samples.length / targetCount;
    for (let i = 0; i < targetCount; i++) {
      const start = Math.floor(i * step);
      const end = Math.max(start + 1, Math.floor((i + 1) * step));
      let sum = 0;
      for (let j = start; j < end && j < samples.length; j++) sum += samples[j];
      const avg = sum / Math.max(1, end - start);
      out.push(Number(Math.min(1, Math.max(0.15, avg)).toFixed(2)));
    }
    return out;
  }
}

let activeAudio = null;
let activePlayerEl = null;

export function createVoiceBubbleHtml(msg) {
  const wave = Array.isArray(msg.waveform) && msg.waveform.length > 0
    ? msg.waveform
    : [0.3, 0.5, 0.8, 0.6, 0.9, 0.4, 0.7, 0.55, 0.85, 0.6, 0.4, 0.75, 0.9, 0.5, 0.65, 0.8, 0.45, 0.6, 0.7, 0.4, 0.55, 0.35];
  const barsHtml = wave.map((v, i) => {
    const h = Math.max(4, Math.round(v * 22));
    return `<span class="voice-bar" data-idx="${i}" style="height:${h}px"></span>`;
  }).join('');

  return `
    <div class="voice-player" data-audio-url="${msg.mediaUrl}" data-duration="${msg.duration || 0}">
      <button class="voice-play-btn" type="button" title="播放語音">${iconSvg('play', 14)}</button>
      <div class="voice-track-col">
        <div class="voice-bars" title="點擊波形調整進度">${barsHtml}</div>
        <div class="voice-meta-row">
          <span class="voice-time-text">${formatDuration(msg.duration || 0)}</span>
          <button class="voice-speed-btn" type="button" title="切換播放速度">1x</button>
        </div>
      </div>
    </div>
  `;
}

export function bindVoicePlayerEvents(rootEl) {
  rootEl.addEventListener('click', (e) => {
    const playBtn = e.target.closest('.voice-play-btn');
    const speedBtn = e.target.closest('.voice-speed-btn');
    const barsEl = e.target.closest('.voice-bars');
    const playerEl = e.target.closest('.voice-player');
    if (!playerEl) return;

    if (speedBtn) {
      e.stopPropagation();
      const speeds = [1, 1.5, 2];
      const cur = Number(playerEl.dataset.speed || 1);
      const next = speeds[(speeds.indexOf(cur) + 1) % speeds.length];
      playerEl.dataset.speed = String(next);
      speedBtn.textContent = `${next}x`;
      if (activePlayerEl === playerEl && activeAudio) activeAudio.playbackRate = next;
      return;
    }

    if (barsEl) {
      e.stopPropagation();
      const rect = barsEl.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      if (activePlayerEl === playerEl && activeAudio && isFinite(activeAudio.duration)) {
        activeAudio.currentTime = ratio * activeAudio.duration;
        updatePlayerUi(playerEl, activeAudio);
      } else {
        startVoicePlayback(playerEl, ratio);
      }
      return;
    }

    if (playBtn) {
      e.stopPropagation();
      if (activePlayerEl === playerEl && activeAudio) {
        if (activeAudio.paused) {
          activeAudio.play().catch(() => {});
          playBtn.innerHTML = iconSvg('pause', 14);
        } else {
          activeAudio.pause();
          playBtn.innerHTML = iconSvg('play', 14);
        }
      } else {
        startVoicePlayback(playerEl, 0);
      }
    }
  });
}

function stopActiveVoice() {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  if (activePlayerEl) {
    const btn = activePlayerEl.querySelector('.voice-play-btn');
    if (btn) btn.innerHTML = iconSvg('play', 14);
    activePlayerEl.querySelectorAll('.voice-bar').forEach((b) => b.classList.remove('played'));
    const dur = Number(activePlayerEl.dataset.duration || 0);
    const tEl = activePlayerEl.querySelector('.voice-time-text');
    if (tEl && dur) tEl.textContent = formatDuration(dur);
    activePlayerEl = null;
  }
}

function updatePlayerUi(playerEl, audio) {
  const dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Number(playerEl.dataset.duration || 1);
  const ratio = Math.min(1, audio.currentTime / dur);
  const bars = playerEl.querySelectorAll('.voice-bar');
  const playedCount = Math.round(ratio * bars.length);
  bars.forEach((b, i) => b.classList.toggle('played', i < playedCount));
  const tEl = playerEl.querySelector('.voice-time-text');
  if (tEl) tEl.textContent = `${formatDuration(audio.currentTime)} / ${formatDuration(dur)}`;
}

function startVoicePlayback(playerEl, seekRatio = 0) {
  stopActiveVoice();
  const url = playerEl.dataset.audioUrl;
  if (!url) return;

  const audio = new Audio(url);
  audio.playbackRate = Number(playerEl.dataset.speed || 1);
  activeAudio = audio;
  activePlayerEl = playerEl;

  const playBtn = playerEl.querySelector('.voice-play-btn');
  if (playBtn) playBtn.innerHTML = iconSvg('pause', 14);

  audio.addEventListener('loadedmetadata', () => {
    if (seekRatio > 0 && isFinite(audio.duration)) audio.currentTime = seekRatio * audio.duration;
    updatePlayerUi(playerEl, audio);
  });
  audio.addEventListener('timeupdate', () => {
    if (activePlayerEl === playerEl) updatePlayerUi(playerEl, audio);
  });
  audio.addEventListener('ended', () => stopActiveVoice());
  audio.addEventListener('error', () => {
    showToast('無法播放此語音訊息');
    stopActiveVoice();
  });

  audio.play().catch(() => {
    showToast('請再點一次播放語音');
    stopActiveVoice();
  });
}
