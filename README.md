# 讀書複習站

在瀏覽器開啟 `index.html` 即可離線閱讀。請保留同資料夾的 `covers/` 與 `volumes/`。

## 原始碼與資料

- `template.html` 是頁面結構，`styles.css` 管理樣式，`app.js` 管理書架、作者頁、章節導覽和連結預覽。
- `library.py` 組合資料，`history.py` 解析原始備忘錄。筆記來源是 `history-notes.json`，人工編輯的複習摘要在 `review.json`。
- `catalog.json` 和 `bibliography.json` 存放書目。後者以書籍 ID 對應個別書目及本機封面。
- `index.html` 由建置程式把前端與資料合成。修改原始碼或資料後重新建置。

## 建置與檢查

公開版由 `index.html`、`volumes/` 和 `covers/` 組成。首頁只載入書目、預覽和主題資料，書籍、溫故索引與畫像統計分開按需載入。閱讀記錄留在瀏覽器。單檔本機版仍由 Python 標準函式庫建置，網頁發佈另需 Node.js 以共用溫故選取規則。

- 僅更新介面時，執行 `python3 -B build.py --web index.html`，沿用本次已公開的內容。執行 `node tests/site.cjs index.html` 檢查資料檔雜湊、路由及離線版與網頁版的溫故排序。
- 不帶參數的 `python3 -B build.py` 會用專案原始資料覆寫根目錄的首頁，缺少本機同步內容。發佈已整理的書架時使用上方的分檔指令。
- 部署時先上傳所有新增的 `volumes/*.js`，核對檔案後再原子替換首頁。舊資料檔可供舊頁面及回滾使用，不要在切換時清空目錄。若資料需要撤回，應另行確認並移除相應的舊檔。

## 更新微信讀書熱門劃線

設定本機環境變數 `WEREAD_API_KEY`。執行 `python3 -B import_popular.py <本機書籍ID> <微信讀書bookId>`。本機 ID 可從書頁網址的 `#book/<ID>/...` 取得。請使用對應版本的微信讀書 ID，程式會匯入能唯一對應的章節，列出未配對的章名，並重新建置網站。快取 `popular-highlights.json` 存放公開劃線和人數。

書籍 ID 與章節順序會影響既有連結。新增材料時，請保留已發出的 ID。原始備忘錄包含個人筆記，生成的 HTML 也含相同資料。

## 新增跨書主題

編輯 `topics.json`，為每個主題填入 ID、標題和簡介。每筆來源填入書籍 ID 與原始劃線的唯一開頭。建置時會重算章節與劃線位置，找不到或比對到多則時會報錯。

## 同步個人微信讀書筆記（本機）

1. 設定本機環境變數 `WEREAD_API_KEY`，執行 `python3 -B sync_weread.py preview`。清單會區分已收錄、未收錄和待核對，並顯示新增劃線、想法與點評的數量。
2. 執行 `python3 -B sync_weread.py preview --cached --items` 查看原句、內容和可選 ID。待核對的書可在確認後用 `preview --match 微信讀書ID=本機書籍ID` 重新比對，其空值表示確認為新書。
3. 用 `python3 -B sync_weread.py import --book 微信讀書ID` 匯入指定書的新增項目，或用 `--item 筆記ID` 只選一條。可重複指定選項。開啟 `.weread-local/index.html` 查看本機結果。

預覽、匯入紀錄和同步快取都寫到 Git 忽略的 `.weread-local/`。要更新公開快照時，可先核對 `.weread-local/index.html` 的公開內容，確認後以 `python3 -B build.py --web .weread-local/index.html` 產生發佈版，逐一檢查引用的分檔與封面。切勿發佈整個同步目錄。

## 本機複習與驗證

在專案根目錄執行下列指令即可重建並檢查本機版。測試使用本機書架和模擬回應，不會連線至微信讀書。章節與概念的完整性測試以已完成整理的書架為準。

```sh
python3 -B sync_weread.py build
python3 -B -m unittest discover -s tests
node --check app.js
node --check reading.js
node tests/site.cjs
```

- 本機入口是 `.weread-local/index.html`。全書摘要與概念引用在 `deep-reviews.json`，已整理過的全書重點由 `book-reviews.json` 優先提供。編輯資料與同步快取都保留在 `.weread-local/` 內，應另行在私人空間備份。
- 全書觀點用原文指紋校驗。原文位置發生變化時，只會自動連到能唯一辨認的同類劃線。章節僅新增劃線時可保留舊摘要並顯示待整理狀態。原始材料改變且無法驗證時，保留原資料，將相關章節列入 `pending-reviews.json`。
- 從「跨書主題」進入知識關聯圖譜及作者觀點。各主題的 `comparison.sides` 應指定兩本不同書，每本在這個主題下都需有一筆可唯一定位的來源。
- `reading.js` 在瀏覽器內處理每日溫故、收藏、進度與畫像。每天按本機日期輪換三則個人劃線、一節摘要、一則未見同句的熱門劃線及一個跨書主題。來源不足時會減少數量。進度和收藏依賴瀏覽器儲存空間，清除網站資料或更換瀏覽器可能遺失。畫像只統計當前收錄的書籍及劃線。

## 增量預覽

一般的 `preview` 會取得所有筆記本的概覽。最近筆記時間、劃線數及想法數均未改變時，重用已成功取得的完整內容，並按本機已匯入項目重新比對。若懷疑有等量修改，執行 `python3 -B sync_weread.py preview --refresh` 強制重查。沒有選取的新增項目會留在預覽，遠端刪除不會移除本機筆記。

本機版「我的複習」可以開啟 `.weread-local/sync-preview.html`。確認比對日期，勾選來源，複製選取頁產生的指令到專案目錄執行。整本選取只包含新增項目，既有內容修訂需要逐條選取，舊版會保存在匯入紀錄的 `history`。若僅需離線重建勾選頁，執行 `python3 -B sync_weread.py preview --cached`。請勿把預覽、匯入紀錄或 API 金鑰放到公開網站。
