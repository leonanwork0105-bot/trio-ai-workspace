# Trio AI Workspace — 雲端免費部署 + Google 雲端硬碟永久儲存指南

本專案支援將所有聊天紀錄、記事本、相簿、語音、照片、影片與自製貼圖包**自動同步到你自己的 Google 雲端硬碟**（搭配 Gemini / Google One 的 2TB 空間最划算），並可部署在 **Render 免費方案（免綁信用卡、\$0/月）**！

---

## 步驟一：建立 Google 雲端硬碟橋接（約 1 分鐘）

1. 開啟 **[script.google.com](https://script.google.com/)** → 登入你的 Google 帳號 → 點 **「新專案」**。
2. 打開本專案內的 `google-drive-bridge/Code.gs`，全選複製並貼上覆蓋預設內容。
3. 把裡面的 `BRIDGE_TOKEN` 改成你自訂的一串密鑰（例如 `trio_drive_9f8a7b6c5d`）。
4. 點右上角 **「部署」→「新增部署作業」** → 左側齒輪選 **「網頁應用程式」**：
   - 執行身分：**我**
   - 誰可以存取：**所有人**（放心，腳本會嚴格驗證 `BRIDGE_TOKEN`）
5. 點 **「部署」** 並完成 Google 授權，複製出現的 **網頁應用程式網址**（格式為 `https://script.google.com/macros/s/.../exec`）。

---

## 步驟二：免費部署到 Render（免綁信用卡）

1. 前往 **[dashboard.render.com](https://dashboard.render.com/)** 用 GitHub 登入。
2. 點 **New +** → **Blueprint** → 選擇你的私人儲存庫 **`trio-ai-workspace`**（自動套用 `render.yaml`）。
3. 填入 3 個環境變數：
   - `ACCESS_CODE`：三人群組通關密碼（例如 `trio2026`，建議 6 碼以上）
   - `GDRIVE_BRIDGE_URL`：步驟一複製的 Google 網頁應用程式網址
   - `GDRIVE_BRIDGE_TOKEN`：步驟一設定的 `BRIDGE_TOKEN` 密鑰
4. 點 **Apply** 等待約 1 分鐘完成，就會得到專屬 `https://trio-ai-workspace.onrender.com` 網址！

> **運作效果**：所有對話與圖片／語音／貼圖都會即時自動備份到你的 Google 雲端硬碟 `Trio AI Workspace` 資料夾。即使 Render 免費主機休眠後重啟清空暫存，啟動時會自動從 Google 雲端還原所有紀錄與檔案，資料永遠不會不見！

---

## 其他平台（可選）
- **Zeabur / Railway**：支援直接掛載持久化硬碟 `/app/data`（詳見 `Dockerfile`），也可同時開啟 Google 雲端硬碟做雙重備份。
