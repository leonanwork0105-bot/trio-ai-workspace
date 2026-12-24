'use strict';

const fs = require('fs');
const path = require('path');

// Apps Script POST practical limit (~35MB raw binary -> ~47MB base64 JSON)
const MAX_DRIVE_SYNC_BYTES = 35 * 1024 * 1024;

class GoogleDriveSync {
  constructor({ bridgeUrl, bridgeToken, uploadsDir }) {
    this.bridgeUrl = String(bridgeUrl || '').trim();
    this.bridgeToken = String(bridgeToken || '').trim();
    this.uploadsDir = uploadsDir;
    this.enabled = Boolean(this.bridgeUrl && this.bridgeToken);

    this.connected = false;
    this.folderUrl = null;
    this.lastSyncAt = null;
    this.lastError = null;

    this.dbSyncTimer = null;
    this.pendingDbJson = null;
    this.dbSyncInFlight = null;
    this.restoreInFlight = new Map(); // filename -> Promise<boolean>
  }

  getStatus() {
    return {
      provider: this.enabled ? 'gdrive' : 'local',
      enabled: this.enabled,
      connected: this.connected,
      folderUrl: this.folderUrl,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError
    };
  }

  async callBridge(payload, timeoutMs = 45000) {
    if (!this.enabled) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(this.bridgeUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ token: this.bridgeToken, ...payload }),
        signal: controller.signal
      });
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (_) {
        throw new Error(`Google 雲端橋接回應格式異常 (HTTP ${res.status})`);
      }
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `Google 雲端同步失敗 (${res.status})`);
      }
      this.connected = true;
      this.lastError = null;
      return data;
    } catch (err) {
      this.lastError = err.message || String(err);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async hydrateDbOnStartup(dbPath) {
    if (!this.enabled) return false;
    try {
      const ping = await this.callBridge({ action: 'ping' }, 20000);
      if (ping?.folderUrl) this.folderUrl = ping.folderUrl;

      const res = await this.callBridge({ action: 'get_db' }, 30000);
      if (res && res.found && typeof res.content === 'string' && res.content.trim()) {
        // Validate JSON before overwriting local file
        JSON.parse(res.content);
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
        fs.writeFileSync(dbPath, res.content, 'utf8');
        this.lastSyncAt = new Date().toISOString();
        console.log('[GoogleDrive] 已從 Google 雲端硬碟載入最新資料庫 db.json');
        return true;
      }
      console.log('[GoogleDrive] 雲端尚無 db.json，將於首次啟動後自動上傳');
      return false;
    } catch (err) {
      console.error('[GoogleDrive] 啟動載入失敗（暫以本機資料啟動）:', err.message);
      return false;
    }
  }

  scheduleDbSync(dbObj, immediate = false) {
    if (!this.enabled) return Promise.resolve();
    this.pendingDbJson = JSON.stringify(dbObj, null, 2);
    if (this.dbSyncTimer) {
      clearTimeout(this.dbSyncTimer);
      this.dbSyncTimer = null;
    }
    if (immediate) {
      return this.flushDbSync();
    }
    this.dbSyncTimer = setTimeout(() => {
      this.dbSyncTimer = null;
      this.flushDbSync().catch(() => {});
    }, 1200);
    return Promise.resolve();
  }

  async flushDbSync() {
    if (!this.enabled) return;
    if (this.dbSyncTimer) {
      clearTimeout(this.dbSyncTimer);
      this.dbSyncTimer = null;
    }
    if (this.dbSyncInFlight) {
      await this.dbSyncInFlight;
    }
    if (!this.pendingDbJson) return;

    const snapshot = this.pendingDbJson;
    this.pendingDbJson = null;

    this.dbSyncInFlight = (async () => {
      try {
        await this.callBridge({ action: 'save_db', content: snapshot }, 30000);
        this.lastSyncAt = new Date().toISOString();
      } catch (err) {
        console.error('[GoogleDrive] db.json 同步失敗:', err.message);
        // Re-queue if nothing newer arrived
        if (!this.pendingDbJson) this.pendingDbJson = snapshot;
      } finally {
        this.dbSyncInFlight = null;
        if (this.pendingDbJson) {
          this.scheduleDbSync(JSON.parse(this.pendingDbJson), false);
        }
      }
    })();

    return this.dbSyncInFlight;
  }

  async uploadFileFromDisk(fullPath, filename, mimeType) {
    if (!this.enabled) return;
    try {
      const stat = fs.statSync(fullPath);
      if (stat.size > MAX_DRIVE_SYNC_BYTES) {
        console.warn(`[GoogleDrive] 檔案 ${filename} (${stat.size} bytes) 超過 35MB 橋接同步上限，僅保留於本機快取`);
        return;
      }
      const buf = fs.readFileSync(fullPath);
      await this.callBridge(
        {
          action: 'upload_file',
          filename,
          mimeType: mimeType || 'application/octet-stream',
          base64: buf.toString('base64')
        },
        60000
      );
      this.lastSyncAt = new Date().toISOString();
    } catch (err) {
      console.error(`[GoogleDrive] 上傳檔案 ${filename} 失敗:`, err.message);
    }
  }

  async restoreFileToDisk(filename) {
    if (!this.enabled) return false;
    const safeName = path.basename(filename);
    const targetPath = path.join(this.uploadsDir, safeName);
    if (fs.existsSync(targetPath)) return true;

    if (this.restoreInFlight.has(safeName)) {
      return this.restoreInFlight.get(safeName);
    }

    const promise = (async () => {
      try {
        const res = await this.callBridge({ action: 'get_file', filename: safeName }, 45000);
        if (!res || !res.found || !res.base64) return false;
        const buf = Buffer.from(res.base64, 'base64');
        fs.mkdirSync(this.uploadsDir, { recursive: true });
        const tmp = `${targetPath}.tmp_${Date.now()}`;
        fs.writeFileSync(tmp, buf);
        fs.renameSync(tmp, targetPath);
        return true;
      } catch (err) {
        console.error(`[GoogleDrive] 還原檔案 ${safeName} 失敗:`, err.message);
        return false;
      } finally {
        this.restoreInFlight.delete(safeName);
      }
    })();

    this.restoreInFlight.set(safeName, promise);
    return promise;
  }
}

module.exports = { GoogleDriveSync };
