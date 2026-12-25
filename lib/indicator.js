// The arrow that slides in from the edge while you swipe.
// It is only in the page during a swipe, and lives in a shadow root, so it can't clash with the
// site's own styles or ids, cover its links, or be restyled by it.
(() => {
  const SIZE = 64;
  const RING = 2 * Math.PI * 29;
  const SLIDE_MS = 120;
  const CARRY_MS = 250; // on the next page
  const EXIT_MS = 220;
  const COMMIT_MS = 800; // on a slow connection the old page lingers; don't leave the arrow stuck on it

  const CSS = `
    :host {
      all: initial !important;
      position: fixed !important;
      inset: 0 !important;
      display: block !important;
      overflow: clip !important;
      pointer-events: none !important;
      z-index: 2147483647 !important;
    }
    .glow {
      position: absolute;
      top: calc(50% - 220px);
      left: 0;
      width: 150px;
      height: 440px;
      background: radial-gradient(farthest-side at 0 50%, rgb(128 128 128 / 0.42), rgb(128 128 128 / 0.14) 55%, transparent);
      opacity: var(--progress);
    }
    .forward .glow { left: auto; right: 0; transform: scaleX(-1); }
    .chip {
      position: absolute;
      top: calc(50% - ${SIZE / 2}px);
      left: 22px;
      width: ${SIZE}px;
      height: ${SIZE}px;
      border-radius: 50%;
      background: rgb(10 10 10 / 0.92);
      box-shadow: 0 0 0 1px rgb(255 255 255 / 0.2), 0 10px 30px rgb(0 0 0 / 0.38);
      transform: translateX(calc((var(--progress) - 1) * 92px));
    }
    .forward .chip { left: auto; right: 22px; transform: translateX(calc((1 - var(--progress)) * 92px)); }
    svg { display: block; width: 100%; height: 100%; }
    .forward svg { transform: scaleX(-1); }
    .track, .ring, .arrow { fill: none; stroke-linecap: round; stroke-linejoin: round; }
    .track { stroke: rgb(255 255 255 / 0.12); stroke-width: 3; }
    .ring {
      stroke: url(#accent);
      stroke-width: 3;
      stroke-dasharray: ${RING};
      stroke-dashoffset: calc(${RING}px * (1 - var(--travel)));
      transform: rotate(-90deg);
      transform-origin: center;
    }
    .fill { fill: url(#accent); opacity: 0; }
    .arrow { stroke: #fff; stroke-width: 3.5; }

    .end .ring, .end .glow { display: none; }
    .end .arrow { stroke: rgb(255 255 255 / 0.38); }

    .slide .chip { animation: slide-in ${SLIDE_MS}ms ease-out; }
    .forward.slide .chip { animation-name: slide-in-right; }
    .slide .ring { animation: fill-up ${SLIDE_MS}ms ease-out var(--early); }
    .slide .glow { animation: fade-in ${SLIDE_MS}ms var(--early); }
    @keyframes slide-in { from { transform: translateX(-92px); } }
    @keyframes slide-in-right { from { transform: translateX(92px); } }
    @keyframes fill-up { from { stroke-dashoffset: ${RING}px; } }
    @keyframes fade-in { from { opacity: 0; } }

    .commit .fill { opacity: 1; transition: opacity 0.12s; }
    .commit .arrow { stroke: #0a0a0a; }
    .commit .chip, .forward.commit .chip { animation: pop 0.3s ease-out; }
    /* First all the way in, then the rest. --age skips what the previous page has shown. */
    .slide { --early: calc(-1 * var(--age, 0ms)); --then: calc(${SLIDE_MS}ms - var(--age, 0ms)); }
    .slide.commit .chip { animation: slide-in ${SLIDE_MS}ms ease-out var(--early), pop 0.3s ease-out var(--then); }
    .forward.slide.commit .chip { animation-name: slide-in-right, pop; }
    .slide.commit .fill { animation: light-up 0.12s var(--then) both; }
    .slide.commit .arrow { animation: darken 0.12s var(--then) both; }
    @keyframes light-up { from { opacity: 0; } }
    @keyframes darken { from { stroke: #fff; } }
    @keyframes pop { 40% { scale: 1.16; } }

    .leave .chip, .leave .glow { transition: transform ${EXIT_MS}ms ease-in, opacity ${EXIT_MS}ms; opacity: 0; }

    @media (prefers-reduced-motion: reduce) {
      .chip, .forward .chip { transform: none; opacity: var(--progress); }
      .commit .chip, .forward.commit .chip { animation: none; }
      .slide .chip, .forward.slide .chip, .slide.commit .chip, .forward.slide.commit .chip { animation: fade-in ${SLIDE_MS}ms var(--early); }
    }
  `;

  function svg(name, attributes, ...children) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    element.append(...children);
    return element;
  }

  function drawArrow() {
    const accent = svg(
      "linearGradient",
      { id: "accent", x1: 0, y1: 0, x2: 1, y2: 1 },
      svg("stop", { offset: 0, "stop-color": "#ffffff" }),
      svg("stop", { offset: 1, "stop-color": "#969696" })
    );
    return svg(
      "svg",
      { viewBox: `0 0 ${SIZE} ${SIZE}` },
      svg("defs", {}, accent),
      svg("circle", { class: "track", cx: 32, cy: 32, r: 29 }),
      svg("circle", { class: "fill", cx: 32, cy: 32, r: 31 }),
      svg("circle", { class: "ring", cx: 32, cy: 32, r: 29 }),
      svg("path", { class: "arrow", d: "M41 32H23M31 23l-9 9 9 9" })
    );
  }

  // Plain createElement() doesn't make HTML elements in XML files.
  function html(name, className = "") {
    const element = document.createElementNS("http://www.w3.org/1999/xhtml", name);
    element.className = className;
    return element;
  }

  class Indicator {
    static SLIDE_MS = SLIDE_MS;

    // deadEnd: there is no page to go to, so the arrow only peeks out and never fills up.
    show(direction, travel, deadEnd = false, parent = document.documentElement) {
      // Raw SVG and XML files have no place to draw an HTML arrow.
      if (!(document.documentElement instanceof HTMLElement)) return;
      if (!this.host?.isConnected) this.mount(parent);
      clearTimeout(this.timer);
      this.view.className = `${direction}${deadEnd ? " end" : ""}`;
      const progress = 1 - (1 - travel) ** 2;
      this.view.style.setProperty("--progress", deadEnd ? progress * 0.6 : progress);
      this.view.style.setProperty("--travel", travel);
      this.view.style.removeProperty("--age");
    }

    // The whole way in without fingers. At a dead end it leaves again by itself.
    slideIn(direction, deadEnd) {
      this.show(direction, 1, deadEnd);
      if (!this.host) return;
      this.view.classList.add("slide");
      if (deadEnd) this.timer = setTimeout(() => this.hide(), 3 * SLIDE_MS);
      else this.commit();
    }

    // Goes on where the arrow on the previous page was after so many milliseconds. On a slow connection
    // it was seen there and has gone.
    carryOn(direction, age) {
      if (age > COMMIT_MS) return;
      this.show(direction, 1, false, document.body ?? document.documentElement);
      if (!this.host) return;
      this.view.style.setProperty("--age", `${age}ms`);
      this.view.classList.add("slide", "commit");
      this.timer = setTimeout(() => this.hide(), CARRY_MS);
    }

    commit() {
      if (!this.host) return;
      clearTimeout(this.timer);
      this.view.classList.add("commit");
      this.timer = setTimeout(() => this.hide(), COMMIT_MS);
    }

    hide() {
      if (!this.host) return;
      clearTimeout(this.timer);
      this.view.classList.add("leave");
      this.view.style.setProperty("--progress", 0);
      this.timer = setTimeout(() => this.remove(), EXIT_MS);
    }

    remove() {
      clearTimeout(this.timer);
      this.host?.remove();
      this.host = null;
    }

    mount(parent) {
      this.host = html("swipeback-arrow");
      const root = this.host.attachShadow({ mode: "closed" });
      // A constructed stylesheet works even where the site's security policy forbids inline styles.
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet];
      this.view = html("div");
      const chip = html("div", "chip");
      chip.append(drawArrow());
      this.view.append(html("div", "glow"), chip);
      root.append(this.view);

      this.host.setAttribute("aria-hidden", "true");
      this.host.popover = "manual";
      // Next to <body>, not inside it, because many sites replace everything in <body>. A page that is still
      // starting up may trip over that, so there it does go inside.
      parent.append(this.host);
      // A popover is drawn above everything else, open dialogs included.
      this.host.showPopover?.();
    }
  }

  globalThis.SwipeBack = { ...globalThis.SwipeBack, Indicator };
})();
