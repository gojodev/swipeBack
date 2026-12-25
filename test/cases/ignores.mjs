// Movements that must never leave the page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { flick, LONG_TEXT, sleep } from "../browser.mjs";

const scroller = (style, text = LONG_TEXT, attributes = "") =>
  `<div id=here ${attributes} style="width:600px;overflow-x:auto;white-space:nowrap;padding:20px 0;${style}">${text}</div>`;

// Scrolls something sideways past its end in one go, and checks that it really got there.
async function flickPastStart(tab, element = "document.querySelector('#here')") {
  await tab.evaluate(`${element}.scrollLeft = 150`);
  await tab.flick(-1, { on: "#here" });
  await sleep(150);
  assert.equal(await tab.evaluate(`${element}.scrollLeft`), 0);
}

export default function (lab) {
  function stays(name, body, act, options = {}) {
    test(name, () =>
      lab.visit(typeof body === "function" ? body() : body, options, async (tab) => {
        await act(tab);
        assert.equal(await tab.outcome("stay"), "stay");
      })
    );
  }

  // Reading text that runs off the side
  stays("scrolling a code block back to its start and overshooting", scroller(""), flickPastStart);
  stays("scrolling a code block to its end and overshooting", scroller(""), async (tab) => {
    await tab.evaluate("document.querySelector('#here').scrollLeft = 1e6; document.querySelector('#here').scrollLeft -= 150");
    await tab.flick(1, { on: "#here" });
  });
  stays("one more flick to be sure it is at the start", scroller(""), async (tab) => {
    await tab.evaluate("here.scrollLeft = 150");
    await tab.wheel([...flick(-1), 600, ...flick(-1)], { on: "#here" });
  });
  stays("quick flicks, one after another", scroller(""), async (tab) => {
    await tab.evaluate("here.scrollLeft = 150");
    await tab.wheel([...flick(-1), 300, ...flick(-1), 300, ...flick(-1), 300, ...flick(-1)], { on: "#here" });
  });
  stays("a code block with only a few pixels left to scroll, after a pause to read", scroller(""), async (tab) => {
    await tab.evaluate("here.scrollLeft = 150");
    await tab.swipe(-15, { on: "#here", events: 9 });
    await sleep(1500);
    assert.equal(await tab.evaluate("here.scrollLeft"), 15);
    await tab.flick(-1, { on: "#here" });
  });
  stays("a long web address in a text field", `<input id=here value="${LONG_TEXT}" style="width:400px">`, flickPastStart);
  stays("a text box that doesn't wrap", `<textarea id=here wrap=off style="width:400px;height:120px">${LONG_TEXT}</textarea>`, flickPastStart);
  stays("a wide table", `<div id=here style="width:600px;overflow:auto"><table><tr>${`<td style="min-width:300px">cell`.repeat(9)}</table></div>`, flickPastStart);
  stays("a whole page that is wider than the window", `<div id=here style="width:3000px;height:400px;background:#def">wide`, (tab) => flickPastStart(tab, "document.scrollingElement"));
  stays("text inside a web component", `<x-card id=here style="display:block;width:600px"></x-card><script>here.attachShadow({mode:"open"}).innerHTML=\`<div style="overflow-x:auto;white-space:nowrap;padding:20px 0">${LONG_TEXT}</div>\`</script>`, (tab) => flickPastStart(tab, "document.querySelector('#here').shadowRoot.firstChild"));
  stays("text inside a closed web component", `<x-card id=here style="display:block;width:600px"></x-card><script>const root=here.attachShadow({mode:"closed"});root.innerHTML=\`<div style="overflow-x:auto;white-space:nowrap;padding:20px 0">${LONG_TEXT}</div>\`;here.box=root.firstChild</script>`, (tab) => flickPastStart(tab, "document.querySelector('#here').box"));
  stays("a scrolling box inside another one", `<div id=outer style="width:700px;overflow-x:auto"><div style="width:2000px">${scroller("")}`, async (tab) => {
    await tab.evaluate("outer.scrollLeft = 150");
    await tab.flick(-1, { on: "#here" });
  });
  stays("right-to-left text, which scrolls the other way", scroller("", LONG_TEXT, "dir=rtl"), async (tab) => {
    await tab.swipe(-30, { on: "#here" });
    await tab.waitFor("here.scrollLeft < -100");
  });
  stays("a reversed row of cards", `<div id=here style="display:flex;flex-direction:row-reverse;width:600px;overflow-x:auto">${`<div style="flex:none;width:400px;height:100px">card</div>`.repeat(5)}</div>`, (tab) => tab.swipe(-30, { on: "#here" }));
  stays("vertical Japanese-style text", `<div id=here style="writing-mode:vertical-rl;width:600px;height:200px;overflow-x:auto">${LONG_TEXT.repeat(4)}</div>`, (tab) => tab.swipe(-30, { on: "#here" }));
  stays("a snapping carousel", `<div id=here style="display:flex;width:600px;overflow-x:auto;scroll-snap-type:x mandatory">${`<div style="flex:none;width:600px;height:200px;scroll-snap-align:start">slide</div>`.repeat(4)}</div>`, async (tab) => {
    await tab.evaluate("here.scrollLeft = 600");
    await tab.flick(-1, { on: "#here" });
  });
  stays("a carousel that moves without real scrolling", `<div style="overflow:hidden;width:600px"><div id=here style="width:3000px;height:200px;background:#def;translate:-1000px"></div></div><script>let x=-1000;here.addEventListener("wheel",e=>{x=Math.min(0,x-e.deltaX);here.style.translate=x+"px"},{passive:true})</script>`, (tab) => tab.wheel(Array(12).fill([-30])));
  stays("a box that asks to keep its scrolling to itself", scroller("overscroll-behavior-x:contain"), async (tab) => {
    await sleep(1100);
    await tab.swipe(-30, { on: "#here" });
  });
  stays("a page that freezes halfway through", `${scroller("")}<script>let froze;here.addEventListener("scroll",()=>{if(froze||here.scrollLeft>0)return;froze=1;const end=Date.now()+400;while(Date.now()<end);})</script>`, async (tab) => {
    await tab.evaluate("here.scrollLeft = 150");
    await tab.wheel(Array(45).fill([-20]), { on: "#here" });
  });
  stays("text inside a frame", () => `<iframe id=here style="width:700px;height:200px" src="${lab.server.url(lab.server.add(`<body style="margin:0">${scroller("height:150px")}<script>here.scrollLeft=150</script>`), "localhost")}"></iframe>`, (tab) => tab.flick(-1, { on: "#here" }), { settle: 500 });
  stays("a frame inside a wide box", () => `<div id=outer style="width:600px;overflow-x:auto"><div style="width:2000px"><iframe id=here style="width:600px;height:200px" src="${lab.server.url(lab.server.add("<p>frame"), "localhost")}"></iframe></div></div>`, async (tab) => {
    await tab.evaluate("outer.scrollLeft = 300");
    await tab.swipe(-20, { on: "#here", events: 14 });
  }, { settle: 500 });

  // From the same site, because made-up mouse movements don't tell a page that a frame from elsewhere is under the pointer.
  stays("a frame in a wide box with only a few pixels left to scroll, after a pause to read", () => `<div id=outer style="width:600px;overflow-x:auto"><div style="width:2000px"><iframe id=here style="width:600px;height:200px" src="${lab.server.add("<p>frame")}"></iframe></div></div>`, async (tab) => {
    await tab.evaluate("outer.scrollLeft = 150");
    await tab.swipe(-15, { on: "#here", events: 9 });
    await sleep(1500);
    await tab.flick(-1, { on: "#here" });
  }, { settle: 500 });

  // Other uses of the touchpad
  const tall = `<div style="height:20000px">tall`;
  stays("scrolling down while drifting sideways", tall, (tab) => tab.swipe(-8, { dy: 40, events: 50 }));
  stays("moving diagonally", tall, (tab) => tab.swipe(-25, { dy: 25, events: 20 }));
  stays("a swipe that is too short", tall, (tab) => tab.swipe(-30, { events: 4 }));
  stays("two short swipes with a pause between them", tall, async (tab) => {
    await tab.swipe(-30, { events: 4 });
    await sleep(350);
    await tab.swipe(-30, { events: 4 });
  });
  // Sent in one go, because a pause between the two would make them separate swipes.
  stays("changing your mind and swiping back again", tall, (tab) => tab.wheel([...Array(4).fill([-30]), ...Array(14).fill([30])]));
  stays("one notch of a mouse wheel", tall, (tab) => tab.wheel([[-240]]));
  stays("pinch to zoom", tall, (tab) => tab.swipe(-30, { modifiers: 2 }));
  stays("shift and scroll", tall, (tab) => tab.swipe(-30, { modifiers: 8 }));
  stays("Alt and scroll", tall, (tab) => tab.swipe(-30, { modifiers: 1 }));
  stays("the Windows or Command key and scroll", tall, (tab) => tab.swipe(-30, { modifiers: 4 }));
  stays("selecting text with the button held down", tall, (tab) => tab.swipe(-30, { buttons: 1 }));
  stays("moving around while zoomed in", tall, async (tab) => {
    await tab.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
    await tab.waitFor("visualViewport.scale > 1.9");
    await tab.swipe(-30);
  }, { reuse: false });
  stays("moving around while zoomed in, over a frame", () => `<iframe style="position:fixed;inset:0;width:100vw;height:100vh" src="${lab.server.url(lab.server.add("<p>frame"), "localhost")}"></iframe>`, async (tab) => {
    await tab.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
    await tab.waitFor("visualViewport.scale > 1.9");
    await tab.swipe(-30, { events: 14 });
  }, { settle: 500, reuse: false });
  stays("a game that has captured the pointer", `<div id=here style="background:teal">game`, async (tab) => {
    await tab.evaluate("here.requestPointerLock()", { userGesture: true });
    await tab.waitFor("document.pointerLockElement");
    await tab.swipe(-30);
  }, { reuse: false });
  stays("a full-screen video", `<div id=here style="background:teal">video`, async (tab) => {
    await tab.evaluate("here.requestFullscreen()", { userGesture: true });
    await tab.waitFor("document.fullscreenElement");
    await sleep(200);
    await tab.swipe(-30);
  }, { reuse: false });
  stays("a game or editor that fills the page", `<body style="margin:0"><canvas id=here style="width:100vw;height:100vh">`, (tab) => tab.swipe(-30, { on: "#here" }));
  stays("a map that handles the touchpad itself", `<div id=here style="width:600px;height:300px;background:#def"></div><script>here.addEventListener("wheel",e=>e.preventDefault(),{passive:false})</script>`, (tab) => tab.swipe(-30, { on: "#here" }));
  stays("an app that starts listening late", tall, async (tab) => {
    await tab.evaluate(`addEventListener("wheel",e=>e.preventDefault(),{passive:false})`);
    await tab.swipe(-30);
  });
  stays("a site that switches swipe navigation off", `<style>html{overscroll-behavior-x:none}</style>${tall}`, (tab) => tab.swipe(-30));
  stays("a site that switches swipe navigation off on its <body>", `<style>body{overscroll-behavior-x:none}</style>${tall}`, (tab) => tab.swipe(-30));
  stays("a frame in a site that switches swipe navigation off", () => `<style>html{overscroll-behavior-x:none}</style><iframe id=here style="width:600px;height:300px" src="${lab.server.url(lab.server.add("<p>frame"), "localhost")}"></iframe>`, (tab) => tab.swipe(-30, { on: "#here", events: 14 }), { settle: 500 });
  stays("made-up events sent by a script", tall, (tab) => tab.evaluate(`for(let i=0;i<20;i++)document.body.dispatchEvent(new WheelEvent("wheel",{deltaX:-60,bubbles:true}))`));
}
