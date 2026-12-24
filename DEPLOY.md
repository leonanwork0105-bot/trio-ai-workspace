# Trio AI Workspace — 雲端部署指南

本專案為零相依套件的純 Node.js 伺服器，支援 **HTTPS 自動相容**、**通關密碼鎖（保護對話與照片/影片/語音/貼圖檔案）** 與 **外掛持久化硬碟（`DATA_DIR`）**。

---

## 推薦部署方案（皆可直接連 GitHub 一鍵上架）

### 方案 A：Zeabur（推薦！繁體中文介面、支援持久化硬碟）
1. 將本專案資料夾推送到你的 **GitHub 私人儲存庫（Private Repo）**。
2. 前往 [zeabur.com](https://zeabur.com/) 用 GitHub 登入，點 **建立專案（New Project）** → **部署新服務（Add Service）** → **Git** → 選擇此儲存庫。
3. **設定持久化硬碟（避免重啟後聊天紀錄與貼圖遺失）**：
   - 點進服務 → **設定（Settings）** → **硬碟（Volumes）** → 新增掛載路徑 `/app/data`。
4. **設定環境變數（Variables）**：
   - `DATA_DIR` = `/app/data`
   - `ACCESS_CODE` = `你自訂的群組密碼`（例如 `trio2026`，建議至少 6 碼）
   - `SESSION_SECRET` = 任意 20 字以上亂數
5. **綁定公開網址**：點 **網路（Networking）** → **產生網域（Generate Domain）**，就會取得一個專屬 `https://xxx.zeabur.app` 網址。
6. 把網址與通關密碼傳給另外兩位朋友即可 24 小時在手機或電腦上使用！

---

### 方案 B：Railway（快速上手、支援持久化 Volume）
1. 將專案推送至 GitHub 私人儲存庫。
2. 前往 [railway.app](https://railway.app/) → **New Project** → **Deploy from GitHub repo**。
3. 在服務中按右鍵或點 **Settings** → **Add Volume**，掛載路徑設為 `/app/data`。
4. 在 **Variables** 新增：
   - `DATA_DIR` = `/app/data`
   - `ACCESS_CODE` = `你的群組密碼`
5. 在 **Settings → Networking** 點 **Generate Domain** 取得公開 `https://` 網址。

---

### 方案 C：Render（完全免費試用，適合先體驗）
1. 將專案推送至 GitHub。
2. 前往 [render.com](https://render.com/) → **New +** → **Blueprint**，匯入本儲存庫（會自動讀取 `render.yaml`）。
3. 填入環境變數 `ACCESS_CODE`（群組通關密碼）即可部署完成。
4. > **注意**：Render 免費方案（Free）閒置 15 分鐘會休眠（開啟時需等約 30 秒喚醒），且不含免費持久化硬碟，重啟後上傳的圖片與對話會重置；若要永久保存資料，建議改用方案 A（Zeabur）或方案 B（Railway），或在 Render 升級加上 Persistent Disk（掛載 `/app/data`）。

---

## 重要環境變數說明

| 變數名稱 | 說明 | 預設值 |
| --- | --- | --- |
| `PORT` | 監聽埠號（雲端平台會自動注入） | `3456` |
| `DATA_DIR` | 對話資料庫 `db.json` 與上傳媒體 `uploads/` 存放目錄 | `./data` |
| `ACCESS_CODE` | 工作區通關密碼；設定後所有 API 與上傳圖片皆需驗證密碼 | 不鎖定（可於網頁設定中自行開關） |
| `SESSION_SECRET` | 簽署登入 Cookie 的密鑰 | 自動產生於 `DATA_DIR/.session_secret` |
