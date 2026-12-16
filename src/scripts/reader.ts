import {
  readLangPref,
  readProgress,
  readProgressMap,
  readReturnPlace,
  returnKey,
  writeProgress,
  writeProgressMapEntry,
  type ReaderProgress,
} from "../lib/reader";

// Swap navigation titles to their Chinese equivalents when the reader prefers
// bilingual / Chinese mode (the mode toggle itself lives in translate.ts).
if (readLangPref() !== "en") {
  document.querySelectorAll<HTMLElement>("[data-zh-title]").forEach((el) => {
    if (el.dataset.enText === undefined) el.dataset.enText = el.textContent ?? "";
    if (el.dataset.zhTitle) el.textContent = el.dataset.zhTitle;
  });
}

function annotateNavProgress() {
  const map = readProgressMap();
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  document.querySelectorAll<HTMLAnchorElement>(".book-nav a[href]").forEach((link) => {
    if (link.querySelector(".nav-progress-badge")) return;
    let pathname = link.pathname;
    if (base && pathname.startsWith(base)) pathname = pathname.slice(base.length);
    if (!pathname.endsWith("/")) pathname += "/";
    const entry = map[pathname];
    if (!entry) return;
    const label = entry.completed ? "已讀" : entry.ratio && entry.ratio >= 0.02 ? `${Math.round(entry.ratio * 100)}%` : "";
    if (!label) return;
    const badge = document.createElement("span");
    badge.className = "nav-progress-badge";
    badge.textContent = label;
    (link.querySelector(".lecture-title") ?? link).append(badge);
  });

  // Home page course rows get the same per-article progress badges.
  document.querySelectorAll<HTMLAnchorElement>(".course-list a[href]").forEach((link) => {
    if (link.querySelector(".course-progress-badge")) return;
    let pathname = link.pathname;
    if (base && pathname.startsWith(base)) pathname = pathname.slice(base.length);
    if (!pathname.endsWith("/")) pathname += "/";
    const entry = map[pathname];
    if (!entry) return;
    const label = entry.completed
      ? "已讀"
      : entry.ratio && entry.ratio >= 0.02
        ? `讀到 ${Math.round(entry.ratio * 100)}%`
        : "";
    if (!label) return;
    const badge = document.createElement("span");
    badge.className = "raw-badge course-progress-badge";
    badge.textContent = label;
    (link.querySelector(".course-title, .course-sublist-title") ?? link).append(badge);
  });
}
annotateNavProgress();

