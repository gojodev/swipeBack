// The real popup, and what its settings do to open pages.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sleep, until } from "../browser.mjs";

export default function (lab) {
  const inPopup = async (tab, use, options) => {
    const popup = await lab.browser.popup(tab, options);
    const result = await use(popup);
    await popup.evaluate("window.close()").catch(() => {});
    await sleep(150);
    return result;
  };
  const click = (id) => (popup) => popup.evaluate(`document.getElementById("${id}").click()`);
  const read = (popup) => popup.evaluate("document.querySelector('main > :not([hidden])').innerText.replace(/\\s+/g, ' ').trim()");
  const frame = () => `<iframe id=here style="width:600px;height:300px" src="${lab.server.url(lab.server.add("<p>a frame"), "localhost")}"></iframe>`;

  test("switching a site off and on again", () =>
    lab.visit(frame(), { host: "www.shop.localhost", settle: 500 }, async (tab) => {
      await inPopup(tab, async (popup) => {
        assert.match(await read(popup), /^on for shop\.localhost$/i);
        await click("site-toggle")(popup);
        assert.match(await read(popup), /^off for shop\.localhost$/i);
      });
      await tab.swipe(-30);
      await sleep(200);
      await tab.swipe(-30, { on: "#here" });
      assert.equal(await tab.outcome("stay"), "stay");
      await inPopup(tab, click("site-toggle"));
      await tab.swipe(-30);
      assert.equal(await tab.outcome("back"), "back");
    }));

  for (const [distance, tooShort, enough] of [["short", 3, 4], ["long", 7, 10], ["normal", 4, 7]]) {
    test(`swipe distance: ${distance}`, () =>
      lab.visit("<p>hello", {}, async (tab) => {
        await inPopup(tab, click(distance));
        await tab.swipe(-30, { events: tooShort });
        assert.equal(await tab.outcome("stay"), "stay");
        await tab.swipe(-30, { events: enough });
        assert.equal(await tab.outcome("back"), "back");
      }));
  }

  test("hiding the arrow, over a frame too", () =>
    lab.visit(frame(), { settle: 500 }, async (tab) => {
      await inPopup(tab, click("animations-toggle"));
      await tab.swipe(-30, { on: "#here", events: 4 });
      assert.equal(await tab.arrow(), null);
      await tab.swipe(-30, { on: "#here", events: 6 });
      assert.equal(await tab.outcome("back"), "back");
      await inPopup(tab, click("animations-toggle"));
      await tab.swipe(-30, { events: 4 });
      assert.notEqual(await tab.arrow(), null);
      await sleep(500);
    }));

  for (const [way, press] of [["Alt + arrow", (tab) => tab.key("ArrowLeft")], ["mouse button", (tab) => tab.button("back")]]) {
    for (const [setting, toggle] of [["the arrow hidden", "animations-toggle"], ["the site switched off", "site-toggle"]]) {
      test(`${way}, with ${setting}: goes back without it`, () =>
        lab.visit("<p>hello", {}, async (tab) => {
          await tab.evaluate(`new MutationObserver(() => { if (document.querySelector("swipeback-arrow")) document.cookie = "seen=1"; }).observe(document.documentElement, { childList: true })`);
          await inPopup(tab, click(toggle));
          await press(tab);
          assert.equal(await tab.outcome("back"), "back");
          assert.equal(await tab.arrow(), null);
          assert.equal(await tab.evaluate("document.cookie"), "");
          await inPopup(tab, click(toggle));
        }));
    }
  }

  test("a page where SwipeBack isn't running yet works as soon as the popup opens", () =>
    lab.visit("<p>hello", {}, async (tab) => {
      await tab.evaluate("document.dispatchEvent(new Event('swipeback:teardown'))");
      await tab.swipe(-30);
      assert.equal(await tab.outcome("stay"), "stay");
      assert.match(await inPopup(tab, read), /^on for 127\.0\.0\.1$/i);
      await tab.swipe(-30);
      assert.equal(await tab.outcome("back"), "back");
    }));

  test("search pages, where Opera blocks extensions, come with an explanation", async () => {
    const tab = await lab.browser.open("about:blank");
    // This can't load without a connection, but Opera goes by the address.
    tab.send("Page.navigate", { url: "https://www.google.com/search?q=swipe" });
    await tab.waitFor("location.protocol === 'chrome-error:'");
    const popup = await lab.browser.popup(tab);
    assert.match(await read(popup), /switch on Allow access to search page results/);
    await click("settings-button")(popup);
    const isSettings = ({ url }) => url.endsWith(`://extensions/?id=${lab.browser.extensionId}`);
    await until(async () => (await lab.browser.targets("page")).some(isSettings), 3000, "SwipeBack's settings");
    await tab.close();
  });

  test("where SwipeBack can't run, the popup shows just the settings", async () => {
    const pdf = lab.server.url(lab.server.add("%PDF-1.4", { type: "application/pdf" }));
    for (const url of [pdf, "chrome://version/"]) {
      const tab = await lab.browser.open(lab.server.url("/before"));
      await tab.goto(url);
      await inPopup(tab, async (popup) => {
        await sleep(500);
        assert.match(await read(popup), /^swipe distance/i);
      }, { card: false });
      await tab.close();
    }
  });
}
