// One swipe is one page, no matter how long it is or how slow the site.
import assert from "node:assert/strict";
import { test } from "node:test";
import { flick, sleep } from "../browser.mjs";

// Browsers keep recent pages in memory and bring them back at once, but never error pages. Those
// load again, which is when leftover momentum and slow sites could cause trouble.
const RELOADS = { status: 404, headers: { "cache-control": "no-store" } };

export default function (lab) {
  async function visitAll(count, options) {
    const pages = Array.from({ length: count }, (_, i) => lab.server.add(`<h1>${i + 1}</h1><script>loaded = Math.random()</script>`, options));
    const tab = await lab.browser.open("about:blank");
    tab.pages = pages;
    tab.loaded = [];
    for (const page of pages) {
      await tab.goto(lab.server.url(page));
      tab.loaded.push(await tab.evaluate("loaded"));
    }
    await sleep(500);
    tab.number = async () => pages.indexOf(await tab.evaluate("location.pathname")) + 1;
    tab.settled = (number, delay = 0) =>
      tab.waitFor(`location.pathname === '${pages[number - 1]}' && document.readyState === 'complete'`, 4000 + delay).then(() => sleep(700 + delay));
    return tab;
  }

  // Far longer than needed, with momentum that carries on into the next page.
  const longSwipe = (tab) => tab.wheel([...Array(25).fill([-30]), ...flick(-1)]);

  for (const [name, options, delay = 0] of [
    ["a very long swipe to a page still in memory", {}],
    ["a very long swipe to a page that loads again", RELOADS],
    ["a very long swipe to a slow page", RELOADS, 500],
  ]) {
    test(name, async () => {
      // A computer that is short on memory makes the browser forget the pages it kept. The swipe has to
      // be right even then, but it takes another try to see one that does lead to a page in memory.
      for (let tries = 1; ; tries++) {
        const tab = await visitAll(4, options);
        lab.server.slowDown(tab.pages[2], delay);
        await longSwipe(tab);
        await tab.settled(3, delay);
        assert.equal(await tab.number(), 3);
        assert.deepEqual(tab.errors, []);
        const loadedAgain = (await tab.evaluate("loaded")) !== tab.loaded[2];
        await tab.close();
        if (loadedAgain === (options.status === 404)) break;
        assert.ok(tries < 5, `the page ${loadedAgain ? "never stayed in memory" : "never loaded again"}`);
      }
    });
  }

  test("swiping again because a slow page hasn't left yet", async () => {
    const tab = await visitAll(4, RELOADS);
    lab.server.slowDown(tab.pages[2], 1500);
    await tab.swipe(-30);
    await sleep(250);
    await tab.swipe(-30);
    assert.ok(lab.server.waiting.has(tab.pages[2]), "the page left too soon for this test to mean anything");
    await tab.settled(3, 1600);
    assert.equal(await tab.number(), 3);
    await tab.close();
  });

  test("back twice, then forward again", async () => {
    const tab = await visitAll(4);
    for (const [dx, page] of [[-30, 3], [-30, 2], [30, 3]]) {
      await tab.swipe(dx);
      await tab.settled(page);
      assert.equal(await tab.number(), page);
    }
    await tab.close();
  });

  test("back and forward between different sites", async () => {
    const urls = ["127.0.0.1", "localhost", "127.0.0.1"].map((host) => lab.server.url(lab.server.add("<h1>site"), host));
    const tab = await lab.browser.open("about:blank");
    for (const url of urls) await tab.goto(url);
    await sleep(500);
    for (const [dx, url] of [[-30, urls[1]], [-30, urls[0]], [30, urls[1]]]) {
      await tab.swipe(dx);
      await tab.waitFor(`location.href === '${url}' && document.readyState === 'complete'`);
      await sleep(700);
      assert.equal(await tab.evaluate("location.href"), url);
    }
    assert.deepEqual(tab.errors, []);
    await tab.close();
  });

  test("inside a single-page app that freezes while it changes page", async () => {
    const freeze = `addEventListener("popstate", () => { const end = Date.now() + 300; while (Date.now() < end); })`;
    await lab.visit(`<script>${freeze}</script>`, {}, async (tab) => {
      await tab.evaluate("for (let i = 1; i <= 5; i++) history.pushState(i, '')");
      await longSwipe(tab);
      await sleep(900);
      assert.equal(await tab.evaluate("history.state"), 4);
    });
  });

  test("nothing to go back to", async () => {
    const tab = await lab.browser.open(lab.server.url("/before"));
    await sleep(500);
    assert.equal(await tab.evaluate("history.length"), 1);
    await tab.swipe(-30, { events: 5 });
    assert.match(await tab.arrow(), /\bend\b/);
    await tab.swipe(-30, { events: 5 });
    await sleep(700);
    assert.equal(await tab.evaluate("location.pathname"), "/before");
    assert.equal(await tab.arrow(), null);
    assert.deepEqual(tab.errors, []);
    await tab.close();
  });

  test("nothing to go forward to", async () => {
    const tab = await visitAll(2);
    await tab.swipe(30);
    await sleep(700);
    assert.equal(await tab.number(), 2);
    assert.deepEqual(tab.errors, []);
    await tab.close();
  });
}
