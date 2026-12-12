import { readBilingualPref, writeBilingualPref } from "../lib/reader";

type TranslationPayload = {
  version: number;
  id: string;
  route: string;
  titleEn?: string;
  titleZh?: string;
  segments: Record<string, string>;
};

const SKIP_SUBTREE_TAGS = new Set([
  "pre",
  "code",
  "script",
  "style",
  "svg",
  "math",
  "kbd",
  "noscript",
]);

const BLOCK_STOP_TAGS = new Set([
  "ul",
  "ol",
  "pre",
  "table",
  "blockquote",
  "details",
  "figure",
  "hr",
  "div",
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);

const LIST_CHILD_BLOCK_SELECTOR = "ul, ol, pre, table, blockquote, details, figure";

function isKatexElement(el: Element): boolean {
  return el.classList.contains("katex") || el.classList.contains("katex-display");
}

function collectInlinePlaceholders(
  root: Element,
  stopAtBlocks: boolean,
): { codes: Element[]; maths: Element[] } {
  const codes: Element[] = [];
  const maths: Element[] = [];

  function walk(node: Node, isRoot: boolean) {
    if (!(node instanceof Element)) return;
    if (!isRoot) {
      if (node.classList.contains("bilingual-zh")) return;
      const tag = node.tagName.toLowerCase();
      if (tag === "br" || tag === "img") return;
      if (isKatexElement(node)) {
        maths.push(node);
        return;
      }
      if (tag === "code") {
        codes.push(node);
        return;
      }
      if (SKIP_SUBTREE_TAGS.has(tag)) return;
      if (stopAtBlocks && BLOCK_STOP_TAGS.has(tag)) return;
    }

    for (const child of Array.from(node.children)) {
      walk(child, false);
    }
  }

  walk(root, true);
  return { codes, maths };
}

function buildTranslatedFragment(
  zhText: string,
  sourceEl: Element,
  stopAtBlocks: boolean,
): DocumentFragment {
  const { codes, maths } = collectInlinePlaceholders(sourceEl, stopAtBlocks);
  const fragment = document.createDocumentFragment();
  const pattern = /\[\s*\[\s*([CM])\s*(\d+)\s*\]\s*\]/gi;
  let lastIndex = 0;

  for (const match of zhText.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      fragment.append(document.createTextNode(zhText.slice(lastIndex, start)));
    }
    const kind = match[1].toUpperCase();
    const index = Number.parseInt(match[2], 10);
    const target = kind === "C" ? codes[index] : maths[index];
    if (target) {
      fragment.append(target.cloneNode(true));
    }
    lastIndex = start + match[0].length;
  }

  if (lastIndex < zhText.length) {
    fragment.append(document.createTextNode(zhText.slice(lastIndex)));
  }

  return fragment;
}

