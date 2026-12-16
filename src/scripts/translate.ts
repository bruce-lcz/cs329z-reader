import { readLangPref, writeLangPref, READER_LANG_MODES, type ReaderLangMode } from "../lib/reader";

const MODE_LABELS: Record<ReaderLangMode, string> = {
  en: "英文",
  bilingual: "對照",
  zh: "純中文",
};

const MODE_TITLES: Record<ReaderLangMode, string> = {
  en: "目前顯示英文原文。切換為中英對照 (Alt+T)",
  bilingual: "目前顯示中英對照。切換為純中文 (Alt+T)",
  zh: "目前顯示純中文譯文。切換回英文原文 (Alt+T)",
};

function preserveScrollPosition(article: HTMLElement, update: () => void) {
  const topbarHeight =
    document.querySelector<HTMLElement>(".topbar")?.getBoundingClientRect().height ?? 62;
  const candidates: HTMLElement[] = [];
  const h1 = article.querySelector<HTMLElement>("h1");
  if (h1) candidates.push(h1);
  article
    .querySelectorAll<HTMLElement>(".reader-prose [data-tr-key]")
    .forEach((el) => candidates.push(el));

  const anchor = candidates.find(
    (el) => el.getBoundingClientRect().bottom > topbarHeight + 4,
  );
  const oldTop = anchor?.getBoundingClientRect().top;

  update();

  if (anchor && typeof oldTop === "number") {
    const newTop = anchor.getBoundingClientRect().top;
    const delta = newTop - oldTop;
    if (Math.abs(delta) > 1) {
      window.scrollBy({ top: delta, behavior: "instant" as ScrollBehavior });
    }
  }
}

const article = document.querySelector<HTMLElement>("[data-reader-article]");
const toggleButton = document.querySelector<HTMLButtonElement>("[data-translate-toggle]");

if (article && toggleButton) {
  const toggleLabel = toggleButton.querySelector<HTMLElement>(".translate-toggle-label");
  const notice = article.querySelector<HTMLElement>("[data-translate-notice]");
  const translationAvailable = article.dataset.translationAvailable === "true";
  const sourceId = article.dataset.sourceId ?? "";

  let currentMode: ReaderLangMode = "en";

  function swapElementText(el: HTMLElement, zhText: string | null | undefined) {
    if (el.dataset.enText === undefined) el.dataset.enText = el.textContent ?? "";
    el.textContent = zhText ? zhText : el.dataset.enText;
  }

  function applyTitleSwaps(mode: ReaderLangMode) {
    const useZh = mode !== "en";

    document.querySelectorAll<HTMLElement>("[data-zh-title]").forEach((el) => {
      swapElementText(el, useZh ? el.dataset.zhTitle : null);
    });

    document
      .querySelectorAll<HTMLAnchorElement>(
        '.toc-panel a[href^="#"], .mobile-toc a[href^="#"], .toc-dialog a[href^="#"]',
      )
      .forEach((link) => {
        const hash = link.getAttribute("href")?.slice(1) ?? "";
        let decoded = hash;
        try {
          decoded = decodeURIComponent(hash);
        } catch {
          // Keep raw hash on malformed URI component.
        }
        const heading = decoded ? document.getElementById(decoded) : null;
        const sibling = heading?.nextElementSibling;
        const zhText =
          useZh && sibling?.classList.contains("bilingual-zh-heading")
            ? sibling.textContent?.trim()
            : null;
        if (zhText) swapElementText(link, zhText);
        else if (link.dataset.enText !== undefined) swapElementText(link, null);
      });
  }

  function setButtonState(mode: ReaderLangMode) {
    toggleButton.setAttribute("aria-pressed", mode !== "en" ? "true" : "false");
    toggleButton.setAttribute("aria-label", `語言模式：${MODE_LABELS[mode]}。${MODE_TITLES[mode]}`);
    toggleButton.title = MODE_TITLES[mode];
    if (toggleLabel) {
      toggleLabel.textContent = translationAvailable ? `語言：${MODE_LABELS[mode]}` : "尚未翻譯";
    }
  }

  function applyMode(mode: ReaderLangMode, options: { persist: boolean; preserveScroll?: boolean }) {
    const effective: ReaderLangMode = translationAvailable ? mode : "en";
    const update = () => {
      currentMode = effective;
      document.documentElement.dataset.readerLang = effective;
      article.dataset.readerLang = effective;
      article.dataset.bilingual = effective === "en" ? "off" : "on";
      applyTitleSwaps(effective);
      setButtonState(effective);
      document
        .querySelectorAll<HTMLButtonElement>("[data-setting-lang]")
        .forEach((button) => {
          button.setAttribute("aria-pressed", String(button.dataset.settingLang === effective));
        });
    };
    if (options.preserveScroll) preserveScrollPosition(article, update);
    else update();
    if (options.persist) writeLangPref(effective);
  }

  function hideNotice() {
    if (!notice) return;
    notice.hidden = true;
    notice.replaceChildren();
  }

  function showUntranslatedNotice(autoRestored = false) {
    if (!notice) return;
    notice.replaceChildren();

    const message = document.createElement("span");
    message.textContent = autoRestored
      ? "已開啟雙語／中文偏好，但本頁尚未產生離線譯文，目前顯示英文原文。"
      : "本頁尚未產生離線中文譯文。執行下方指令後重新建置即可閱讀：";

    const command = document.createElement("code");
    const cmdText = `npm run translate -- --only ${sourceId} && npm run build`;
    command.textContent = cmdText;

    const actions = document.createElement("span");
    actions.className = "translate-notice-actions";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.textContent = "複製指令";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(cmdText);
        copyBtn.textContent = "已複製";
        window.setTimeout(() => {
          copyBtn.textContent = "複製指令";
        }, 1600);
      } catch {
        copyBtn.textContent = "請手動選取";
      }
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "關閉";
    closeBtn.addEventListener("click", hideNotice);

    actions.append(copyBtn, closeBtn);
    notice.append(message, command, actions);
    notice.hidden = false;
  }

  toggleButton.addEventListener("click", () => {
    if (!translationAvailable) {
      if (notice && !notice.hidden) hideNotice();
      else showUntranslatedNotice(false);
      return;
    }
    const index = READER_LANG_MODES.indexOf(currentMode);
    const next = READER_LANG_MODES[(index + 1) % READER_LANG_MODES.length];
    applyMode(next, { persist: true, preserveScroll: true });
  });

  document.addEventListener("keydown", (event) => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key.toLowerCase() !== "t") return;
    const active = document.activeElement;
    if (
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement ||
      (active instanceof HTMLElement && active.isContentEditable)
    ) {
      return;
    }
    if (document.querySelector("dialog[open]")) return;
    event.preventDefault();
    toggleButton.click();
  });

  window.addEventListener("reader-lang-set", (event) => {
    const mode = (event as CustomEvent<{ mode?: string }>).detail?.mode;
    if (mode === "en" || mode === "bilingual" || mode === "zh") {
      applyMode(mode, { persist: true, preserveScroll: true });
    }
  });

  const preferred = readLangPref();
  applyMode(preferred, { persist: false });
  if (!translationAvailable && preferred !== "en") {
    showUntranslatedNotice(true);
  }
}
