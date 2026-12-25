// Alt + arrow keys and the mouse's back and forward buttons, which get the same arrow as a swipe.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sleep, until } from "../browser.mjs";

const WAYS = {
  "Alt + arrow": (tab, direction, options) => tab.key(direction === "back" ? "ArrowLeft" : "ArrowRight", options),
  "mouse button": (tab, direction, options) => tab.button(direction, options),
};

export default function (lab) {
  const page = (name, body, run, options = {}) =>
    test(name, () => lab.visit(typeof body === "function" ? body() : body, options, run));
  // Every state the arrow goes through, as the page sees it come and go.
  const RECORD = `<p>hello<script>
    seen = 0;
    new MutationObserver((all) => { for (const { addedNodes } of all) for (const node of addedNodes) if (node.localName === "swipeback-arrow") seen++; })
      .observe(document.documentElement, { childList: true });
  </script>`;

  for (const [way, press] of Object.entries(WAYS)) {
    for (const direction of ["back", "forward"]) {
      page(`${way}, ${direction}: the arrow shows, then one step`, "<p>hello", async (tab) => {
        press(tab, direction);
        await until(async () => (await tab.arrow().catch(() => null))?.startsWith(`${direction} slide`), 1000, "the arrow");
        assert.equal(await tab.outcome(direction), direction);
      });
    }

    page(`${way}: the page uses it itself`, `<p>hello<script>for (const type of ["keydown", "mouseup"]) addEventListener(type, (event) => event.preventDefault())</script>`, async (tab) => {
      await press(tab, "back");
      assert.equal(await tab.arrow(), null);
      assert.equal(await tab.outcome("stay"), "stay");
    });

    page(`${way}: the page keeps it to itself, but doesn't use it`, RECORD.replace("<script>", `<script>for (const type of ["keydown", "mouseup"]) document.addEventListener(type, (event) => event.stopPropagation());`), async (tab) => {
      await press(tab, "back");
      assert.equal(await tab.outcome("back"), "back");
    });

    page(`${way}: inside a frame from another site`, () => `<iframe id=here style="width:600px;height:300px" src="${lab.server.url(lab.server.add("<body style='height:200px'><input autofocus>"), "localhost")}"></iframe>`, async (tab) => {
      const point = await tab.pointAt("#here");
      for (const type of ["mousePressed", "mouseReleased"]) await tab.input("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
      assert.equal(await tab.evaluate("document.activeElement.id"), "here");
      press(tab, "back", { on: "#here" });
      await until(async () => (await tab.arrow().catch(() => null))?.startsWith("back slide"), 1000, "the arrow");
      assert.equal(await tab.outcome("back"), "back");
    }, { settle: 500 });

    test(`${way}: nothing to go to`, async () => {
      const tab = await lab.browser.open(lab.server.url("/before"));
      await sleep(500);
      await press(tab, "back");
      assert.match(await tab.arrow(), /^back end slide/);
      await sleep(900);
      assert.equal(await tab.arrow(), null);
      assert.equal(await tab.evaluate("location.pathname"), "/before");
      assert.deepEqual(tab.errors, []);
      await tab.close();
    });

    test(`${way}: twice quickly is two pages, and coming back leads nowhere else`, async () => {
      const pages = Array.from({ length: 4 }, (_, i) => lab.server.add(`<h1>${i + 1}`));
      const tab = await lab.browser.open("about:blank");
      for (const pathname of pages) await tab.goto(lab.server.url(pathname));
      await sleep(300);
      const number = async () => pages.indexOf(await tab.evaluate("location.pathname")) + 1;
      await Promise.all([press(tab, "back"), sleep(40).then(() => press(tab, "back"))]);
      await tab.waitFor(`location.pathname === '${pages[1]}'`);
      await sleep(500);
      assert.equal(await number(), 2);
      for (const page of [3, 4]) {
        await press(tab, "forward");
        await tab.waitFor(`location.pathname === '${pages[page - 1]}'`);
        await sleep(700);
        assert.equal(await number(), page);
      }
      assert.deepEqual(tab.errors, []);
      await tab.close();
    });
  }

  for (const [name, options] of [["Shift", { modifiers: 9 }], ["Ctrl", { modifiers: 3 }], ["no Alt", { modifiers: 0 }]]) {
    page(`an arrow key with ${name} shows nothing`, RECORD, async (tab) => {
      await tab.key("ArrowLeft", options);
      await sleep(200);
      if ((await tab.evaluate("location.pathname")) === tab.pathname) assert.equal(await tab.evaluate("seen"), 0);
    });
  }

  page("Alt + arrow while typing in a text field", "<input id=here value=text>", async (tab) => {
    await tab.evaluate("here.focus()");
    await tab.key("ArrowLeft");
    assert.equal(await tab.outcome("back"), "back");
  });

  page("the left mouse button is left alone", RECORD, async (tab) => {
    await tab.button("left");
    await sleep(200);
    assert.equal(await tab.evaluate("seen"), 0);
    assert.equal(await tab.outcome("stay"), "stay");
  });

  page("made-up events from the page are left alone", RECORD, async (tab) => {
    await tab.evaluate(`dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true })); dispatchEvent(new MouseEvent("mouseup", { button: 3 }))`);
    await sleep(200);
    assert.equal(await tab.evaluate("seen"), 0);
    assert.equal(await tab.outcome("stay"), "stay");
  });
}
