// The extension's worker, and updating and removing the extension while pages are open.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sleep, until } from "../browser.mjs";

export default function (lab) {
  const steps = "history.pushState(1, ''); history.pushState(2, ''); history.pushState(3, '')";

  test("keyboard shortcuts", () =>
    lab.visit("<p>hello", {}, async (tab) => {
      const url = await tab.evaluate("location.href");
      const worker = await lab.browser.worker();
      // Opera handles the keys themselves, so this starts from the moment it passes them on.
      const press = (command) => worker.evaluate(`chrome.tabs.query({}).then((tabs) => chrome.commands.onCommand.dispatch("${command}", tabs.find((tab) => tab.url === "${url}")))`);
      await press("forwardGesture");
      assert.match(await tab.arrow(), /^forward slide/);
      assert.equal(await tab.outcome("forward"), "forward");
      await tab.evaluate("history.back()");
      await tab.waitFor(`location.pathname === '${tab.pathname}'`);
      await press("backwardGesture");
      assert.equal(await tab.outcome("back"), "back");
    }));

  test("a swipe over a frame wakes the extension up", () =>
    lab.visit(`<iframe id=here style="width:600px;height:300px" src="${lab.server.url(lab.server.add("<p>frame"), "localhost")}"></iframe>`, { settle: 500 }, async (tab) => {
      await lab.browser.stopWorker();
      await tab.swipe(-30, { on: "#here", events: 14 });
      assert.equal(await tab.outcome("back"), "back");
    }));

  test("an update takes over in open pages, and one swipe still goes back once", () =>
    lab.visit("<p>open during the update", { reuse: false }, async (tab) => {
      await tab.evaluate(steps);
      // Without developer mode, Opera switches an unpacked extension off when it reloads.
      const settings = await lab.browser.open("chrome://extensions");
      await settings.evaluate("chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })");
      const helper = await lab.browser.extensionPage({ fresh: true });
      helper.evaluate("chrome.runtime.reload()").catch(() => {});
      // How long this takes depends on how many windows are open. Swipes too short to count show when it's done.
      await sleep(300);
      await until(async () => {
        await sleep(300); // or it would be one long swipe
        await tab.swipe(-30, { events: 4 });
        return tab.arrow();
      }, 10000, "the new version");
      await sleep(600);
      assert.equal(await tab.evaluate("history.state"), 3);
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
