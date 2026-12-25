// The arrow has to be seen, however quick the user is, but nobody should have to wait for it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sleep } from "../browser.mjs";

// Notes when frames were drawn with the arrow in the page, across every page in the tab, and how long
// the page stayed after the last movement or key.
const RECORD = `<script>
  let last;
  for (const type of ["keydown", "mouseup", "wheel"]) addEventListener(type, (event) => (last = event.timeStamp), true);
  addEventListener("pagehide", () => { if (last) sessionStorage.wait = performance.now() - last; });
  new MutationObserver((all) => {
    for (const { addedNodes } of all) for (const node of addedNodes) {
      if (node.localName !== "swipeback-arrow") continue;
      const frame = (time) => {
        if (!node.isConnected) return;
        sessionStorage.last = performance.timeOrigin + time;
        sessionStorage.first ??= sessionStorage.last;
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
  }).observe(document, { childList: true, subtree: true });
</script>`;
const FLICK = [20, 70, 90, 60, 40, 20];
const WAYS = {
  "a quick flick": (tab, sign) => tab.wheel(FLICK.map((dx) => [dx * sign]), { every: 8 }),
  "Alt + arrow": (tab, sign) => tab.key(sign < 0 ? "ArrowLeft" : "ArrowRight"),
  "a mouse button": (tab, sign) => tab.button(sign < 0 ? "back" : "forward"),
};

export default function (lab) {
  async function openPages(options) {
    const pages = Array.from({ length: 3 }, (_, i) => lab.server.url(lab.server.add(`<p>${i + 1}${RECORD}`, options)));
    const tab = await lab.browser.open("about:blank");
    for (const url of pages) await tab.goto(url);
    tab.go = async (act, page) => {
      await sleep(900); // longer than any arrow
      await tab.evaluate("sessionStorage.clear()");
      await act();
      await tab.waitFor(`location.href === "${pages[page - 1]}" && document.readyState === "complete"`);
      await sleep(900);
      return tab.evaluate("({ ...sessionStorage })");
    };
    return tab;
  }

  for (const [way, press] of Object.entries(WAYS)) {
    for (const [kind, options] of [["still in memory", {}], ["that load again", { status: 404, headers: { "cache-control": "no-store" } }]]) {
      test(`${way}, with pages ${kind}: no waiting, and the arrow is seen`, async () => {
        const tab = await openPages(options);
        for (const [sign, page] of [[-1, 2], [-1, 1], [1, 2]]) {
          const { first, last, wait } = await tab.go(() => press(tab, sign), page);
          assert.ok(wait < 120, `the page stayed for ${wait} ms`);
          assert.ok(last - first > 250, `the arrow showed for ${last - first} ms`);
          assert.equal(await tab.arrow(), null, "and then it goes away");
        }
        assert.deepEqual(tab.errors, []);
        await tab.close();
      });
    }
  }

  test("only what SwipeBack did shows an arrow on the next page", async () => {
    const tab = await openPages({});
    await tab.go(() => tab.key("ArrowLeft"), 2);
    const { first } = await tab.go(() => tab.evaluate("history.back()"), 1);
    assert.equal(first, undefined);
    await tab.close();
  });

  test("still seen when Opera has put the worker to sleep", async () => {
    const tab = await openPages({});
    await sleep(900);
    await lab.browser.stopWorker();
    const { first, last, wait } = await tab.go(() => tab.key("ArrowLeft"), 2);
    assert.ok(wait < 120, `the page stayed for ${wait} ms`);
    assert.ok(last - first > 250, `the arrow showed for ${last - first} ms`);
    await tab.close();
    await lab.browser.startWorker(); // nothing here needed it, but later tests do
  });
}
