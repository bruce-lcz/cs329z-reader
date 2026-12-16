type GlossaryEntry = {
  id: string;
  title: string;
  titleZh?: string;
  group: string;
  defEn: string;
  defZh?: string;
  aliases: string[];
  zhAliases?: string[];
};

const article = document.querySelector<HTMLElement>("[data-reader-article]");
const prose = article?.querySelector<HTMLElement>(".reader-prose");

if (article && prose) {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");

  function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function boundaryFor(alias: string): string {
    const escaped = escapeRegExp(alias);
    if (/[\u3400-\u9fff]/.test(alias)) {
      return `(?<![\\u3400-\\u9fff])${escaped}(?![\\u3400-\\u9fff])`;
    }
    return `(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`;
  }

  async function loadEntries(): Promise<GlossaryEntry[]> {
    try {
      const response = await fetch(`${base}/glossary-index.json`);
      if (!response.ok) return [];
      const payload = (await response.json()) as { entries?: GlossaryEntry[] };
      return payload.entries ?? [];
    } catch {
      return [];
    }
  }

  // Popover (created once, appended inside the article so links to the
  // glossary page go through the existing return-place handling).
  const popover = document.createElement("div");
  popover.className = "gloss-popover";
  popover.setAttribute("role", "dialog");
  popover.hidden = true;
  article.append(popover);

  let popoverTerm: HTMLButtonElement | null = null;
  const entryByTerm = new WeakMap<HTMLButtonElement, GlossaryEntry>();

  function closePopover() {
    popover.hidden = true;
    popover.replaceChildren();
    popoverTerm = null;
  }

  function showPopover(term: HTMLButtonElement, entry: GlossaryEntry) {
    const mode = document.documentElement.dataset.readerLang ?? "en";
    const useZh = mode !== "en";
    const title = useZh && entry.titleZh ? entry.titleZh : entry.title;
    const definition = useZh && entry.defZh ? entry.defZh : entry.defEn;

    popover.replaceChildren();

    const heading = document.createElement("p");
    heading.className = "gloss-popover-title";
    heading.textContent = title;

    const group = document.createElement("p");
    group.className = "gloss-popover-group";
    group.textContent = entry.group;

    const def = document.createElement("p");
    def.className = "gloss-popover-def";
    def.textContent = definition;

    const link = document.createElement("a");
    link.className = "gloss-popover-link";
    link.href = `${base}/book/glossary/#${encodeURIComponent(entry.id)}`;
    link.textContent = "查看術語表條目";

    popover.append(heading, group, def, link);
    popover.hidden = false;
    popoverTerm = term;

    const termRect = term.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    let left = termRect.left;
    let top = termRect.bottom + 8;
    const margin = 12;
    if (left + popRect.width > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - margin - popRect.width);
    }
    if (top + popRect.height > window.innerHeight - margin) {
      top = Math.max(margin, termRect.top - popRect.height - 8);
    }
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
  }

  article.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const term = target?.closest<HTMLButtonElement>(".gloss-term");
    if (term) {
      event.preventDefault();
      const entry = entryByTerm.get(term);
      if (entry) {
        if (popoverTerm === term && !popover.hidden) closePopover();
        else showPopover(term, entry);
      }
      return;
    }
    if (!target?.closest(".gloss-popover")) closePopover();
  });

  article.addEventListener("mouseover", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const term = target?.closest<HTMLButtonElement>(".gloss-term");
    const entry = term ? entryByTerm.get(term) : undefined;
    if (term && entry && matchMedia("(hover: hover)").matches) {
      showPopover(term, entry);
    }
  });

  article.addEventListener("focusin", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const term = target?.closest<HTMLButtonElement>(".gloss-term");
    const entry = term ? entryByTerm.get(term) : undefined;
    if (term && entry) {
      showPopover(term, entry);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !popover.hidden) {
      closePopover();
      popoverTerm?.focus();
    }
  });
  window.addEventListener("scroll", () => {
    if (!popover.hidden) closePopover();
  }, { passive: true });

  void (async () => {
    const entries = await loadEntries();
    if (!entries.length) return;

    // Skip the glossary page itself: terms are already the headings there.
    if (article.dataset.readerRoute === "/book/glossary/") return;

    type AliasMatch = { alias: string; entry: GlossaryEntry };
    const aliasMatches: AliasMatch[] = [];
    for (const entry of entries) {
      for (const alias of [...(entry.aliases ?? []), ...(entry.zhAliases ?? [])]) {
        if (alias) aliasMatches.push({ alias, entry });
      }
    }
    if (!aliasMatches.length) return;
    aliasMatches.sort((a, b) => b.alias.length - a.alias.length);

    let pattern: RegExp;
    try {
      pattern = new RegExp(aliasMatches.map((m) => boundaryFor(m.alias)).join("|"), "gi");
    } catch {
      return;
    }
    const byLowerAlias = new Map<string, AliasMatch>();
    for (const match of aliasMatches) {
      const key = match.alias.toLowerCase();
      if (!byLowerAlias.has(key)) byLowerAlias.set(key, match);
    }

    const usedEntries = new Set<string>();
    const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest("a, code, pre, kbd, svg, math, button")) {
          return NodeFilter.FILTER_REJECT;
        }
        if (!parent.closest("p")) return NodeFilter.FILTER_REJECT;
        if (!node.textContent || node.textContent.trim().length < 2) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    const textNodes: Text[] = [];
    let current: Node | null;
    while ((current = walker.nextNode())) textNodes.push(current as Text);

    for (const textNode of textNodes) {
      const text = textNode.textContent ?? "";
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      let lastIndex = 0;
      const fragment = document.createDocumentFragment();
      let changed = false;

      while ((match = pattern.exec(text))) {
        const matchedText = match[0];
        const hit = byLowerAlias.get(matchedText.toLowerCase());
        const entry = hit?.entry;
        // Single capitalized words (e.g. "Benchmark") should not match their
        // lowercase common-word form in running text.
        if (
          hit &&
          /^[A-Z][a-z]+$/.test(hit.alias) &&
          matchedText[0] >= "a" &&
          matchedText[0] <= "z"
        ) {
          continue;
        }
        const start = match.index;
        const end = start + matchedText.length;
        if (!entry || usedEntries.has(entry.id)) continue;

        if (start > lastIndex) {
          fragment.append(document.createTextNode(text.slice(lastIndex, start)));
        }
        const button = document.createElement("button");
        button.type = "button";
        button.className = "gloss-term";
        button.textContent = matchedText;
        button.setAttribute(
          "aria-label",
          `術語 ${entry.title}：顯示定義`,
        );
        entryByTerm.set(button, entry);
        fragment.append(button);
        usedEntries.add(entry.id);
        lastIndex = end;
        changed = true;
      }

      if (changed) {
        if (lastIndex < text.length) {
          fragment.append(document.createTextNode(text.slice(lastIndex)));
        }
        textNode.replaceWith(fragment);
      }
    }
  })();
}
