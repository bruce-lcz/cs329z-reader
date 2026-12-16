import { READER_LANG_MODES, type ReaderLangMode } from "../lib/reader";

const panel = document.querySelector<HTMLElement>("[data-reader-settings]");
const openButton = document.querySelector<HTMLButtonElement>("[data-open-settings]");

if (panel && openButton) {
  const root = document.documentElement;

  function syncPressed(attribute: string, datasetKey: string, value: string) {
    panel
      .querySelectorAll<HTMLButtonElement>(`[data-${attribute}]`)
      .forEach((button) => {
        button.setAttribute("aria-pressed", String(button.dataset[datasetKey] === value));
      });
  }

  function syncAll() {
    syncPressed("setting-lang", "settingLang", root.dataset.readerLang ?? "en");
    syncPressed("setting-font", "settingFont", root.dataset.readerFont ?? "m");
    syncPressed("setting-width", "settingWidth", root.dataset.readerWidth ?? "standard");
    syncPressed("setting-theme", "settingTheme", root.dataset.readerTheme ?? "light");
  }

  function setOpen(open: boolean) {
    panel.hidden = !open;
    openButton.setAttribute("aria-expanded", String(open));
  }

  function store(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Settings still apply for this page when storage is unavailable.
    }
  }

  syncAll();

  openButton.addEventListener("click", (event) => {
    event.stopPropagation();
    setOpen(panel.hidden);
  });

  panel.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest<HTMLButtonElement>("button[data-setting-font], button[data-setting-width], button[data-setting-theme], button[data-setting-lang]");
    if (!button || button.disabled) return;

    if (button.dataset.settingFont) {
      const value = button.dataset.settingFont;
      root.dataset.readerFont = value;
      store("cs329z-reader-font", value);
      syncPressed("setting-font", "settingFont", value);
      return;
    }
    if (button.dataset.settingWidth) {
      const value = button.dataset.settingWidth;
      root.dataset.readerWidth = value;
      store("cs329z-reader-width", value);
      syncPressed("setting-width", "settingWidth", value);
      return;
    }
    if (button.dataset.settingTheme) {
      const value = button.dataset.settingTheme;
      root.dataset.readerTheme = value;
      store("cs329z-reader-theme", value);
      syncPressed("setting-theme", "settingTheme", value);
      return;
    }
    if (button.dataset.settingLang) {
      const mode = button.dataset.settingLang as ReaderLangMode;
      if (READER_LANG_MODES.includes(mode)) {
        window.dispatchEvent(new CustomEvent("reader-lang-set", { detail: { mode } }));
      }
    }
  });

  document.addEventListener("click", (event) => {
    if (panel.hidden) return;
    const target = event.target instanceof Node ? event.target : null;
    if (target && !panel.contains(target) && !openButton.contains(target)) {
      setOpen(false);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) {
      setOpen(false);
      openButton.focus();
    }
  });
}
