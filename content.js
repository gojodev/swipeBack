// Runs in every page and frame. Listens for sideways swipes and goes back or forward.
// Alt + arrow keys and the mouse's back and forward buttons get the same arrow.
(() => {
  const { DEFAULTS, DISTANCES, siteName, SwipeRecognizer, ScrollWatcher, Indicator, ancestors, elementsUnder } =
    globalThis.SwipeBack;

  const QUIET_MS = 150; // a gap this long means the fingers were lifted and momentum has run out
  const SETTLE_MS = 400; // time for leftover momentum to reach a page we have just arrived on
  const TEARDOWN_EVENT = "swipeback:teardown"; // versions before 2.0 listen for this name too

  const isTop = window === window.top;
  const isMac = navigator.platform.startsWith("Mac"); // where Alt + arrows move through text
  const life = new AbortController();
  const indicator = new Indicator();

  let settings = null; // until they have been read
  let settingsLoaded = null; // a promise, once they have been asked for
  let watcher = null;
  let lastEvent = null;
  let lastTime = 0;
  let restTimer;
  let aroundFrame = null;
  let pressTimer;

  const recognizer = new SwipeRecognizer({
    getThreshold,
    isClaimed: (direction, travel) => watcher.claims(direction, travel, lastEvent.event),
    onStart: (direction) => {
      watcher = new ScrollWatcher(elementsUnder(lastEvent.path, lastEvent.event), lastEvent.event);
      report("start", direction);
    },
    onProgress: (direction, travel) => report("progress", direction, travel),
    onTrigger: (direction) => report("trigger", direction),
    onCancel: () => report("cancel"),
  });

  function onWheel(event) {
    // Pages sometimes send made-up wheel events to scroll themselves. Those aren't fingers.
    if (!event.isTrusted) return;
    const path = event.composedPath();
    // Wait until the page's own listeners have run, to see whether it used the event itself.
    setTimeout(() => handleWheel(event, path));
  }

  function handleWheel(event, path) {
    if (life.signal.aborted) return;
    // The extension was removed or switched off while this tab stayed open.
    if (!chrome.runtime?.id) return stop();
    if (!settingsLoaded) loadSettings();
    // Goes by when events happened, not when they got here, because a busy page receives them late.
    if (event.timeStamp - lastTime > QUIET_MS) endGesture();
    lastTime = event.timeStamp;
    lastEvent = { event, path };
    clearTimeout(restTimer);
    restTimer = setTimeout(rest, QUIET_MS);

    const { deltaX, deltaY, defaultPrevented } = event;
    recognizer.push({
      // Smooth-scrolling scripts take over anything with vertical movement in it. That says nothing
      // about sideways swipes, so leave those out instead of giving up on the whole gesture.
      dx: defaultPrevented && deltaY !== 0 ? 0 : deltaX,
      dy: deltaY,
      blocked: (defaultPrevented && deltaY === 0) || isBusy(event),
    });
  }

  // Nothing goes back or forward until the user's own settings are known.
  function getThreshold() {
    return settings ? DISTANCES[settings.swipeDistance] ?? DISTANCES.normal : Infinity;
  }

  // Moments when sideways movement means something else.
  function isBusy(event) {
    return (
      event.ctrlKey || // pinch zoom arrives as ctrl + wheel
      event.shiftKey ||
      event.altKey ||
      event.metaKey ||
      event.buttons !== 0 || // selecting text or dragging
      isOff()
    );
  }

  function isSiteOff() {
    const host = isTop ? location.hostname : topHostname();
    return settings?.disabledSites.includes(siteName(host));
  }

  function isOff() {
    return (
      isSiteOff() ||
      window.visualViewport?.scale > 1.01 || // zoomed in, so swiping pans around; always 1 inside a frame
      Boolean(document.fullscreenElement) || // videos and games
      Boolean(document.pointerLockElement)
    );
  }

  function topHostname() {
    const origin = [...(location.ancestorOrigins ?? [])].at(-1);
    return URL.canParse(origin) ? new URL(origin).hostname : "";
  }

  function pressedDirection(event) {
    if (!event.isTrusted) return; // made up by the page
    if (event.type === "mouseup") return { 3: "back", 4: "forward" }[event.button];
    if (isMac || !event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
    return { ArrowLeft: "back", ArrowRight: "forward" }[event.key];
  }

  function onPress(event) {
    const direction = pressedDirection(event);
    if (!direction || isSiteOff()) return;
    if (!chrome.runtime?.id) return stop();
    // The browser goes back or forward by itself, unless one of the page's own listeners stops it.
    pressTimer = setTimeout(() => {
      if (event.defaultPrevented) return;
      passOn(direction);
      report("press", direction);
    });
  }

  // Nothing has come in for a while. The next event will tell whether the gesture is really over.
  function rest() {
    if (recognizer.state === "swiping") report("cancel");
    if (!watcher) return;
    watcher.rest();
    report("rest");
  }

  function endGesture() {
    recognizer.quiet();
    watcher?.finish(lastTime);
    watcher = null;
  }

  // Momentum from a swipe carries over to the page it leads to, where it must not count again.
  function expectMomentum() {
    endGesture();
    recognizer.ignoreUntilQuiet();
    lastTime = performance.now() + SETTLE_MS - QUIET_MS;
  }

  // Frames hand their swipes to the page they sit in, which knows what is around them.
  function report(phase, direction, travel) {
    if (isTop) return act(phase, direction, travel);
    if (!chrome.runtime?.id) return stop();
    chrome.runtime.sendMessage({ type: "frame-swipe", phase, direction, travel }).catch(() => {});
  }

  function onFrameSwipe({ phase, direction, travel }) {
    if (phase === "rest") return aroundFrame?.rest();
    if (phase === "press") return press(direction);
    if (phase === "start") {
      const frame = document.querySelector("iframe:hover, frame:hover");
      aroundFrame = new ScrollWatcher(frame ? ancestors(frame) : []);
    }
    if (phase !== "cancel" && (isOff() || aroundFrame?.claims(direction, travel ?? 0))) return indicator.hide();
    act(phase, direction, travel);
  }

  function act(phase, direction, travel) {
    if (phase === "progress") {
      if (settings?.animationsEnabled) indicator.show(direction, travel, !canNavigate(direction));
    } else if (phase === "cancel") {
      indicator.hide();
    } else if (phase === "trigger") {
      navigate(direction);
    } else if (phase === "press") {
      press(direction);
    }
  }

  // There are no fingers to follow, so the arrow slides in by itself.
  async function press(direction) {
    await settingsLoaded; // a key can come before them on a page that has just opened
    if (settings.animationsEnabled && !isSiteOff()) indicator.slideIn(direction, !canNavigate(direction));
  }

  function navigate(direction) {
    if (!canNavigate(direction)) return indicator.hide();
    indicator.commit();
    passOn(direction, Indicator.SLIDE_MS); // it is all the way in already
    history[direction]();
  }

  // The next page is often there before the arrow could be seen. Rather than keep the user waiting,
  // leave a note, so that the arrow carries on over there.
  function passOn(direction, head = 0) {
    chrome.storage.session.set({ arrow: { direction, start: Date.now() - head } }).catch(() => {});
  }

  async function carryOn() {
    if (!isTop || !chrome.runtime?.id) return;
    const nextFrame = new Promise(requestAnimationFrame); // nothing can be seen before that
    const note = chrome.storage.session.get("arrow").catch(() => ({}));
    const [{ arrow }] = await Promise.all([note, nextFrame, settingsLoaded]);
    if (!arrow || life.signal.aborted || !settings.animationsEnabled || isSiteOff()) return;
    indicator.carryOn(arrow.direction, Date.now() - arrow.start);
  }

  // Only says no when that is certain: a page can't see history entries that belong to other sites.
  function canNavigate(direction) {
    if (history.length === 1) return false;
    const { navigation } = window;
    if (!navigation || navigation.entries().length !== history.length) return true;
    return direction === "back" ? navigation.canGoBack : navigation.canGoForward;
  }

  function loadSettings() {
    chrome.storage.onChanged.addListener(onSettingsChanged);
    settingsLoaded = chrome.storage.sync.get(DEFAULTS).then(
      (stored) => (settings = stored),
      () => (settings = DEFAULTS)
    );
  }

  function onSettingsChanged(changes, area) {
    if (area !== "sync") return;
    settings = { ...settings };
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (key in DEFAULTS) settings[key] = newValue ?? DEFAULTS[key];
    }
  }

  function onMessage(message, sender, sendResponse) {
    // A PDF opens in the browser's own viewer, which keeps every movement to itself.
    if (message.type === "status") sendResponse({ active: document.contentType !== "application/pdf" });
    else if (message.type === "frame-swipe") onFrameSwipe(message);
  }

  function stop() {
    life.abort();
    clearTimeout(restTimer);
    clearTimeout(pressTimer);
    indicator.remove();
    try {
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.storage.onChanged.removeListener(onSettingsChanged);
    } catch {
      // The extension is already gone, and its listeners with it.
    }
  }

  function onPageShow({ persisted }) {
    if (!persisted) return;
    expectMomentum();
    carryOn();
  }

  function onPageHide() {
    indicator.remove();
    clearTimeout(pressTimer); // or it would go off when the user returns
  }

  function listen() {
    const { signal } = life;
    document.addEventListener(TEARDOWN_EVENT, stop, { signal });
    window.addEventListener("wheel", onWheel, { passive: true, signal });
    window.addEventListener("keydown", onPress, { capture: true, signal });
    window.addEventListener("mouseup", onPress, { capture: true, signal });
    window.addEventListener("pagehide", onPageHide, { signal });
    window.addEventListener("pageshow", onPageShow, { signal });
  }

  // Retire any copy left behind by an update before taking over.
  document.dispatchEvent(new Event(TEARDOWN_EVENT));
  listen();
  // A page that rewrites itself with document.write() loses all of its listeners, ours included.
  const rewrites = new MutationObserver(listen);
  rewrites.observe(document, { childList: true });
  life.signal.addEventListener("abort", () => rewrites.disconnect());

  const [arrival] = performance.getEntriesByType("navigation");
  if (!isTop || arrival?.type === "back_forward") expectMomentum();
  if (isTop) {
    chrome.runtime.onMessage.addListener(onMessage);
    loadSettings(); // frames wait until they see a swipe, because most never do
    if (arrival?.type === "back_forward") carryOn();
  }
})();
