// Works out whether something on the page should get a sideways movement instead of SwipeBack.
(() => {
  // Layouts often overflow by a few pixels by accident. Nobody scrolls that on purpose.
  const MIN_RANGE = 10;
  // After scrolling something sideways, people often flick again to be sure they reached the end.
  // Swipes over it are ignored for this long after the last movement. A flick that moved nothing
  // only adds a little more, so a second, deliberate swipe still works.
  const GUARD_MS = 950;
  const GUARD_AGAIN_MS = 550;
  // Share of the swipe the content must move along with before we call it scrolling.
  const FOLLOW_RATIO = 0.3;

  let guard = { element: null, until: 0 };

  // Where things that scroll sideways were left. The browser has already scrolled a little by the time
  // we get to look, so without this a box that had only a few pixels to go would seem to have none.
  const leftAt = new WeakMap();
  const HEAD_START_PX = 100; // more than this wasn't the fingers, but the site moving it
  const SNAP_MS = 800; // carousels take a moment to snap into place

  function startOf(element) {
    const now = element.scrollLeft;
    const before = leftAt.get(element) ?? now;
    return Math.abs(now - before) <= HEAD_START_PX ? before : now;
  }

  function ancestors(element) {
    const path = [];
    for (let node = element; node; node = node.assignedSlot ?? node.parentNode ?? node.host) {
      if (node instanceof Element) path.push(node);
    }
    return path;
  }

  // Every element under the pointer, innermost first, including inside web components.
  function elementsUnder(path, { clientX, clientY }) {
    let innermost = path.find((node) => node instanceof Element);
    // The event's own path stops at closed shadow roots, but extensions may look inside them.
    while (innermost instanceof HTMLElement) {
      const root = globalThis.chrome?.dom?.openOrClosedShadowRoot?.(innermost);
      const inner = root?.elementFromPoint(clientX, clientY);
      if (!inner || inner.getRootNode() !== root) break;
      innermost = inner;
    }
    return ancestors(innermost);
  }

  // Right-to-left content starts at 0 and scrolls towards negative numbers.
  function scrollsFromRight(element, style) {
    if (element.scrollLeft !== 0) return element.scrollLeft < 0;
    if (!style.writingMode.startsWith("horizontal")) return style.writingMode.endsWith("rl");
    const reversed = style.display.endsWith("flex") && style.flexDirection === "row-reverse";
    return (style.direction === "rtl") !== reversed;
  }

  // Position on the screen rather than in the window, so it also shows when the page around a frame
  // is what moves.
  function screenLeft(element, event) {
    const frameLeft = event ? event.screenX - event.clientX : 0;
    return element.getBoundingClientRect().left + frameLeft;
  }

  // This is how a site asks browsers not to navigate on a swipe. Many sites switch it off in every
  // direction only to stop the page from bouncing, so that doesn't count.
  function optsOut({ overscrollBehaviorX, overscrollBehaviorY }) {
    return overscrollBehaviorX !== "auto" && overscrollBehaviorY === "auto";
  }

  class ScrollWatcher {
    constructor(elements, event) {
      const { documentElement: html, body } = document;
      const page = document.scrollingElement ?? html;
      const htmlStyle = getComputedStyle(html);
      const bodyStyle = body && getComputedStyle(body);
      // The page itself scrolls the way <html> says, or <body> when <html> leaves it alone.
      const bodyDecides = Boolean(body) && htmlStyle.overflowX === "visible";
      const { overflowX } = bodyDecides ? bodyStyle : htmlStyle;

      this.elements = elements;
      this.target = elements[0];
      this.targetLeft = this.target && screenLeft(this.target, event);
      this.siteOptedOut = optsOut(htmlStyle) || (bodyDecides && optsOut(bodyStyle));
      this.items = [];

      for (const element of elements) {
        if (element === page || element === html || (element === body && bodyDecides)) continue;
        const style = getComputedStyle(element);
        // A text field reports "clip" but still scrolls when its text is too long.
        const scrolls = /auto|scroll/.test(style.overflowX) || element.localName === "input";
        this.add(element, style, scrolls, scrolls && style.overscrollBehaviorX !== "auto");
      }
      this.add(page, bodyStyle ?? htmlStyle, !/hidden|clip/.test(overflowX), false);
    }

    add(element, style, scrolls, contained) {
      const range = element.scrollWidth - element.clientWidth;
      if (range <= MIN_RANGE) return;
      this.items.push({
        element,
        scrolls,
        start: startOf(element),
        min: scrollsFromRight(element, style) ? -range : 0,
        contained,
      });
    }

    claims(direction, travel, event) {
      if (this.siteOptedOut || this.isAppCanvas()) return true;
      this.claimedBy ??=
        this.guarded(event) ?? this.scrolling(direction) ?? this.following(direction, travel, event);
      return Boolean(this.claimedBy);
    }

    guarded(event) {
      const element = event?.timeStamp < guard.until ? guard.element.deref() : null;
      return element && this.elements.includes(element) ? { element } : null;
    }

    scrolling(direction) {
      return this.items.find(
        (item) =>
          item.contained ||
          Math.abs(item.element.scrollLeft - item.start) > 1 ||
          (item.scrolls && this.room(item, direction) >= 1)
      );
    }

    // Whatever is under the pointer moves along with the fingers, so this gesture is already in use.
    // That covers carousels that move without real scrolling, and pages that scroll around a frame.
    following(direction, travel, event) {
      if (!this.target?.isConnected) return null;
      const moved = screenLeft(this.target, event) - this.targetLeft;
      const along = direction === "back" ? moved : -moved;
      const follows = along > MIN_RANGE && along > travel * FOLLOW_RATIO;
      return follows ? { element: this.target.parentElement ?? this.target, moved: true } : null;
    }

    // The fingers have stopped, perhaps only for a moment.
    rest() {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        for (const { element } of this.items) leftAt.set(element, element.scrollLeft);
      }, SNAP_MS);
    }

    // The gesture is over. Its last movement was at the given time.
    finish(time) {
      if (!this.claimedBy) return;
      const { element, start, moved = start !== undefined && element.scrollLeft !== start } = this.claimedBy;
      guard = { element: new WeakRef(element), until: time + (moved ? GUARD_MS : GUARD_AGAIN_MS) };
    }

    room({ element, min }, direction) {
      const range = element.scrollWidth - element.clientWidth;
      const position = element.scrollLeft - min;
      return direction === "back" ? position : range - position;
    }

    // A canvas that fills the view is a game, a map or an editor. Leaving it could lose progress.
    isAppCanvas() {
      if (!(this.target instanceof HTMLCanvasElement)) return false;
      const { width, height } = this.target.getBoundingClientRect();
      return width >= innerWidth / 2 && height >= innerHeight / 2;
    }
  }

  globalThis.SwipeBack = { ...globalThis.SwipeBack, ScrollWatcher, ancestors, elementsUnder };
})();
