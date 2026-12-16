const nav = document.querySelector<HTMLElement>("[data-book-nav]");
if (nav) {
  const tabs = Array.from(nav.querySelectorAll<HTMLButtonElement>("[data-nav-tab]"));
  const panels = Array.from(nav.querySelectorAll<HTMLElement>("[data-nav-panel]"));
  const filterInput = nav.querySelector<HTMLInputElement>("[data-nav-filter]");
  const emptyNotice = nav.querySelector<HTMLElement>("[data-nav-filter-empty]");
  const scrollArea = nav.querySelector<HTMLElement>("[data-nav-scroll]");
  const openTrigger = document.querySelector<HTMLButtonElement>("[data-open-nav]");
  const closeTrigger = nav.querySelector<HTMLButtonElement>("[data-close-nav]");
  const backdrop = document.querySelector<HTMLElement>("[data-nav-backdrop]");

  nav.querySelectorAll<HTMLDetailsElement>("[data-nav-group-item]").forEach((group) => {
    group.dataset.initialOpen = group.open ? "true" : "false";
  });

  function activePanel(): HTMLElement | undefined {
    return panels.find((panel) => !panel.hidden);
  }

  function applyFilter(rawQuery: string) {
    const panel = activePanel();
    if (!panel) return;
    const query = rawQuery.trim().toLowerCase();
    let visibleCount = 0;

    panel.querySelectorAll<HTMLDetailsElement>("[data-nav-group-item]").forEach((group) => {
      const summary = group.querySelector("summary");
      const summaryMatches = query !== "" && (summary?.textContent?.toLowerCase().includes(query) ?? false);
      const children = Array.from(group.querySelectorAll<HTMLElement>("[data-nav-item]"));
      let matchingChildren = 0;

      children.forEach((item) => {
        const text = (item.dataset.filterText ?? item.textContent ?? "").toLowerCase();
        const show = !query || summaryMatches || text.includes(query);
        item.hidden = !show;
        if (show) {
          matchingChildren += 1;
          visibleCount += 1;
        }
      });

      group.hidden = query !== "" && matchingChildren === 0;
      if (query) {
        if (matchingChildren > 0) group.open = true;
      } else {
        group.open = group.dataset.initialOpen === "true";
      }
    });

    panel.querySelectorAll<HTMLElement>(":scope > [data-nav-item], :scope > ul > [data-nav-item]").forEach((item) => {
      const text = (item.dataset.filterText ?? item.textContent ?? "").toLowerCase();
      const show = !query || text.includes(query);
      item.hidden = !show;
      if (show) visibleCount += 1;
    });

    panel.querySelectorAll<HTMLElement>("[data-nav-sublabel]").forEach((label) => {
      const list = label.nextElementSibling;
      if (!(list instanceof HTMLElement)) return;
      const hasVisible = Array.from(list.children).some((child) => !(child as HTMLElement).hidden);
      label.hidden = !hasVisible;
      list.hidden = !hasVisible;
    });

    if (emptyNotice) {
      emptyNotice.hidden = visibleCount > 0;
    }
  }

  function activateTab(key: string, focusTab = false) {
    tabs.forEach((tab) => {
      const isMatch = tab.dataset.navTab === key;
      tab.setAttribute("aria-selected", String(isMatch));
      tab.tabIndex = isMatch ? 0 : -1;
      if (isMatch && focusTab) tab.focus();
    });
    panels.forEach((panel) => {
      panel.hidden = panel.dataset.navPanel !== key;
    });
    if (scrollArea) scrollArea.scrollTop = 0;
    applyFilter(filterInput?.value ?? "");
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
      if (tab.dataset.navTab) activateTab(tab.dataset.navTab);
    });
    tab.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const nextIndex = event.key === "ArrowRight"
        ? (index + 1) % tabs.length
        : (index - 1 + tabs.length) % tabs.length;
      const nextTab = tabs[nextIndex];
      if (nextTab?.dataset.navTab) activateTab(nextTab.dataset.navTab, true);
    });
  });

  filterInput?.addEventListener("input", () => applyFilter(filterInput.value));

  const currentItem = activePanel()?.querySelector<HTMLElement>('[aria-current="page"]');
  if (currentItem && scrollArea) {
    const itemRect = currentItem.getBoundingClientRect();
    const scrollRect = scrollArea.getBoundingClientRect();
    if (itemRect.top < scrollRect.top || itemRect.bottom > scrollRect.bottom) {
      scrollArea.scrollTop += itemRect.top - scrollRect.top - scrollRect.height / 3;
    }
  }

  function setDrawerOpen(open: boolean, restoreFocus = false) {
    nav.classList.toggle("is-open", open);
    if (backdrop) backdrop.hidden = !open;
    openTrigger?.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("is-nav-open", open);
    if (open) {
      closeTrigger?.focus();
    } else if (restoreFocus) {
      openTrigger?.focus();
    }
  }

  openTrigger?.addEventListener("click", () => {
    setDrawerOpen(!nav.classList.contains("is-open"));
  });
  closeTrigger?.addEventListener("click", () => setDrawerOpen(false, true));
  backdrop?.addEventListener("click", () => setDrawerOpen(false, true));
  nav.querySelectorAll<HTMLAnchorElement>("a").forEach((link) => {
    link.addEventListener("click", () => {
      if (nav.classList.contains("is-open")) setDrawerOpen(false);
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && nav.classList.contains("is-open")) {
      setDrawerOpen(false, true);
    }
  });

  window.matchMedia("(max-width: 760px)").addEventListener("change", (event) => {
    if (!event.matches && nav.classList.contains("is-open")) {
      setDrawerOpen(false);
    }
  });
}
