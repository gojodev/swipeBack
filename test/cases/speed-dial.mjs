// Opera's own pages, where no extension can run. Going there must stay as seamless as Opera makes it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sleep, until } from "../browser.mjs";

const SPEED_DIAL = "chrome://startpageshared/";
const WAYS = {
  "a swipe": (tab) => tab.swipe(-30),
  "Alt + arrow": (tab) => tab.key("ArrowLeft"),
  "the mouse button": (tab) => tab.button("back"),
};

export default function (lab) {
  const where = async (tab) => {
    const { currentIndex, entries } = await tab.send("Page.getNavigationHistory");
    return entries[currentIndex].url;
  };
  // In the middle of changing pages the browser has no answer yet.
  const reach = async (tab, url) => {
    await until(() => where(tab).then((now) => now === url, () => false), 5000, url);
    await sleep(700);
  };
  const goto = async (tab, url) => {
    tab.send("Page.navigate", { url }).catch(() => {});
    await reach(tab, url);
  };

  for (const [way, back] of Object.entries(WAYS)) {
    test(`${way} back to the Speed Dial leads to Opera's own page, and stays there`, async () => {
      const site = lab.server.url(lab.server.add("<p>site"));
      const tab = await lab.browser.open("about:blank");
      await goto(tab, SPEED_DIAL);
      await goto(tab, site);
      await back(tab);
      await reach(tab, SPEED_DIAL);
      const { entries } = await tab.send("Page.getNavigationHistory");
      assert.deepEqual(entries.slice(-2).map(({ url }) => url), [SPEED_DIAL, site], "nothing was added to the history");
      // SwipeBack is back at work on the way out. Opera handles its keys itself there, out of a test's reach.
      await tab.send("Page.navigateToHistoryEntry", { entryId: entries.at(-1).id });
      await reach(tab, site);
      await tab.swipe(-30, { events: 4 });
      assert.match(await tab.arrow(), /^back\b/);
      assert.deepEqual(tab.errors, []);
      await tab.close();
    });
  }
}
