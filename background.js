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

// A swipe over an embedded frame is passed on to the page around it.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.type !== "frame-swipe" || !sender.tab) return;
  chrome.tabs.sendMessage(sender.tab.id, message, { frameId: 0 }).catch(() => {});
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (!tab?.id) return;
  const go = command === "backwardGesture" ? chrome.tabs.goBack(tab.id) : chrome.tabs.goForward(tab.id);
  go.catch(() => {}); // nothing to go to
});
