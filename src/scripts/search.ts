const dialog = document.querySelector<HTMLDialogElement>("[data-search-dialog]");
const input = dialog?.querySelector<HTMLInputElement>("[data-search-input]");
const resultsList = dialog?.querySelector<HTMLUListElement>("[data-search-results]");
const status = dialog?.querySelector<HTMLElement>("[data-search-status]");
const openButtons = document.querySelectorAll<HTMLButtonElement>("[data-open-search]");
const closeButton = dialog?.querySelector<HTMLButtonElement>("[data-close-search]");
const filterButtons = dialog
  ? Array.from(dialog.querySelectorAll<HTMLButtonElement>("[data-search-filter]"))
  : [];
const moreButton = dialog?.querySelector<HTMLButtonElement>("[data-search-more]");

if (dialog && input && resultsList && status) {
  let pagefindPromise: Promise<{ search: (query: string) => Promise<{ results: { data: () => Promise<SearchResult> }[] }> }> | undefined;
  let queryTimer = 0;
  let latestQuery = "";
  let activeIndex = -1;
  let storedMatches: SearchSubResult[] = [];
  let activeFilter = "all";
  let visibleCount = 12;

  type SearchSubResult = { title?: string; url?: string; excerpt?: string; plain_excerpt?: string; pageTitle?: string };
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

  function setActiveOption(nextIndex: number) {
    const links = Array.from(resultsList.querySelectorAll<HTMLAnchorElement>('[role="option"]'));
    if (!links.length) {
      activeIndex = -1;
      input.removeAttribute("aria-activedescendant");
      return;
    }
    activeIndex = nextIndex;
    links.forEach((link, idx) => {
      const selected = idx === activeIndex;
      link.classList.toggle("is-active", selected);
      link.setAttribute("aria-selected", String(selected));
    });
    if (activeIndex >= 0 && links[activeIndex]) {
      input.setAttribute("aria-activedescendant", links[activeIndex].id);
      links[activeIndex].scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function closeDialog() {
    if (!dialog.open) return;
    setActiveOption(-1);
    input.setAttribute("aria-expanded", "false");
    dialog.close();
  }

  function openDialog() {
    if (dialog.open) return;
    dialog.showModal();
    input.focus();
    const hasResults = resultsList.querySelectorAll('[role="option"]').length > 0;
    input.setAttribute("aria-expanded", String(hasResults));
  }

  openButtons.forEach((button) => button.addEventListener("click", openDialog));
  closeButton?.addEventListener("click", closeDialog);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeDialog();
  });
  dialog.addEventListener("close", () => {
    setActiveOption(-1);
    input.setAttribute("aria-expanded", "false");
  });

  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (dialog.open) closeDialog();
      else openDialog();
    }
  });

  function categoryFromPath(pathname: string): string {
    if (pathname.includes("/book/lectures/")) return "課堂導讀";
    if (pathname.includes("/book/concepts/")) return "核心概念";
    if (pathname.includes("/book/field-notes/")) return "實務筆記";
    if (pathname.includes("/book/examples/")) return "範例";
    return "參考資料";
  }

  function categoryForMatch(match: SearchSubResult): string {
    const href = match.url ?? "/";
    try {
      return categoryFromPath(new URL(href, location.origin).pathname);
    } catch {
      return categoryFromPath(href);
    }
  }

  function filteredMatches(): SearchSubResult[] {
    if (activeFilter === "all") return storedMatches;
    return storedMatches.filter((match) => categoryForMatch(match) === activeFilter);
  }

  function renderStoredResults() {
    const matches = filteredMatches();
    resultsList.replaceChildren();
    setActiveOption(-1);

    if (!matches.length) {
      input.setAttribute("aria-expanded", "false");
      if (moreButton) moreButton.hidden = true;
      status.textContent = storedMatches.length
        ? "此類型沒有符合的段落。試試「全部」或其他類型。"
        : "沒有找到符合的段落。試試課號、英文術語或縮寫。";
      return;
    }

    const shown = matches.slice(0, visibleCount);
    const fragment = document.createDocumentFragment();
    shown.forEach((match, index) => {
      fragment.append(createResult(match, index));
    });
    resultsList.append(fragment);
    input.setAttribute("aria-expanded", "true");
    if (moreButton) moreButton.hidden = matches.length <= shown.length;
    status.textContent =
      matches.length > shown.length
        ? `找到 ${matches.length} 個相關段落，顯示前 ${shown.length} 個。使用 ↑ ↓ 移動，Enter 開啟。`
        : `找到 ${matches.length} 個相關段落。使用 ↑ ↓ 移動，Enter 開啟。`;
  }

  filterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      activeFilter = button.dataset.searchFilter ?? "all";
      visibleCount = 12;
      filterButtons.forEach((item) => {
        item.setAttribute("aria-pressed", String(item === button));
      });
      renderStoredResults();
      input.focus();
    });
  });

  moreButton?.addEventListener("click", () => {
    visibleCount += 12;
    renderStoredResults();
    if (moreButton.hidden) input.focus();
  });

  function appendSafeExcerpt(container: HTMLElement, html: string) {
    const template = document.createElement("template");
    template.innerHTML = html;

    function walk(node: Node, target: Node) {
      if (node.nodeType === Node.TEXT_NODE) {
        target.appendChild(document.createTextNode(node.textContent ?? ""));
        return;
      }
      if (node instanceof Element) {
        if (node.tagName.toLowerCase() === "mark") {
          const mark = document.createElement("mark");
          node.childNodes.forEach((child) => walk(child, mark));
          target.appendChild(mark);
          return;
        }
        node.childNodes.forEach((child) => walk(child, target));
      }
    }

    template.content.childNodes.forEach((child) => walk(child, container));
  }

  function createResult(match: SearchSubResult, index: number) {
    const item = document.createElement("li");
    item.setAttribute("role", "presentation");

    const link = document.createElement("a");
    link.id = `search-option-${index}`;
    link.className = "search-result-link";
    const href = match.url ?? "/";
    const url = new URL(href, location.origin);
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    link.href = url.origin === location.origin && !url.pathname.startsWith(`${base}/`) ? `${base}${url.pathname}${url.search}${url.hash}` : href;
    link.setAttribute("role", "option");
    link.setAttribute("aria-selected", "false");
    link.tabIndex = -1;

    const categoryLabel = categoryFromPath(url.pathname);
    const sectionTitle = match.title?.trim() || match.pageTitle?.trim() || "共筆段落";
    const metaParts = [categoryLabel];
    if (match.pageTitle && match.pageTitle.trim() !== sectionTitle) {
      metaParts.push(match.pageTitle.trim());
    }

    const meta = document.createElement("span");
    meta.className = "search-result-meta";
    meta.textContent = metaParts.join(" · ");

    const heading = document.createElement("span");
    heading.className = "search-result-heading";
    heading.textContent = sectionTitle;

    const context = document.createElement("span");
    context.className = "search-result-context";
    appendSafeExcerpt(context, match.excerpt ?? match.plain_excerpt ?? "");

    link.append(meta, heading, context);
    item.append(link);
    return item;
  }

  async function renderResults(query: string) {
    const normalized = query.trim();
    latestQuery = normalized;
    resultsList.replaceChildren();
    setActiveOption(-1);
    input.setAttribute("aria-expanded", "false");

    if (!normalized) {
      storedMatches = [];
      if (moreButton) moreButton.hidden = true;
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
        const pages = await Promise.all(batch.results.slice(0, 24).map((result) => result.data()));
        for (const page of pages) {
          const pageTitle = page.meta?.title;
          const matches = page.sub_results?.length
            ? page.sub_results
            : [{ title: pageTitle, url: page.url, excerpt: page.excerpt }];
          for (const match of matches) {
            if (!match.url || found.has(match.url)) continue;
            found.set(match.url, { ...match, pageTitle });
          }
        }
      }

      if (latestQuery !== normalized) return;
      storedMatches = Array.from(found.values()).slice(0, 60);
      visibleCount = 12;
      if (!storedMatches.length) {
        if (moreButton) moreButton.hidden = true;
        input.setAttribute("aria-expanded", "false");
        status.textContent = "沒有找到符合的段落。試試課號、英文術語或縮寫。";
        return;
      }
      renderStoredResults();
    } catch {
      status.textContent = "搜尋索引尚未建立。請重新執行網站建置，然後重新整理頁面。";
    }
  }

  input.addEventListener("input", () => {
    window.clearTimeout(queryTimer);
    queryTimer = window.setTimeout(() => void renderResults(input.value), 150);
  });

  input.addEventListener("keydown", (event) => {
    const links = Array.from(resultsList.querySelectorAll<HTMLAnchorElement>('[role="option"]'));
    if (event.key === "ArrowDown") {
      if (!links.length) return;
      event.preventDefault();
      const next = activeIndex < links.length - 1 ? activeIndex + 1 : 0;
      setActiveOption(next);
      return;
    }
    if (event.key === "ArrowUp") {
      if (!links.length) return;
      event.preventDefault();
      if (activeIndex <= 0) {
        setActiveOption(-1);
      } else {
        setActiveOption(activeIndex - 1);
      }
      return;
    }
    if (event.key === "Home" && links.length && activeIndex >= 0) {
      event.preventDefault();
      setActiveOption(0);
      return;
    }
    if (event.key === "End" && links.length && activeIndex >= 0) {
      event.preventDefault();
      setActiveOption(links.length - 1);
      return;
    }
    if (event.key === "Enter" && activeIndex >= 0 && links[activeIndex]) {
      event.preventDefault();
      links[activeIndex].click();
    }
  });
}
