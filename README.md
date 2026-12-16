# CS 329Z 社群共筆閱讀器

這是我為了方便自己學習與閱讀而做的非官方 CS 329Z 共筆閱讀器。原始內容來自 [Bohr（`bohr109`）與社群貢獻者的 CS 329Z Learning Wiki](https://github.com/bohr109/cs329z-learning-notes)。我把共筆整理成繁體中文介面的網站，部分章節提供 AI 輔助的繁中對照譯文。共筆文字與自繪圖表依 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用，保留各篇署名與原文連結。第三方素材依各自標示的授權。

[上游共筆版本 `c9d6eb7`](https://github.com/bohr109/cs329z-learning-notes/tree/c9d6eb78ffd734813d0eb283cf7623cbb5deeb2f) · [上游貢獻者](https://github.com/bohr109/cs329z-learning-notes/graphs/contributors)

課程背景為 Stanford University 的 **CS 329Z: Engineering AI Agents**。本網站與 Stanford University 或課程團隊無隸屬、合作或背書關係。官方課綱、投影片與錄影請從課程網站取得。[Stanford CS 329Z 課程網站](https://cs329z.stanford.edu/)

## 來源與授權

| 內容 | 署名與授權 |
| --- | --- |
| 上游共筆文字與共筆自繪圖表 | 依 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。保留篇內作者、貢獻者、來源和圖說，並在文章頁連到鎖定版本的 GitHub 原文。 |
| 本站的繁中對照譯文 | 由本站以 AI 輔助翻譯上游共筆。譯文與原文對照，本站改作的共筆文字依 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 提供。第三方引文與圖表依各自原授權。 |
| 隨站發布的上游範例程式 | 適用上游 [MIT License](https://github.com/bohr109/cs329z-learning-notes/blob/c9d6eb78ffd734813d0eb283cf7623cbb5deeb2f/LICENSE-CODE)，個別檔案另有標示時依其標示。網站同步時會附上上游版權與完整授權文字。 |
| 外部論文圖表、程式與字型 | 各自適用圖說、原始來源或隨檔附帶的授權。例如 SWE-smith 裁切圖依 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)，ToolBench 圖依 [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)，DejaVu 字型附獨立版權通知。 |
| Stanford 官方投影片和錄影 | 保留課程或錄影原址的連結。權利歸各權利人，社群共筆的授權範圍以其授權聲明為準。 |

上表的 CC BY 4.0 與 MIT 分別對應所列的共筆文字、自繪圖表、譯文及上游程式。閱讀器程式碼由本站獨立維護。[上游授權聲明（鎖定版本）](https://github.com/bohr109/cs329z-learning-notes/blob/c9d6eb78ffd734813d0eb283cf7623cbb5deeb2f/README.md#license)

已確認可再發布的外部圖表保留圖說、原始來源及授權連結。對於無法確認再發布權限的圖表或投影片範例，閱讀頁提供原始來源連結。逐項紀錄請見 [素材授權清單](content/asset-rights.json)。

Source Sans 3 和 KaTeX 字型採 SIL Open Font License 1.1。KaTeX 程式碼與 Pagefind 採 MIT。網站建置產物在 `licenses/` 收錄這些授權通知及 Pi 節錄的 MIT 原文。

如發現署名、圖說或素材授權需修正，歡迎透過本 repo 的 Issues 提供頁面網址與素材來源。

## 本機啟動

需要 Node.js 22.12 或更新版本，以及 Git。

```powershell
npm ci
npm run sync:source
npm run dev
```

Astro 會顯示本機網址，通常是 `http://localhost:4321`。更新上游版本前，先停止開發伺服器，再執行 `npm run sync:source -- --latest` 並重新啟動。

## 建置與預覽

```powershell
npm run build
npm run preview
```

第一次從乾淨環境建置時，先執行 `npm run sync:source` 取得鎖定版本的教材。建置會產生完整靜態頁面和 Pagefind 搜尋索引；`npm run preview` 會在本機預覽 `dist/`。閱讀進度與雙語顯示偏好只存於目前瀏覽器。

## 離線中文翻譯（中英對照）

閱讀頁右上方提供語言模式切換（快速鍵 `Alt + T`，依序循環）：英文、中英對照、純中文。譯文在建置時直接寫入頁面 HTML（保留完整英文原文、行內程式碼與數學公式，並同步中文化目錄與本頁大綱標題），用 CSS 與 `localStorage` 偏好控制顯示模式，閱讀時不呼叫外部翻譯 API；未翻譯的頁面在對照／純中文偏好下保留英文原文並顯示提示。譯文同時被 Pagefind 索引（正文範圍以 `data-pagefind-body` 限定在 `.reader-prose`），因此可直接搜尋中文譯文原句。譯文資料仍以靜態 JSON 放在 `public/translations/` 作為建置輸入（不再隨 dist 發佈）。

右上方「閱讀設定」面板可調整語言模式、字型大小、欄寬與淺色／深色／米紙主題（偏好存於瀏覽器，列印時自動套用乾淨的淺色版面）。正文中術語首次出現時會標示重點，點擊或鍵盤聚焦可預覽術語表定義並連到條目（索引由 `scripts/build-glossary-index.mjs` 從共筆術語表產生至 `public/glossary-index.json`）。

```powershell
# 查看目前翻譯覆蓋率與更新 manifest.json
npm run translate -- --status

# 驗證所有離線譯文與佔位符完整性（加上 --dist 可比對建置後 HTML）
npm run translate -- --verify

# 補翻尚未翻譯的主課或指定文章（支援 GEMINI_API_KEY / OPENAI_API_KEY / OLLAMA_HOST）
npm run translate -- --main-lectures
npm run translate -- --only lectures/06-agent-design-patterns-and-scaffolds.md
```

## 更新教材

`content/source-lock.json` 固定目前使用的共筆 commit。一般同步重建這個版本：

```powershell
npm run sync:source
npm run build
```

同步會先在暫存目錄檢查必備教材、課程索引、路徑唯一性、Markdown 站內參照與教材資產，再切換教材快照及其版本資訊。切換失敗時會回復原快照。

要改用上游最新 `main` 時先同步，再建置與檢查本機預覽：

```powershell
npm run sync:source -- --latest
npm run build
npm run preview
```

`--latest` 會在暫存檢查通過後一起更新 `content/source-lock.json` 與生成內容。建置與預覽通過後，再檢視新教材內容並交付。

## 靜態託管

本專案輸出純靜態網站，訪客端不需要 Node.js 伺服器。部署前在乾淨 checkout 執行：

```powershell
npm ci
npm run sync:source
npm run build
```

GitHub Actions 將建置後的 `dist/` 發布至 GitHub Pages。網站路徑設定為 `https://brucelcz.com/cs329z-reader/`，本機可用 `npm run preview` 檢查。

## 教材檔案

同步程式把 Markdown 複製到 `src/content/wiki/`，並把上游 `resources/`、`examples/` 的靜態資產與根目錄授權檔複製到 `public/upstream/`。這些目錄由 `npm run sync:source` 產生。發布或更新教材前，依圖說及隨附通知核對新增的第三方素材。授權範圍不明的素材，確認可再發布後再收錄，或改提供原始來源連結。
