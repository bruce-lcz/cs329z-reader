const dialog = document.querySelector<HTMLDialogElement>("[data-search-dialog]");
const input = dialog?.querySelector<HTMLInputElement>("[data-search-input]");
const resultsList = dialog?.querySelector<HTMLUListElement>("[data-search-results]");
const status = dialog?.querySelector<HTMLElement>("[data-search-status]");
const openButtons = document.querySelectorAll<HTMLButtonElement>("[data-open-search]");
const closeButton = dialog?.querySelector<HTMLButtonElement>("[data-close-search]");

if (dialog && input && resultsList && status) {
  let pagefindPromise: Promise<{ search: (query: string) => Promise<{ results: { data: () => Promise<SearchResult> }[] }> }> | undefined;
  let queryTimer = 0;
  let latestQuery = "";

  type SearchSubResult = { title?: string; url?: string; excerpt?: string; plain_excerpt?: string };
  type SearchResult = {
    url: string;
    meta?: { title?: string };
    excerpt?: string;
    plain_excerpt?: string;
    sub_results?: SearchSubResult[];
  };

  const queryAliases = [
    [/工具呼叫|工具使用|呼叫工具/, "tool use tool call"],
    [/代理人迴圈|代理迴圈|智能體迴圈/, "agent loop"],
    [/實務筆記|案例研究/, "field note implementation study"],
    [/評估代理人|評估智能體/, "evaluating agents"],
    [/人類審核|人工核准/, "human approval"],
    [/關鍵值快取/, "key-value cache KV cache"],
    [/記憶體管理/, "agent memory"],
  ] as const;

  function closeDialog() {
    if (!dialog.open) return;
    dialog.close();
  }

  function openDialog() {
    if (dialog.open) return;
    dialog.showModal();
    input.focus();
  }

  openButtons.forEach((button) => button.addEventListener("click", openDialog));
  closeButton?.addEventListener("click", closeDialog);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeDialog();
  });

  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (dialog.open) closeDialog();
      else openDialog();
    }
  });

  function createResult(title: string, href: string, excerpt: string) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.className = "search-result-link";
    const url = new URL(href, location.origin);
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    link.href = url.origin === location.origin && !url.pathname.startsWith(`${base}/`) ? `${base}${url.pathname}${url.search}${url.hash}` : href;
    link.setAttribute("role", "option");
    link.tabIndex = -1;
    const heading = document.createElement("span");
    heading.className = "search-result-heading";
    heading.textContent = title;
    const context = document.createElement("span");
    context.className = "search-result-context";
    const template = document.createElement("template");
    template.innerHTML = excerpt;
    context.textContent = template.content.textContent?.trim() ?? "";
    link.append(heading, context);
    item.append(link);
    return item;
  }

  async function renderResults(query: string) {
    const normalized = query.trim();
    latestQuery = normalized;
    resultsList.replaceChildren();
    if (!normalized) {
      status.textContent = "搜尋共筆全文。使用 ↑ ↓ 移動，Enter 開啟。";
      return;
    }
    status.textContent = "正在搜尋共筆…";

    try {
      const pagefindUrl = new URL("pagefind/pagefind.js", document.baseURI).href;
      pagefindPromise ??= import(/* @vite-ignore */ pagefindUrl) as typeof pagefindPromise;
      const pagefind = await pagefindPromise;
      const variants = new Set<string>();
      const repeatedTrial = normalized.match(/^pass\s*([@^])\s*k$/i);
      if (repeatedTrial) {
        variants.add(repeatedTrial[1] === "@" ? "at least one of k trials succeeds" : "all k trials succeed");
        variants.add(repeatedTrial[1] === "@" ? "pass@k capability attempt budget" : "pass^k all-attempt consistency");
        variants.add(normalized);
      } else {
        const courseNumber = normalized.match(/^L(?:ecture)?\s*(\d+)$/i)?.[1];
        if (courseNumber) {
          variants.add(`Lecture ${courseNumber}`);
        } else {
          variants.add(normalized);
          for (const [pattern, alias] of queryAliases) {
            if (pattern.test(normalized)) variants.add(alias);
          }
        }
      }
      const queries = Array.from(variants);
      const batches = await Promise.all(queries.map((item) => pagefind.search(item)));
      const found = new Map<string, SearchSubResult>();
      for (const batch of batches) {
        const pages = await Promise.all(batch.results.slice(0, 12).map((result) => result.data()));
        for (const page of pages) {
          const matches = page.sub_results?.length ? page.sub_results : [{ title: page.meta?.title, url: page.url, excerpt: page.excerpt }];
          for (const match of matches) {
            if (!match.url || found.has(match.url)) continue;
            found.set(match.url, match);
          }
        }
      }

      if (latestQuery !== normalized) return;
      const matches = Array.from(found.values()).slice(0, 12);
      if (!matches.length) {
        status.textContent = "沒有找到符合的段落。試試課號、英文術語或縮寫。";
        return;
      }
      const fragment = document.createDocumentFragment();
      for (const match of matches) {
        fragment.append(createResult(match.title ?? "共筆段落", match.url!, match.excerpt ?? match.plain_excerpt ?? ""));
      }
      resultsList.append(fragment);
      status.textContent = `找到 ${matches.length} 個相關段落。使用 ↑ ↓ 移動，Enter 開啟。`;
    } catch {
      status.textContent = "搜尋索引尚未建立。請重新執行網站建置，然後重新整理頁面。";
    }
  }

  input.addEventListener("input", () => {
    window.clearTimeout(queryTimer);
    queryTimer = window.setTimeout(() => void renderResults(input.value), 150);
  });

  input.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const links = Array.from(resultsList.querySelectorAll<HTMLAnchorElement>("a"));
    if (!links.length) return;
    const currentIndex = links.indexOf(document.activeElement as HTMLAnchorElement);
    const nextIndex = event.key === "ArrowDown"
      ? currentIndex < links.length - 1 ? currentIndex + 1 : 0
      : currentIndex > 0 ? currentIndex - 1 : links.length - 1;
    links[nextIndex].focus();
  });

  resultsList.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const links = Array.from(resultsList.querySelectorAll<HTMLAnchorElement>("a"));
    const currentIndex = links.indexOf(document.activeElement as HTMLAnchorElement);
    const nextIndex = event.key === "ArrowDown"
      ? Math.min(currentIndex + 1, links.length - 1)
      : Math.max(currentIndex - 1, 0);
    links[nextIndex]?.focus();
  });
}
