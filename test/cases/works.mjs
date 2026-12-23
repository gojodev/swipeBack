// Swipes that must go back or forward.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LONG_TEXT, sleep } from "../browser.mjs";

export default function (lab) {
  function goes(direction, name, body, act, options = {}) {
    test(name, () =>
      lab.visit(typeof body === "function" ? body() : body, options, async (tab) => {
        await (act ? act(tab) : tab.swipe(direction === "back" ? -30 : 30));
        assert.equal(await tab.outcome(direction), direction);
      })
    );
  }

  goes("back", "left on a plain page", "<p>hello");
  goes("forward", "right on a plain page", "<p>hello");
  goes("back", "a slightly curved swipe", "<p>hello", (tab) => tab.wheel([[-30, 4], [-30, 8], [-30, 12], [-30, 10], [-30, 6], [-30, 2], [-30, 0], [-30, 0]]));
  goes("back", "a slow swipe", "<p>hello", (tab) => tab.swipe(-9, { events: 25, every: 60 }));
  goes("back", "straight after scrolling down, without a pause", `<div style="height:4000px">tall`, async (tab) => {
    await tab.swipe(0, { dy: 40, events: 15 });
    await tab.swipe(-30);
  });
  goes("back", "a page that overflows by a few pixels, like Steam's store", `<body style="margin:0"><div style="width:calc(100vw + 7px)">wide`, async (tab) => {
    await tab.swipe(20, { events: 3 });
    assert.equal(await tab.evaluate("document.scrollingElement.scrollLeft"), 7);
    await sleep(1200);
    await tab.swipe(-30);
  });
  goes("back", "a code block that is already at its start", `<pre id=here style="width:600px;overflow-x:auto">${LONG_TEXT}`, (tab) => tab.swipe(-30, { on: "#here" }));
  goes("back", "a code block that the site itself moved back to its start", `<pre id=here style="width:600px;overflow-x:auto">${LONG_TEXT}`, async (tab) => {
    await tab.swipe(30, { on: "#here" });
    await sleep(1200);
    await tab.evaluate("here.scrollLeft = 0");
    await tab.swipe(-30, { on: "#here" });
  });
  goes("back", "a text field whose text fits", `<input id=here value=short style="width:400px">`, (tab) => tab.swipe(-30, { on: "#here" }));
  goes("forward", "right-to-left text that is already at its start", `<div id=here dir=rtl style="width:600px;overflow-x:auto;white-space:nowrap">${LONG_TEXT}</div>`, (tab) => tab.swipe(30, { on: "#here" }));
  goes("forward", "a reversed row of cards that is already at its start", `<div id=here style="display:flex;flex-direction:row-reverse;width:600px;overflow-x:auto">${`<div style="flex:none;width:400px;height:100px">card</div>`.repeat(5)}</div>`, (tab) => tab.swipe(30, { on: "#here" }));
  goes("forward", "vertical Japanese-style text that is already at its start", `<div id=here style="writing-mode:vertical-rl;width:600px;height:200px;overflow-x:auto">${LONG_TEXT.repeat(4)}</div>`, (tab) => tab.swipe(30, { on: "#here" }));
  goes("back", "a sidebar that keeps vertical scrolling to itself", `<div id=here style="width:300px;height:300px;overflow:auto;overscroll-behavior:contain"><div style="height:2000px">menu`, (tab) => tab.swipe(-30, { on: "#here" }));
  goes("back", "a moving news ticker", `<style>@keyframes t{to{translate:-600px}}#here{width:1200px;animation:t 6s linear infinite}</style><div style="overflow:hidden"><h1 id=here>breaking news`, (tab) => tab.swipe(-30));
  goes("back", "a small chart drawn on a canvas", `<canvas id=here width=300 height=150>`, (tab) => tab.swipe(-30, { on: "#here" }));
  goes("back", "a page with a smooth-scrolling script", `<div style="height:4000px">tall</div><script>addEventListener("wheel",e=>{if(e.deltaY)e.preventDefault()},{passive:false})</script>`, (tab) => tab.wheel(Array(16).fill(0).map((_, i) => [-30, i % 2 ? 0 : 3])));

  goes("back", "a site that only stops its page from bouncing, like Google", `<style>html,body{overscroll-behavior:contain}</style><p>hello`);

  // Frames
  const inner = "<p>inside a frame";
  const frame = (attributes) => `<h1>page</h1><iframe id=here style="width:600px;height:300px" ${attributes}></iframe>`;
  const overFrame = (tab) => tab.swipe(-30, { on: "#here", events: 14 });
  const FRAME = { settle: 500 }; // frames start with a short wait of their own
  goes("back", "over a frame from the same site", () => frame(`src="${lab.server.add(inner)}"`), overFrame, FRAME);
  goes("back", "over a frame from another site", () => frame(`src="${lab.server.url(lab.server.add(inner), "localhost")}"`), overFrame, FRAME);
  goes("back", "over a sandboxed frame, like most ads", () => frame(`sandbox src="${lab.server.url(lab.server.add(inner), "localhost")}"`), overFrame, FRAME);
  goes("back", "over a frame written inline", () => frame(`srcdoc="${inner}"`), overFrame, FRAME);
  goes("back", "over a frame inside a frame", () => {
    const deepest = lab.server.url(lab.server.add(inner));
    return frame(`src="${lab.server.url(lab.server.add(`<body style="margin:0"><iframe src="${deepest}" style="width:600px;height:300px;border:0">`), "localhost")}"`);
  }, overFrame, FRAME);
}