function injectTranslations(article: HTMLElement, payload: TranslationPayload) {
  const h1 = article.querySelector<HTMLElement>("h1");
  if (h1 && payload.titleZh && !article.querySelector(".bilingual-zh-h1")) {
    const zhTitle = document.createElement("p");
    zhTitle.className = "bilingual-zh bilingual-zh-h1";
    zhTitle.lang = "zh-Hant";
    zhTitle.textContent = payload.titleZh;
    h1.insertAdjacentElement("afterend", zhTitle);
  }

  const prose = article.querySelector<HTMLElement>(".reader-prose");
  if (!prose) return;

  const segments = payload.segments ?? {};
  prose.querySelectorAll<HTMLElement>("[data-tr-key]").forEach((el) => {
    if (el.dataset.trInjected === "true") return;
    const key = el.dataset.trKey;
    const kind = el.dataset.trKind ?? "p";
    const zhText = key ? segments[key] : undefined;
    if (!zhText || !zhText.trim()) return;

    el.dataset.trInjected = "true";
    el.classList.add("has-bilingual-zh");

    const stopAtBlocks = kind === "li" || kind === "cell";
    const fragment = buildTranslatedFragment(zhText, el, stopAtBlocks);

    if (kind === "heading") {
      const node = document.createElement("p");
      node.className = `bilingual-zh bilingual-zh-heading bilingual-zh-${el.tagName.toLowerCase()}`;
      node.lang = "zh-Hant";
      node.append(fragment);
      el.insertAdjacentElement("afterend", node);
      return;
    }

    if (kind === "p") {
      const node = document.createElement("p");
      node.className = "bilingual-zh bilingual-zh-p";
      node.lang = "zh-Hant";
      node.append(fragment);
      el.insertAdjacentElement("afterend", node);
      return;
    }

    if (kind === "li") {
      const node = document.createElement("div");
      node.className = "bilingual-zh bilingual-zh-li";
      node.lang = "zh-Hant";
      node.append(fragment);
      const firstBlockChild = Array.from(el.children).find((child) =>
        child.matches(LIST_CHILD_BLOCK_SELECTOR),
      );
      if (firstBlockChild) {
        el.insertBefore(node, firstBlockChild);
      } else {
        el.append(node);
      }
      return;
    }

    if (kind === "cell") {
      const node = document.createElement("div");
      node.className = "bilingual-zh bilingual-zh-cell";
      node.lang = "zh-Hant";
      node.append(fragment);
      el.append(node);
      return;
    }

    if (kind === "summary") {
      const node = document.createElement("span");
      node.className = "bilingual-zh bilingual-zh-summary";
      node.lang = "zh-Hant";
      node.append(fragment);
      el.append(node);
      return;
    }

    if (kind === "figcaption") {
      const node = document.createElement("p");
      node.className = "bilingual-zh bilingual-zh-figcaption";
      node.lang = "zh-Hant";
      node.append(fragment);
      el.insertAdjacentElement("afterend", node);
    }
  });
}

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
  const translationUrl = article.dataset.translationUrl ?? "";
  const sourceId = article.dataset.sourceId ?? "";

  let payloadPromise: Promise<TranslationPayload> | null = null;
  let cachedPayload: TranslationPayload | null = null;
  let isBusy = false;

  function setButtonState(active: boolean, loading = false) {
    toggleButton.setAttribute("aria-pressed", String(active));
    if (toggleLabel) {
      if (loading) {
        toggleLabel.textContent = "載入中…";
      } else if (!translationAvailable) {
        toggleLabel.textContent = "尚未翻譯";
      } else {
        toggleLabel.textContent = active ? "關閉中譯" : "開啟中譯";
      }
    }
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
      ? "已開啟雙語偏好，但本頁尚未產生離線譯文，目前顯示英文原文。"
      : "本頁尚未產生離線中文譯文。執行下方指令後重新整理即可閱讀：";

    const command = document.createElement("code");
    const cmdText = `npm run translate -- --only ${sourceId}`;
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

  function showErrorNotice() {
    if (!notice) return;
    notice.replaceChildren();

    const message = document.createElement("span");
    message.textContent = "無法載入本頁離線中譯，請確認譯文檔案或重新整理後再試。";

    const actions = document.createElement("span");
    actions.className = "translate-notice-actions";

    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.textContent = "重試";
    retryBtn.addEventListener("click", () => {
      payloadPromise = null;
      void enableBilingual(true);
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "關閉";
    closeBtn.addEventListener("click", hideNotice);

    actions.append(retryBtn, closeBtn);
    notice.append(message, actions);
    notice.hidden = false;
  }

  async function loadPayload(): Promise<TranslationPayload> {
    if (cachedPayload) return cachedPayload;
    if (!payloadPromise) {
      payloadPromise = fetch(translationUrl).then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<TranslationPayload>;
      });
    }
    cachedPayload = await payloadPromise;
    return cachedPayload;
  }

  async function enableBilingual(persist: boolean) {
    if (isBusy) return;
    if (!translationAvailable || !translationUrl) {
      showUntranslatedNotice(false);
      return;
    }

    isBusy = true;
    setButtonState(false, true);
    hideNotice();

    try {
      const payload = await loadPayload();
      preserveScrollPosition(article, () => {
        injectTranslations(article, payload);
        article.dataset.bilingual = "on";
      });
      setButtonState(true);
      if (persist) writeBilingualPref(true);
    } catch {
      payloadPromise = null;
      article.dataset.bilingual = "off";
      setButtonState(false);
      showErrorNotice();
    } finally {
      isBusy = false;
    }
  }

  function disableBilingual(persist: boolean) {
    preserveScrollPosition(article, () => {
      article.dataset.bilingual = "off";
    });
    setButtonState(false);
    if (persist) writeBilingualPref(false);
  }

  toggleButton.addEventListener("click", () => {
    if (!translationAvailable) {
      if (notice && !notice.hidden) {
        hideNotice();
      } else {
        showUntranslatedNotice(false);
      }
      return;
    }

    const isCurrentlyOn = article.dataset.bilingual === "on";
    if (isCurrentlyOn) {
      disableBilingual(true);
    } else {
      void enableBilingual(true);
    }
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

  if (readBilingualPref()) {
    if (translationAvailable) {
      void enableBilingual(false);
    } else {
      showUntranslatedNotice(true);
    }
  }
}
