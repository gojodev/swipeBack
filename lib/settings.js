// Settings shared by the popup and the pages. Stored in chrome.storage.sync.
(() => {
  const DEFAULTS = {
    animationsEnabled: true,
    swipeDistance: "normal",
    disabledSites: [],
  };

  // How far the fingers must travel, in the same pixels the browser uses for scrolling.
  const DISTANCES = { short: 100, normal: 150, long: 250 };

  // "www.example.com" and "example.com" count as the same site.
  function siteName(hostname) {
    return hostname.replace(/^www\./, "");
  }

  globalThis.SwipeBack = { ...globalThis.SwipeBack, DEFAULTS, DISTANCES, siteName };
})();