const article = document.querySelector<HTMLElement>("[data-reader-article]");
if (article) {
  const route = article.dataset.readerRoute ?? location.pathname;
  const title = article.dataset.readerTitle ?? document.querySelector("h1")?.textContent?.trim() ?? "CS 329Z";
  const headings = Array.from(article.querySelectorAll<HTMLElement>("h1[id], h2[id], h3[id], h4[id]"));
  const tocHeadings = headings.filter((heading) => heading.tagName === "H2" || heading.tagName === "H3");
  const tocLinks = Array.from(
    document.querySelectorAll<HTMLAnchorElement>(
      '.toc-panel a[href^="#"], .mobile-toc a[href^="#"], .toc-dialog a[href^="#"]',
    ),
  );
  const mobileToc = article.querySelector<HTMLDetailsElement>(".mobile-toc");
  const tocDialog = document.querySelector<HTMLDialogElement>("[data-toc-dialog]");
  const tocFab = document.querySelector<HTMLButtonElement>("[data-toc-fab]");
  const tocClose = tocDialog?.querySelector<HTMLButtonElement>("[data-close-toc]");
  const progressBar = document.querySelector<HTMLElement>("[data-reading-progress] > span");
  const resumable = article.dataset.readerType !== "index";
  let activeHeading = headings[0];
  let saveTimer = 0;
  let scrollFrame = 0;
  let lastSyncedTocId = "";

  function currentRatio(): number {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    if (max <= 0) return 0;
    return Math.min(1, Math.max(0, window.scrollY / max));
  }

  function updateProgressBar() {
    if (progressBar) progressBar.style.width = `${currentRatio() * 100}%`;
  }

  function syncTocActive(headingId: string) {
    if (!tocLinks.length) return;
    let activePanelLink: HTMLAnchorElement | undefined;
    tocLinks.forEach((link) => {
      const hash = link.getAttribute("href")?.slice(1) ?? "";
      let decoded = hash;
      try {
        decoded = decodeURIComponent(hash);
      } catch {
        // Keep raw hash on malformed URI component.
      }
      if (headingId && decoded === headingId) {
        link.setAttribute("aria-current", "location");
        if (link.closest(".toc-panel")) activePanelLink = link;
      } else {
        link.removeAttribute("aria-current");
      }
    });

    // Keep the desktop outline scrolled to the active heading.
    if (activePanelLink && headingId && headingId !== lastSyncedTocId) {
      const panel = activePanelLink.closest<HTMLElement>(".toc-panel");
      if (panel) {
        const linkRect = activePanelLink.getBoundingClientRect();
        const panelRect = panel.getBoundingClientRect();
        if (linkRect.top < panelRect.top || linkRect.bottom > panelRect.bottom) {
          panel.scrollTop += linkRect.top - panelRect.top - (panelRect.height - linkRect.height) / 2;
        }
      }
    }
    if (headingId) lastSyncedTocId = headingId;
  }

  function progressAtCurrentHeading(): ReaderProgress {
    const headingId = activeHeading?.id ?? "";
    const ratio = currentRatio();
    let headingText = activeHeading?.textContent?.trim() ?? "本文開頭";
    const sibling = activeHeading?.nextElementSibling;
    if (
      document.documentElement.dataset.readerLang === "zh" &&
      sibling?.classList.contains("bilingual-zh-heading") &&
      sibling.textContent?.trim()
    ) {
      headingText = sibling.textContent.trim();
    }
    return {
      route,
      title,
      headingId,
      headingText,
      updatedAt: Date.now(),
      ratio,
      completed: ratio >= 0.98,
    };
  }

  function saveProgress() {
    if (!resumable || !activeHeading) return;
    const progress = progressAtCurrentHeading();
    // Per-article history is always updated; the legacy single "continue"
    // slot is preserved during detours so the main reading place survives.
    writeProgressMapEntry(progress);
    const detour = readReturnPlace();
    if (detour && detour.route !== route) return;
    writeProgress(progress);
  }

  const returnNotice = article.querySelector<HTMLElement>("[data-return-notice]");
  const returnText = article.querySelector<HTMLElement>("[data-return-text]");
  const returnLink = article.querySelector<HTMLAnchorElement>("[data-return-link]");
  const returnPlace = readReturnPlace();
  if (returnPlace && returnPlace.route !== route && returnNotice && returnText && returnLink) {
    returnText.textContent = `${returnPlace.title} · ${returnPlace.headingText}`;
    returnLink.href = `${import.meta.env.BASE_URL.replace(/\/$/, "")}${returnPlace.route}#${encodeURIComponent(returnPlace.headingId)}`;
    returnNotice.hidden = false;
  }
  returnLink?.addEventListener("click", () => sessionStorage.removeItem(returnKey));

  article.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const link = target.closest<HTMLAnchorElement>(`a[href^="${import.meta.env.BASE_URL.replace(/\/$/, "")}/book/"]`);
    if (!link || (link.hash && link.pathname === location.pathname)) return;
    if (!readReturnPlace()) {
      saveProgress();
      try {
        sessionStorage.setItem(returnKey, JSON.stringify(progressAtCurrentHeading()));
      } catch {
        // The linked page remains available without a temporary return shortcut.
      }
    }
  });

  document.querySelectorAll<HTMLAnchorElement>(".book-nav a, .continue-list a").forEach((link) => {
    link.addEventListener("click", () => sessionStorage.removeItem(returnKey));
  });

  tocLinks.forEach((link) => {
    link.addEventListener("click", () => {
      if (mobileToc?.open) mobileToc.open = false;
      if (tocDialog?.open) tocDialog.close();
    });
  });

  function makeHeadingAnchor(headingId: string): HTMLAnchorElement {
    const anchor = document.createElement("a");
    anchor.className = "heading-anchor";
    anchor.href = `#${headingId}`;
    anchor.textContent = "#";
    anchor.setAttribute("aria-label", "複製本節連結");
    anchor.title = "複製本節連結";
    anchor.dataset.headingAnchor = headingId;
    return anchor;
  }

  headings.forEach((heading) => {
    if (!heading.id || heading.querySelector(".heading-anchor")) return;
    heading.append(makeHeadingAnchor(heading.id));
    const sibling = heading.nextElementSibling;
    if (sibling?.classList.contains("bilingual-zh-heading")) {
      sibling.append(makeHeadingAnchor(heading.id));
    }
  });

  article.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const anchor = target?.closest<HTMLAnchorElement>(".heading-anchor");
    if (!anchor?.dataset.headingAnchor) return;
    event.preventDefault();
    const url = `${location.origin}${location.pathname}#${anchor.dataset.headingAnchor}`;
    window.history.pushState(null, "", `#${anchor.dataset.headingAnchor}`);
    const original = anchor.textContent ?? "#";
    anchor.textContent = "✓";
    anchor.setAttribute("aria-label", "已複製本節連結");
    void navigator.clipboard
      ?.writeText(url)
      .catch(() => undefined)
      .finally(() => {
        window.setTimeout(() => {
          anchor.textContent = original;
          anchor.setAttribute("aria-label", "複製本節連結");
        }, 1600);
      });
  });

  tocFab?.addEventListener("click", () => {
    if (tocDialog && !tocDialog.open) tocDialog.showModal();
  });
  tocClose?.addEventListener("click", () => tocDialog?.close());
  tocDialog?.addEventListener("click", (event) => {
    if (event.target === tocDialog) tocDialog.close();
  });

  article.querySelector<HTMLButtonElement>("[data-set-resume]")?.addEventListener("click", () => {
    sessionStorage.removeItem(returnKey);
    if (returnNotice) returnNotice.hidden = true;
    activeHeading = headings.find((heading) => heading.getBoundingClientRect().top >= -30) ?? headings.at(-1);
    syncTocActive(activeHeading?.id ?? "");
    saveProgress();
  });

  function updateActiveFromScroll() {
    const threshold = window.innerHeight * 0.28;
    const current = tocHeadings.filter((heading) => heading.getBoundingClientRect().top <= threshold).at(-1)
      ?? tocHeadings[0]
      ?? headings[0];
    if (current && current !== activeHeading) {
      activeHeading = current;
    }
    const tocCandidate = tocHeadings.filter((heading) => heading.getBoundingClientRect().top <= threshold).at(-1) ?? tocHeadings[0];
    syncTocActive(tocCandidate?.id ?? "");
  }

  if ("IntersectionObserver" in window && headings.length) {
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible.length) {
        activeHeading = visible[0].target as HTMLElement;
        syncTocActive(activeHeading.id);
        saveProgress();
      }
    }, { rootMargin: "-10% 0px -75% 0px", threshold: 0 });
    headings.forEach((heading) => observer.observe(heading));
  }

  window.addEventListener("scroll", () => {
    updateProgressBar();
    if (!scrollFrame) {
      scrollFrame = window.requestAnimationFrame(() => {
        scrollFrame = 0;
        updateActiveFromScroll();
      });
    }
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      const visibleHeading = headings.filter((heading) => heading.getBoundingClientRect().top < window.innerHeight * 0.36).at(-1);
      if (visibleHeading) activeHeading = visibleHeading;
      saveProgress();
    }, 220);
  }, { passive: true });

  window.addEventListener("pagehide", saveProgress);
  if (!readProgress() && resumable && headings.length) saveProgress();

  updateProgressBar();

  const currentAnchor = decodeURIComponent(location.hash.slice(1));
  if (currentAnchor) {
    activeHeading = headings.find((heading) => heading.id === currentAnchor) ?? activeHeading;
    syncTocActive(currentAnchor);
  } else {
    updateActiveFromScroll();
  }
}
