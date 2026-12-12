const article = document.querySelector<HTMLElement>(".reader-prose");
if (article) {
  const dialog = document.createElement("dialog");
  dialog.className = "lightbox-dialog";
  dialog.setAttribute("aria-label", "圖片放大檢視");
  dialog.innerHTML = '<button class="lightbox-close" type="button" aria-label="關閉圖片">關閉 <kbd>Esc</kbd></button><figure><img alt=""><figcaption></figcaption></figure>';
  document.body.append(dialog);

  const zoomImage = dialog.querySelector<HTMLImageElement>("img")!;
  const caption = dialog.querySelector<HTMLElement>("figcaption")!;
  const closeButton = dialog.querySelector<HTMLButtonElement>(".lightbox-close")!;
  let trigger: HTMLImageElement | null = null;

  function close() {
    if (!dialog.open) return;
    dialog.close();
    trigger?.focus();
  }

  closeButton.addEventListener("click", close);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener("close", () => {
    zoomImage.removeAttribute("src");
  });

  article.querySelectorAll<HTMLImageElement>("img[src]").forEach((image) => {
    const imageLink = image.closest<HTMLAnchorElement>("a[href]");
    if (!imageLink) {
      image.tabIndex = 0;
      image.setAttribute("role", "button");
      image.setAttribute("aria-label", `放大檢視：${image.alt || "教材圖片"}`);
    } else {
      imageLink.setAttribute("aria-label", `放大檢視：${image.alt || "教材圖片"}`);
    }
    image.addEventListener("click", (event) => {
      event.preventDefault();
      trigger = image;
      zoomImage.src = image.currentSrc || image.src;
      zoomImage.alt = image.alt;
      caption.textContent = image.closest("figure")?.querySelector("figcaption")?.textContent?.trim() || image.alt;
      dialog.showModal();
      closeButton.focus();
    });
    if (!imageLink) image.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      image.click();
    });
  });
}
