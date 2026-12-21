(() => {
  const roots = document.querySelectorAll(".manacost-board");
  if (roots.length === 0) return;

  const previews = document.createElement("div");
  previews.className = "manacost-board-previews";
  document.body.append(previews);
  const minions = Array.from(roots).flatMap((root) => {
    const lineup = root.querySelector(".manacost-board-lineup");
    const assets = root.querySelector(".manacost-board-assets");
    return JSON.parse(assets.textContent).map((minion) => ({ ...minion, lineup }));
  });
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const usableMotion = () => !reducedMotion.matches && typeof Element.prototype.animate === "function";
  const loadedCards = new Map();

  function loadCard(index) {
    if (!loadedCards.has(index)) {
      const minion = minions[index];
      const image = new Image(minion.cardWidth, minion.cardHeight);
      image.alt = minion.cardAlt;
      image.src = minion.card;
      const loaded = image.decode().then(() => image).catch((error) => {
        loadedCards.delete(index);
        throw error;
      });
      loadedCards.set(index, loaded);
    }
    return loadedCards.get(index);
  }

  const buttons = [];
  let hovered = null;
  let focused = null;
  let pinned = null;
  let current = null;
  let departing = null;
  let timer = 0;
  let selectionRevision = 0;

  function fitPreview(entry) {
    const { cardWidth, cardHeight } = minions[entry.index];
    const anchor = buttons[entry.index].getBoundingClientRect();
    const margin = 8;
    const gap = 4;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const aspect = cardWidth / cardHeight;
    const desiredWidth = Math.min(290, Math.max(0, viewportWidth - margin * 2));
    const desiredHeight = desiredWidth / aspect;
    const above = Math.max(0, anchor.top - margin - gap);
    const below = Math.max(0, viewportHeight - anchor.bottom - margin - gap);
    const placeAbove = above >= desiredHeight || above >= below;
    const space = placeAbove ? above : below;
    const fitBesideAnchor = space >= desiredHeight * 0.72;
    const availableHeight = fitBesideAnchor ? space : Math.max(0, viewportHeight - margin * 2);
    const height = Math.min(desiredHeight, availableHeight);
    const width = height * aspect;
    const anchorX = (anchor.left + anchor.right) / 2;
    const anchorY = (anchor.top + anchor.bottom) / 2;
    const left = Math.max(margin, Math.min(anchorX - width / 2, viewportWidth - width - margin));
    const top = fitBesideAnchor
      ? (placeAbove ? anchor.top - height - gap : anchor.bottom + gap)
      : (viewportHeight - height) / 2;
    const originX = anchorX - left - width / 2;
    const originY = anchorY - top - height / 2;
    const shiftX = Math.max(-28, Math.min(28, originX * .2));
    const shiftY = Math.max(-32, Math.min(32, originY * .22));

    entry.element.style.width = width + "px";
    entry.element.style.left = left + "px";
    entry.element.style.top = top + "px";
    return `translate(${shiftX}px, ${shiftY}px) scale(.86)`;
  }

  function remove(entry) {
    if (!entry) return;
    entry.animation?.cancel();
    entry.element.remove();
    if (departing === entry) departing = null;
  }

  function retireCurrent() {
    remove(departing);
    if (!current) return;
    const entry = current;
    current = null;
    const button = buttons[entry.index];
    button.setAttribute("aria-expanded", "false");
    button.removeAttribute("aria-describedby");
    entry.element.removeAttribute("id");
    entry.element.setAttribute("aria-hidden", "true");
    if (!usableMotion()) {
      remove(entry);
      return;
    }

    // Capture the current frame before interrupting an unfinished reveal.
    const style = getComputedStyle(entry.element);
    const from = { transform: style.transform, opacity: style.opacity };
    entry.animation?.cancel();
    entry.animation = entry.element.animate(
      [from, { transform: fitPreview(entry), opacity: 0 }],
      { duration: 145, easing: "cubic-bezier(.4, 0, .8, .45)", fill: "forwards" }
    );
    departing = entry;
    entry.animation.finished.then(() => remove(entry), () => {});
  }

  function requestedCard() {
    return hovered ?? focused ?? pinned;
  }

  async function showSelection() {
    timer = 0;
    const index = requestedCard();
    const revision = ++selectionRevision;
    if (index === (current?.index ?? null)) return;
    if (index === null) {
      retireCurrent();
      return;
    }

    let image;
    try {
      image = await loadCard(index);
    } catch {
      if (revision === selectionRevision) retireCurrent();
      return;
    }
    if (revision !== selectionRevision || index !== requestedCard()) return;
    retireCurrent();

    const element = document.createElement("figure");
    element.id = "manacost-board-card-preview";
    element.className = "manacost-board-card-preview";
    element.setAttribute("role", "tooltip");
    element.append(image.cloneNode());
    current = { index, element, animation: null };
    const shifted = fitPreview(current);
    previews.append(element);
    buttons[index].setAttribute("aria-expanded", "true");
    buttons[index].setAttribute("aria-describedby", element.id);

    if (usableMotion()) {
      current.animation = element.animate(
        [{ transform: shifted, opacity: 0 }, { transform: "none", opacity: 1 }],
        { duration: 230, easing: "cubic-bezier(.16, .86, .26, 1)" }
      );
    }
  }

  function scheduleSelection(delay = 0) {
    window.clearTimeout(timer);
    if (delay && usableMotion()) {
      timer = window.setTimeout(showSelection, delay);
    } else {
      showSelection();
    }
  }

  function dismiss() {
    hovered = focused = pinned = null;
    scheduleSelection();
  }

  minions.forEach((minion, index) => {
    const button = document.createElement("button");
    button.className = "manacost-board-minion";
    button.type = "button";
    button.setAttribute("aria-label", minion.label);
    button.setAttribute("aria-expanded", "false");

    const portrait = new Image(600, 700);
    portrait.alt = "";
    portrait.src = minion.portrait;
    portrait.loading = "lazy";
    portrait.decoding = "async";
    button.append(portrait);

    button.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch") return;
      hovered = index;
      scheduleSelection(65);
    });
    button.addEventListener("pointerleave", () => {
      if (hovered !== index) return;
      hovered = null;
      scheduleSelection(80);
    });
    button.addEventListener("focus", () => {
      if (!button.matches(":focus-visible")) return;
      focused = index;
      scheduleSelection();
    });
    button.addEventListener("blur", () => {
      if (focused === index) focused = null;
      scheduleSelection();
    });
    button.addEventListener("click", (event) => {
      if (event.pointerType === "mouse" && event.detail > 0) return;
      if (pinned === index) {
        dismiss();
        return;
      }
      pinned = index;
      scheduleSelection();
    });
    buttons.push(button);
    minion.lineup.append(button);
  });

  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest(".manacost-board-minion")) dismiss();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") dismiss();
  });
  function reflow() {
    if (current) fitPreview(current);
  }
  window.addEventListener("resize", reflow);
  window.addEventListener("scroll", reflow);
})();
