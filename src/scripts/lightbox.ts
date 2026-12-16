const article = document.querySelector<HTMLElement>(".reader-prose");
if (article) {
  const dialog = document.createElement("dialog");
  dialog.className = "lightbox-dialog";
  dialog.setAttribute("aria-label", "圖片放大檢視");
  dialog.innerHTML =
    '<div class="lightbox-tools">' +
    '<button class="lightbox-tool" type="button" data-lightbox-zoom-out aria-label="縮小圖片">−</button>' +
    '<button class="lightbox-tool" type="button" data-lightbox-zoom-reset aria-label="重置圖片大小">重置</button>' +
    '<button class="lightbox-tool" type="button" data-lightbox-zoom-in aria-label="放大圖片">＋</button>' +
    "</div>" +
    '<button class="lightbox-close" type="button" aria-label="關閉圖片">關閉 <kbd>Esc</kbd></button>' +
    '<figure><img alt="" draggable="false"><figcaption></figcaption></figure>';
  document.body.append(dialog);

  const zoomImage = dialog.querySelector<HTMLImageElement>("img")!;
  const caption = dialog.querySelector<HTMLElement>("figcaption")!;
  const closeButton = dialog.querySelector<HTMLButtonElement>(".lightbox-close")!;
  const zoomInButton = dialog.querySelector<HTMLButtonElement>("[data-lightbox-zoom-in]")!;
  const zoomOutButton = dialog.querySelector<HTMLButtonElement>("[data-lightbox-zoom-out]")!;
  const zoomResetButton = dialog.querySelector<HTMLButtonElement>("[data-lightbox-zoom-reset]")!;
  let trigger: HTMLImageElement | null = null;

  let scale = 1;
  let translateX = 0;
  let translateY = 0;
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchDistance = 0;
  let lastX = 0;
  let lastY = 0;

  function applyTransform() {
    zoomImage.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
    zoomImage.classList.toggle("is-zoomed", scale > 1);
    zoomInButton.disabled = scale >= 5;
    zoomOutButton.disabled = scale <= 1;
  }

  function setScale(next: number) {
    scale = Math.min(5, Math.max(1, next));
    if (scale === 1) {
      translateX = 0;
      translateY = 0;
    }
    applyTransform();
  }

  function resetTransform() {
    scale = 1;
    translateX = 0;
    translateY = 0;
    applyTransform();
  }

  function close() {
    if (!dialog.open) return;
    dialog.close();
    trigger?.focus();
  }

  closeButton.addEventListener("click", close);
  zoomInButton.addEventListener("click", () => setScale(scale * 1.35));
  zoomOutButton.addEventListener("click", () => setScale(scale / 1.35));
  zoomResetButton.addEventListener("click", resetTransform);

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener("close", () => {
    zoomImage.removeAttribute("src");
    resetTransform();
    pointers.clear();
  });

  zoomImage.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      setScale(scale * Math.exp(-event.deltaY * 0.0012));
    },
    { passive: false },
  );

  zoomImage.addEventListener("dblclick", () => {
    if (scale > 1) resetTransform();
    else setScale(2.2);
  });

  zoomImage.addEventListener("pointerdown", (event) => {
    zoomImage.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    lastX = event.clientX;
    lastY = event.clientY;
    if (pointers.size === 2) {
      const [first, second] = [...pointers.values()];
      pinchDistance = Math.hypot(first.x - second.x, first.y - second.y);
    }
  });

  zoomImage.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size === 2) {
      const [first, second] = [...pointers.values()];
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      if (pinchDistance > 0) setScale(scale * (distance / pinchDistance));
      pinchDistance = distance;
      return;
    }

    if (scale > 1 && pointers.size === 1) {
      translateX += event.clientX - lastX;
      translateY += event.clientY - lastY;
      applyTransform();
    }
    lastX = event.clientX;
    lastY = event.clientY;
  });

  function releasePointer(event: PointerEvent) {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinchDistance = 0;
    if (pointers.size === 1) {
      const [remaining] = [...pointers.values()];
      lastX = remaining.x;
      lastY = remaining.y;
    }
  }
  zoomImage.addEventListener("pointerup", releasePointer);
  zoomImage.addEventListener("pointercancel", releasePointer);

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
      resetTransform();
      zoomImage.src = image.currentSrc || image.getAttribute("data-animated-src") || image.src;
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
