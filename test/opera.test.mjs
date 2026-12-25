// Runs SwipeBack in a real Opera GX. The cases themselves are in the cases folder.
import { after, before, describe } from "node:test";
import { Lab } from "./browser.mjs";
import arrow from "./cases/arrow.mjs";
import history from "./cases/history.mjs";
import ignores from "./cases/ignores.mjs";
import lifecycle from "./cases/lifecycle.mjs";
import page from "./cases/page.mjs";
import presses from "./cases/presses.mjs";
import settings from "./cases/settings.mjs";
import speedDial from "./cases/speed-dial.mjs";
import unusual from "./cases/unusual.mjs";
import works from "./cases/works.mjs";

const lab = new Lab();
describe("as installed", () => {
  before(() => lab.start());
  after(() => lab.stop());

  describe("side by side", { concurrency: 6 }, () => {
    for (const addCases of [history, works, unusual, ignores, page]) addCases(lab);
  });

  // These change things for every page at once.
  describe("one at a time", () => {
    arrow(lab);
    presses(lab);
    settings(lab);
    speedDial(lab);
    lifecycle(lab);
  });
});
