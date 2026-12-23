// Updating and removing the extension while pages are open.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sleep } from "../browser.mjs";

export default function (lab) {
  const steps = "history.pushState(1, ''); history.pushState(2, ''); history.pushState(3, '')";

  test("an update takes over in open pages, and one swipe still goes back once", () =>
    lab.visit("<p>open during the update", { reuse: false }, async (tab) => {
      await tab.evaluate(steps);
      // Without developer mode, Opera switches an unpacked extension off when it reloads.
      const settings = await lab.browser.open("chrome://extensions");
      await settings.evaluate("chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })");
      const helper = await lab.browser.extensionPage({ fresh: true });
      helper.evaluate("chrome.runtime.reload()").catch(() => {});
      await sleep(1500);
      await tab.swipe(-30);
      await sleep(600);
      assert.equal(await tab.evaluate("history.state"), 2);
      assert.deepEqual(tab.errors, []);
    }));

  test("removing the extension stops it in open pages", () =>
    lab.visit("<p>open during the removal", { reuse: false }, async (tab) => {
      await tab.evaluate(steps);
      const helper = await lab.browser.extensionPage({ fresh: true });
      helper.evaluate("chrome.management.uninstallSelf()").catch(() => {});
      await sleep(800);
      await tab.swipe(-30);
      await sleep(500);
      assert.equal(await tab.evaluate("history.state"), 3);
      assert.deepEqual(tab.errors, []);
    }));
}
