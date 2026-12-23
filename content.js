// Runs in every page and frame. Listens for sideways swipes and goes back or forward.
(() => {
  const { DEFAULTS, DISTANCES, siteName, SwipeRecognizer, ScrollWatcher, Indicator, ancestors, elementsUnder } =
    globalThis.SwipeBack;

  const QUIET_MS = 150; // a gap this long means the fingers were lifted and momentum has run out
  const SETTLE_MS = 400; // time for leftover momentum to reach a page we have just arrived on
  const TEARDOWN_EVENT = "swipeback:teardown"; // versions before 2.0 listen for this name too

  const isTop = window === window.top;
  const life = new AbortController();
  const indicator = new Indicator();

  let settings = null; // until they have been read
  let settingsRequested = false;
  let watcher = null;
  let lastEvent = null;
  let lastTime = 0;
  let restTimer;
  let aroundFrame = null;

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
    if (!settingsRequested) loadSettings();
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
      window.visualViewport?.scale > 1.01 || // zoomed in, so swiping pans around
      isOff()
    );
  }

  function isOff() {
    const host = isTop ? location.hostname : topHostname();
    return (
      settings?.disabledSites.includes(siteName(host)) ||
      Boolean(document.fullscreenElement) || // videos and games
      Boolean(document.pointerLockElement)
    );
  }

  function topHostname() {
    const origin = [...(location.ancestorOrigins ?? [])].at(-1);
    return URL.canParse(origin) ? new URL(origin).hostname : "";
  }

  // Nothing has come in for a while. The next event will tell whether the gesture is really over.
  function rest() {
    if (recognizer.state === "swiping") report("cancel");
    watcher?.rest();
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
    }
  }

  function navigate(direction) {
    if (!canNavigate(direction)) return indicator.hide();
    indicator.commit();
    if (direction === "back") history.back();
    else history.forward();
  }

  // Only says no when that is certain: a page can't see history entries that belong to other sites.
  function canNavigate(direction) {
    if (history.length === 1) return false;
    const { navigation } = window;
    if (!navigation || navigation.entries().length !== history.length) return true;
    return direction === "back" ? navigation.canGoBack : navigation.canGoForward;
  }

  function loadSettings() {
    settingsRequested = true;
    chrome.storage.onChanged.addListener(onSettingsChanged);
    chrome.storage.sync.get(DEFAULTS).then(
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
    if (message.type === "status") sendResponse({ active: true });
    else if (message.type === "frame-swipe") onFrameSwipe(message);
  }

  function stop() {
    life.abort();
    clearTimeout(restTimer);
    indicator.remove();
    try {
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.storage.onChanged.removeListener(onSettingsChanged);
    } catch {
      // The extension is already gone, and its listeners with it.
    }
  }

  function onPageShow({ persisted }) {
    if (persisted) expectMomentum();
  }

  function hideArrow() {
    indicator.remove();
  }

  function listen() {
    const { signal } = life;
    document.addEventListener(TEARDOWN_EVENT, stop, { signal });
    window.addEventListener("wheel", onWheel, { passive: true, signal });
    window.addEventListener("pagehide", hideArrow, { signal });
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
  }
})();
