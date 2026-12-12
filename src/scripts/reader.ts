import { progressKey, readProgress, readReturnPlace, returnKey, writeProgress, type ReaderProgress } from "../lib/reader";

const article = document.querySelector<HTMLElement>("[data-reader-article]");
if (article) {
  const route = article.dataset.readerRoute ?? location.pathname;
  const title = article.dataset.readerTitle ?? document.querySelector("h1")?.textContent?.trim() ?? "CS 329Z";
  const headings = Array.from(article.querySelectorAll<HTMLElement>("h1[id], h2[id], h3[id], h4[id]"));
  const resumable = article.dataset.readerType !== "index";
  let activeHeading = headings[0];
  let saveTimer = 0;

  function progressAtCurrentHeading(): ReaderProgress {
    const headingId = activeHeading?.id ?? "";
    return {
      route,
      title,
      headingId,
      headingText: activeHeading?.textContent?.trim() ?? "本文開頭",
      updatedAt: Date.now(),
    };
  }

  function saveProgress() {
    if (!resumable || !activeHeading) return;
    const detour = readReturnPlace();
    if (detour && detour.route !== route) return;
    writeProgress(progressAtCurrentHeading());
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
    if (!link || link.hash && link.pathname === location.pathname) return;
    if (!readReturnPlace()) {
      saveProgress();
      try {
        sessionStorage.setItem(returnKey, JSON.stringify(progressAtCurrentHeading()));
      } catch {
        // The linked page remains available without a temporary return shortcut.
      }
    }
  });

  document.querySelectorAll<HTMLAnchorElement>('.book-nav a, .mobile-nav a, .home-page a[data-continue-link]').forEach((link) => {
    link.addEventListener("click", () => sessionStorage.removeItem(returnKey));
  });

  article.querySelector<HTMLButtonElement>("[data-set-resume]")?.addEventListener("click", () => {
    sessionStorage.removeItem(returnKey);
    if (returnNotice) returnNotice.hidden = true;
    activeHeading = headings.find((heading) => heading.getBoundingClientRect().top >= -30) ?? headings.at(-1);
    saveProgress();
  });

  if ("IntersectionObserver" in window && headings.length) {
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible.length) {
        activeHeading = visible[0].target as HTMLElement;
        saveProgress();
      }
    }, { rootMargin: "-10% 0px -78% 0px", threshold: 0 });
    headings.forEach((heading) => observer.observe(heading));
  }

  window.addEventListener("scroll", () => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      const visibleHeading = headings.filter((heading) => heading.getBoundingClientRect().top < window.innerHeight * 0.36).at(-1);
      if (visibleHeading) activeHeading = visibleHeading;
      saveProgress();
    }, 220);
  }, { passive: true });

  window.addEventListener("pagehide", saveProgress);
  if (!readProgress() && resumable && headings.length) saveProgress();

  const currentAnchor = decodeURIComponent(location.hash.slice(1));
  if (currentAnchor) activeHeading = headings.find((heading) => heading.id === currentAnchor) ?? activeHeading;
}
