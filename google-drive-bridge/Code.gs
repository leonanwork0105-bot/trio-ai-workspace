/**
 * Trio AI Workspace — Google 雲端硬碟同步橋接腳本 (Google Apps Script)
 *
 * 使用步驟（約 1 分鐘）：
 * 1. 開啟 https://script.google.com/ -> 點「新專案」
 * 2. 將本檔案全部程式碼貼上覆蓋原本內容
 * 3. 修改下方 BRIDGE_TOKEN 為你自己設定的密鑰（建議至少 12 字元亂數）
 * 4. 點右上角「部署」->「新增部署作業」-> 類型選「網頁應用程式」
 *    - 執行身分：我 (你的 Google 帳號)
 *    - 誰可以存取：所有人 (放心，程式內會嚴格驗證 BRIDGE_TOKEN)
 * 5. 完成授權後，複製「網頁應用程式網址」，連同 BRIDGE_TOKEN 填入 Render 環境變數即可！
 */

const FOLDER_NAME = 'Trio AI Workspace';
const UPLOADS_SUBFOLDER = 'uploads';
const DB_FILENAME = 'db.json';

// ⚠️ 請改成你自己的密鑰，並與 Render 環境變數 GDRIVE_BRIDGE_TOKEN 設為相同值
const BRIDGE_TOKEN = 'CHANGE_ME_TO_YOUR_SECRET_TOKEN';

function getOrCreateRootFolder() {
  const iter = DriveApp.getFoldersByName(FOLDER_NAME);
  if (iter.hasNext()) return iter.next();
  return DriveApp.createFolder(FOLDER_NAME);
}

function getOrCreateUploadsFolder(root) {
  const iter = root.getFoldersByName(UPLOADS_SUBFOLDER);
  if (iter.hasNext()) return iter.next();
  return root.createFolder(UPLOADS_SUBFOLDER);
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse({
    ok: true,
    service: 'Trio AI Workspace Google Drive Bridge',
    configured: BRIDGE_TOKEN !== 'CHANGE_ME_TO_YOUR_SECRET_TOKEN'
  });
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const req = JSON.parse(raw);

    if (!BRIDGE_TOKEN || BRIDGE_TOKEN === 'CHANGE_ME_TO_YOUR_SECRET_TOKEN') {
      return jsonResponse({ ok: false, error: 'BRIDGE_TOKEN 尚未修改，請先在 Code.gs 設定密鑰' });
    }
    if (String(req.token || '') !== BRIDGE_TOKEN) {
      return jsonResponse({ ok: false, error: 'Unauthorized: invalid token' });
    }

    const action = String(req.action || '');
    const root = getOrCreateRootFolder();

    if (action === 'ping') {
      return jsonResponse({
        ok: true,
        folderName: root.getName(),
        folderId: root.getId(),
        folderUrl: root.getUrl()
      });
    }

    if (action === 'get_db') {
      const files = root.getFilesByName(DB_FILENAME);
      if (!files.hasNext()) {
        return jsonResponse({ ok: true, found: false });
      }
      const file = files.next();
      return jsonResponse({
        ok: true,
        found: true,
        content: file.getBlob().getDataAsString('UTF-8'),
        updatedAt: file.getLastUpdated().toISOString()
      });
    }

    if (action === 'save_db') {
      const content = String(req.content || '');
      const files = root.getFilesByName(DB_FILENAME);
      if (files.hasNext()) {
        const file = files.next();
        file.setContent(content);
        return jsonResponse({ ok: true, fileId: file.getId(), updated: true });
      } else {
        const created = root.createFile(DB_FILENAME, content, MimeType.PLAIN_TEXT);
        return jsonResponse({ ok: true, fileId: created.getId(), created: true });
      }
    }

    if (action === 'upload_file') {
      const filename = String(req.filename || '').replace(/[\/\\]/g, '');
      const mimeType = String(req.mimeType || 'application/octet-stream');
      const base64 = String(req.base64 || '');
      if (!filename || !base64) {
        return jsonResponse({ ok: false, error: 'Missing filename or base64 data' });
      }
      const uploads = getOrCreateUploadsFolder(root);
      const bytes = Utilities.base64Decode(base64);
      const blob = Utilities.newBlob(bytes, mimeType, filename);

      // Remove old duplicate with same name if any
      const existing = uploads.getFilesByName(filename);
      while (existing.hasNext()) {
        existing.next().setTrashed(true);
      }
      const file = uploads.createFile(blob);
      return jsonResponse({ ok: true, fileId: file.getId(), filename });
    }

    if (action === 'get_file') {
      const filename = String(req.filename || '').replace(/[\/\\]/g, '');
      if (!filename) return jsonResponse({ ok: false, error: 'Missing filename' });
      const uploads = getOrCreateUploadsFolder(root);
      const files = uploads.getFilesByName(filename);
      if (!files.hasNext()) {
        return jsonResponse({ ok: true, found: false });
      }
      const file = files.next();
      const blob = file.getBlob();
      return jsonResponse({
        ok: true,
        found: true,
        filename,
        mimeType: blob.getContentType(),
        base64: Utilities.base64Encode(blob.getBytes())
      });
    }

    return jsonResponse({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
