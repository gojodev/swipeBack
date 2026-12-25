// SwipeBack must not change, cover or break the pages it runs in.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sleep, until } from "../browser.mjs";

export default function (lab) {
  const page = (name, body, run) => test(name, () => lab.visit(body, {}, run));

  page("adds nothing until you swipe, and cleans up when you stop", "<p>hello", async (tab) => {
    const count = () => tab.evaluate("document.querySelectorAll('*').length");
    const original = await count();
    const swipe = tab.swipe(-30, { events: 4 });
    await until(async () => /^back\b/.test(await tab.arrow()), 1000, "the arrow");
    await swipe;
    await sleep(700);
    assert.equal(await tab.arrow(), null);
    assert.equal(await count(), original);
  });

  page("keeps a site's own arrows and styles", `<button id=leftArrow class="arrowLeft delay1">prev</button><button id=rightArrow class="arrowRight">next</button>`, async (tab) => {
    await tab.swipe(-30, { events: 3 });
    await sleep(600);
    assert.equal(await tab.evaluate("document.querySelectorAll('#leftArrow, #rightArrow').length"), 2);
    assert.equal(await tab.evaluate("getComputedStyle(leftArrow).rotate + getComputedStyle(leftArrow).transform + getComputedStyle(leftArrow).animationDelay"), "nonenone0s");
  });

  page("never blocks a click, not even during a swipe", `<style>body{margin:0}a{display:block;height:20px}</style>${"<a href=#>link</a>".repeat(60)}`, async (tab) => {
    const covered = `(() => { for (let x = 1; x < document.documentElement.clientWidth; x += 9) for (let y = 1; y < innerHeight; y += 9) if (document.elementFromPoint(x, y)?.localName !== "a") return x + "," + y; return "nothing"; })()`;
    assert.equal(await tab.evaluate(covered), "nothing");
    await tab.swipe(-30, { events: 4 });
    assert.notEqual(await tab.arrow(), null);
    assert.equal(await tab.evaluate(covered), "nothing");
  });

  page("draws the arrow above open dialogs, and swiping still works there", `<dialog id=box>a dialog</dialog><script>box.showModal()</script>`, async (tab) => {
    await tab.swipe(-30, { events: 3 });
    assert.equal(await tab.evaluate("document.querySelector('swipeback-arrow').matches(':popover-open')"), true);
    await tab.swipe(-30, { events: 5 });
    assert.equal(await tab.outcome("back"), "back");
  });
}
