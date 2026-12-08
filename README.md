# 讀書複習站

在瀏覽器開啟 `index.html` 即可離線閱讀。封面從同資料夾的 `covers/` 載入。

## 原始碼與資料

- `template.html` 是頁面結構，`styles.css` 管理樣式，`app.js` 管理書架、作者頁、章節導覽和連結預覽。
- `library.py` 組合資料，`history.py` 解析原始備忘錄。筆記來源是 `history-notes.json`，人工編輯的複習摘要在 `review.json`。
- `catalog.json` 和 `bibliography.json` 存放書目。後者以書籍 ID 對應個別書目及本機封面。
- `index.html` 由建置程式把前端與資料合成。修改原始碼或資料後重新建置。

## 建置與檢查

GitHub 上的 `index.html` 是可直接部署的發佈快照，包含已選擇公開的微信讀書內容。執行 `python3 -B build.py` 會以專案原有資料重新產生 `index.html`，不包含本機同步的資料。建置只需 Python 標準函式庫。若有 Node.js，可用 `node --check app.js` 檢查 JavaScript 語法。

## 更新微信讀書熱門劃線

設定本機環境變數 `WEREAD_API_KEY`。執行 `python3 -B import_popular.py <本機書籍ID> <微信讀書bookId>`。本機 ID 可從書頁網址的 `#book/<ID>/...` 取得。請使用對應版本的微信讀書 ID，程式會匯入能唯一對應的章節，列出未配對的章名，並重新建置網站。快取 `popular-highlights.json` 存放公開劃線和人數。

書籍 ID 與章節順序會影響既有連結。新增材料時，請保留已發出的 ID。原始備忘錄包含個人筆記，生成的 HTML 也含相同資料。

## 新增跨書主題

編輯 `topics.json`，為每個主題填入 ID、標題和簡介。每筆來源填入書籍 ID 與原始劃線的唯一開頭。建置時會重算章節與劃線位置，找不到或比對到多則時會報錯。

## 同步個人微信讀書筆記（本機）

1. 設定本機環境變數 `WEREAD_API_KEY`，執行 `python3 -B sync_weread.py preview`。清單會區分已收錄、未收錄和待核對，並顯示新增劃線、想法與點評的數量。
2. 執行 `python3 -B sync_weread.py preview --cached --items` 查看原句、內容和可選 ID。待核對的書可在確認後用 `preview --match 微信讀書ID=本機書籍ID` 重新比對，其空值表示確認為新書。
3. 用 `python3 -B sync_weread.py import --book 微信讀書ID` 匯入指定書的新增項目，或用 `--item 筆記ID` 只選一條。可重複指定選項。開啟 `.weread-local/index.html` 查看本機結果。

預覽、匯入紀錄和同步快取都寫到 Git 忽略的 `.weread-local/`。要更新公開快照時，可先核對 `.weread-local/index.html` 的公開內容，再將該 HTML 複製到根目錄並確認所引用的封面都已收錄。
