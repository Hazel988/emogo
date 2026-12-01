# EmoGo — 日常心情、影片日誌與背景 GPS 蒐集系統

EmoGo 是一個使用 **Expo (React Native + Expo Router + TypeScript)** 前端與 **FastAPI + MongoDB Atlas (GridFS)** 後端所建立的 Android 研究日誌應用程式，協助使用者在日常生活中記錄：

1. **心情指數（Sentiments）**：1–5 分制心情自我評分（每日早中晚推播提醒 + 隨時主動記錄）
2. **影片日誌（Video Diaries / Vlogs）**：最長 30 秒的主動錄影與預覽上傳（儲存於 MongoDB GridFS）
3. **GPS 定位紀錄（Locations）**：需明確同意才啟用的背景週期性定位（遵守資料最小化原則，可隨時啟動、暫停/停止、查看及刪除）

---

## 1. 專案資料夾與檔案結構說明

本專案根目錄（`c:\app`）即為前端 Expo 專案，後端位於 `backend/` 資料夾：

```text
EmoGo (c:\app)/
├── src/
│   ├── emogo.ts                  # 共用設定：顏色主題、心情選項、API 呼叫、背景 GPS Task、每日通知排程
│   └── app/                      # Expo Router 頁面路由（每個檔案對應一個畫面）
│       ├── _layout.tsx           # 根導覽器、通知點擊導向、App 前景收到通知時顯示的心情 Modal
│       ├── index.tsx             # 首次開啟歡迎頁、隱私說明與循序權限引導（設定完成後自動跳轉首頁）
│       ├── mood.tsx              # 心情記錄頁面（1–5 分選擇與上傳）
│       ├── vlog.tsx              # 影片日誌頁面（相機預覽、錄製最長 30 秒、影片預覽、重錄與上傳）
│       └── (tabs)/
│           ├── _layout.tsx       # 底部導覽列（Home 與 Settings 兩個分頁）
│           ├── index.tsx         # 首頁（EmoGo 標題、日期、問候語、各功能入口、定位開關與最近上傳時間）
│           └── settings.tsx      # 設定頁（通知開關、背景定位開關、查看/刪除我的 GPS 紀錄、權限狀態、刪除所有資料）
├── assets/                       # App 圖示與啟動畫面圖片
├── backend/
│   ├── main.py                   # FastAPI 主程式（REST API、驗證、GridFS 影片存取、CSV/ZIP 匯出）
│   ├── templates/
│   │   └── export.html           # 老師與助教專用的資料匯出與作業檢核網頁 (/export)
│   ├── requirements.txt          # 後端 Python 套件清單
│   ├── .env.example              # 環境變數範例檔（不包含真實密碼或連線字串）
│   └── .gitignore                # 排除 .env、.venv 與暫存檔
├── config.ts                     # 前端集中管理後端網址（API_BASE_URL）與常數設定
├── app.json                      # Expo 設定（Android package name、相機/麥克風/定位/通知權限與 Plugins）
├── eas.json                      # Expo EAS Build 設定（preview profile 產生 Android APK）
├── package.json                  # 前端套件清單與指令
├── tsconfig.json                 # TypeScript 設定
├── .gitignore                    # 排除 node_modules、.expo、.env、android、ZIP 等
└── README.md                     # 本說明文件
```

---

## 2. 使用套件與用途說明

### 前端套件（位於 `package.json`）

| 套件名稱 | 用途 |
|---|---|
| `expo` / `react` / `react-native` | 跨平台行動應用核心框架 |
| `expo-router` | 檔案式頁面路由與底部 Tab 導覽 |
| `expo-camera` | 相機預覽與 30 秒影片日誌錄製（含相機與麥克風權限） |
| `expo-video` | 使用 `VideoView` 與 `useVideoPlayer` 預覽剛錄製的影片（取代已棄用的 `expo-av`） |
| `expo-location` | 取得前景與背景 GPS 定位及 Android 前景定位服務通知 |
| `expo-task-manager` | 在背景執行位置更新任務（`defineTask`） |
| `expo-notifications` | 本機排程每日 09:00、13:00、20:00 心情提醒通知 |
| `@react-native-async-storage/async-storage` | 在手機本機儲存匿名 `participant_id`、金鑰 token、設定狀態與最後上傳時間 |

### 後端套件（位於 `backend/requirements.txt`）

| 套件名稱 | 用途 |
|---|---|
| `fastapi` | Python REST API 與網頁伺服器框架 |
| `uvicorn[standard]` | 啟動 FastAPI 的 ASGI 伺服器 |
| `pymongo[srv]` | 連接 MongoDB Atlas（包含 `mongodb+srv://` 所需支援）與使用 GridFS 儲存影片 |
| `python-multipart` | 處理影片檔案的 `multipart/form-data` 上傳 |
| `jinja2` | 渲染 `/export` HTML 資料匯出頁面 |
| `python-dotenv` | 從本機 `.env` 讀取環境變數 |