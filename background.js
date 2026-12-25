const CONTENT_FILES = chrome.runtime.getManifest().content_scripts[0].js;

// Tabs that are already open keep the old version, or none at all, until they are reloaded.
// Bring them up to date straight away.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== "install" && reason !== "update") return;
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"], discarded: false });
  for (const tab of tabs) {
    chrome.scripting
      .executeScript({ target: { tabId: tab.id, allFrames: true }, files: CONTENT_FILES })
      .catch(() => {}); // some pages, such as extension stores, are off limits
  }
});

// A page that a swipe or a key led to shows the rest of the arrow. It reads which one it was from here,
// because the worker may be asleep.
chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" });
chrome.runtime.onStartup.addListener(() => {}); // starts the worker with the browser, for the line above

// A swipe over an embedded frame, or a key pressed in one, is passed on to the page around it.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.type !== "frame-swipe" || !sender.tab) return;
  chrome.tabs.sendMessage(sender.tab.id, message, { frameId: 0 }).catch(() => {});
});

// SwipeBack's own shortcuts.
chrome.commands.onCommand.addListener((command, tab) => {
  if (!tab?.id) return;
  const direction = command === "backwardGesture" ? "back" : "forward";
  const move = direction === "back" ? chrome.tabs.goBack(tab.id) : chrome.tabs.goForward(tab.id);
  move.catch(() => {}); // nothing to go to
  chrome.storage.session.set({ arrow: { direction, start: Date.now() } });
  chrome.tabs.sendMessage(tab.id, { type: "frame-swipe", phase: "press", direction }, { frameId: 0 }).catch(() => {});
});
