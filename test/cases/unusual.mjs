// Swipes that must also work on unusual pages.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sleep } from "../browser.mjs";

export default function (lab) {
  function goes(direction, name, body, act, options = {}) {
    test(name, () =>
      lab.visit(typeof body === "function" ? body() : body, options, async (tab) => {
        await (act ? act(tab) : tab.swipe(direction === "back" ? -30 : 30));
        assert.equal(await tab.outcome(direction), direction);
      })
    );
  }

  goes("back", "after the site replaced its whole <body>", "<p>old", async (tab) => {
    await tab.evaluate(`document.body.replaceWith(Object.assign(document.createElement("body"),{innerHTML:"<p>new"}))`);
    await tab.swipe(-30);
  });
  goes("back", "after the site rewrote the document", "<p>old", async (tab) => {
    await tab.evaluate(`document.open();document.write("<!doctype html><p>rewritten");document.close()`);
    await sleep(100);
    await tab.swipe(-30);
  });
  goes("back", "a strict content security policy", "<p>locked down", undefined, { headers: { "content-security-policy": "default-src 'none'; require-trusted-types-for 'script'" } });
  goes("back", "a site that hides everything it doesn't know", "<style>html>*:not(head):not(body),body *{display:none!important}</style><p>hello");
  goes("back", "an old page without a doctype", `<style>html,body{overflow:auto;height:100%}</style><p>quirks`, undefined, { doctype: false });
  goes("back", "a plain text file", "just text", undefined, { type: "text/plain" });
  goes("back", "an SVG file", `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="teal"/></svg>`, undefined, { type: "image/svg+xml" });
  goes("back", "an XML file", "<note><to>you</to></note>", undefined, { type: "text/xml" });
  goes("back", "the page zoomed to 200%", "<p>hello", async (tab) => {
    const helper = await lab.browser.extensionPage();
    const url = await tab.evaluate("location.href");
    await helper.evaluate(`chrome.tabs.query({url:"http://127.0.0.1/*"}).then(all=>chrome.tabs.setZoomSettings(all.find(t=>t.url===${JSON.stringify(url)}).id,{scope:"per-tab"}).then(()=>chrome.tabs.setZoom(all.find(t=>t.url===${JSON.stringify(url)}).id,2)))`);
    await tab.waitFor("devicePixelRatio === 2");
    await tab.swipe(-30);
  }, { reuse: false });
}
