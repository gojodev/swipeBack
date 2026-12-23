const { DEFAULTS, siteName } = globalThis.SwipeBack;
const byId = (id) => document.getElementById(id);

const siteToggle = byId("site-toggle");
const animationsToggle = byId("animations-toggle");
const distances = document.getElementsByName("distance");

async function start() {
  byId("version").textContent = `v${chrome.runtime.getManifest().version}`;

  const settings = await chrome.storage.sync.get(DEFAULTS);
  animationsToggle.checked = settings.animationsEnabled;
  for (const option of distances) option.checked = option.value === settings.swipeDistance;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  const problem = await startIn(tab.id);
  if (problem) showUnavailable(tab, problem);
  else showSite(tab, settings);
}

// If SwipeBack isn't in the page yet, start it there. That saves the user a reload.
// Returns what went wrong, if anything.
async function startIn(tabId) {
  if (await answers(tabId)) return "";
  try {
    const [{ js: files }] = chrome.runtime.getManifest().content_scripts;
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files });
  } catch (error) {
    return error.message;
  }
  return (await answers(tabId)) ? "" : "SwipeBack didn't start";
}

function answers(tabId) {
  return chrome.tabs.sendMessage(tabId, { type: "status" }, { frameId: 0 }).then(
    (response) => Boolean(response?.active),
    () => false
  );
}

function showSite(tab, { disabledSites }) {
  // Local files have no site to switch off.
  const site = URL.canParse(tab.url) ? siteName(new URL(tab.url).hostname) : "";
  byId("site").hidden = false;
  byId("site-name").textContent = site || "this page";
  byId("site-name").title = site; // long names are cut off
  siteToggle.hidden = !site;
  siteToggle.checked = !disabledSites.includes(site);
  showSiteState();

  siteToggle.addEventListener("change", async () => {
    showSiteState();
    const stored = await chrome.storage.sync.get(DEFAULTS);
    const others = stored.disabledSites.filter((name) => name !== site);
    chrome.storage.sync.set({ disabledSites: siteToggle.checked ? others : [...others, site] });
  });
}

function showSiteState() {
  byId("site").classList.toggle("on", siteToggle.checked);
  byId("site-state").textContent = siteToggle.checked ? "On for" : "Off for";
}

function showUnavailable(tab, problem) {
  // Opera blocks extensions on Google and other search engines unless the user allows it.
  const isSearchPage = navigator.userAgent.includes("OPR/") && problem.includes("ExtensionsSettings policy");
  byId("unavailable").hidden = false;
  byId("search-page").hidden = !isSearchPage;
  byId("blocked").hidden = isSearchPage;
  byId("settings-button").addEventListener("click", () => {
    chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
  });

  const go = (button, move) => {
    button.addEventListener("click", () => {
      move(tab.id).then(
        () => window.close(),
        () => (button.disabled = true) // no page in that direction
      );
    });
  };
  go(byId("back-button"), (id) => chrome.tabs.goBack(id));
  go(byId("forward-button"), (id) => chrome.tabs.goForward(id));
}

animationsToggle.addEventListener("change", () => {
  chrome.storage.sync.set({ animationsEnabled: animationsToggle.checked });
});

for (const option of distances) {
  option.addEventListener("change", () => chrome.storage.sync.set({ swipeDistance: option.value }));
}

start();
