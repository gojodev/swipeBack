// Tests the swipe logic on its own, without a browser.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import "../lib/gesture.js";

const { SwipeRecognizer } = globalThis.SwipeBack;
const QUIET = "quiet";
const ARRIVE = "arrive"; // on a page that a swipe just led to
const repeat = (count, dx, dy = 0) => Array(count).fill({ dx, dy });

// Feeds movements to a recognizer and returns everything it reported.
function feed(steps, { threshold = 150, isClaimed = () => false } = {}) {
  const log = [];
  const recognizer = new SwipeRecognizer({
    getThreshold: () => threshold,
    isClaimed,
    onStart: () => log.push("start"),
    onProgress: (direction, travel) => assert.ok(travel >= 0 && travel <= 1, `progress was ${travel}`),
    onTrigger: (direction) => log.push(direction),
    onCancel: () => log.push("cancel"),
  });
  for (const step of steps) {
    if (step === QUIET) recognizer.quiet();
    else if (step === ARRIVE) recognizer.ignoreUntilQuiet();
    else recognizer.push(step);
  }
  return log;
}

describe("swipes", () => {
  const cases = {
    "left goes back": [repeat(10, -20), ["start", "back"]],
    "right goes forward": [repeat(10, 20), ["start", "forward"]],
    "a slightly curved swipe": [repeat(10, -20, 5), ["start", "back"]],
    "one event is a mouse wheel": [[{ dx: -500, dy: 0 }, QUIET], ["start", "cancel"]],
    "too short": [[...repeat(7, -20), QUIET], ["start", "cancel"]],
    "exactly far enough": [repeat(2, -75), ["start", "back"]],
    "one long swipe counts once": [repeat(200, -20), ["start", "back"]],
    "two swipes with a pause count twice": [[...repeat(10, -20), QUIET, ...repeat(10, -20)], ["start", "back", "start", "back"]],
    "a pause resets the distance": [[...repeat(7, -20), QUIET, ...repeat(7, -20)], ["start", "cancel", "start"]],
    "turning around halfway": [[...repeat(5, -20), ...repeat(30, 20), QUIET], ["start", "cancel"]],
    "swiping after scrolling down": [[...repeat(20, 0, 30), ...repeat(20, -20)], ["start", "back"]],
    "a slightly curved swipe after scrolling down": [[...repeat(20, 0, 30), ...repeat(20, -20, 2)], ["start", "back"]],
    "shaking sideways after scrolling down": [[...repeat(5, 0, 30), ...Array(10).fill([{ dx: -20, dy: 0 }, { dx: 20, dy: 0 }]).flat()], []],
    "a new swipe after scrolling down in between": [[...repeat(10, -20), ...repeat(5, 0, 30), ...repeat(15, 20)], ["start", "back", "start", "forward"]],
    "scrolling down with a sideways wobble": [[...repeat(5, 0, 30), ...repeat(2, -60), ...repeat(5, 0, 30)], []],
    diagonal: [repeat(50, -20, 20), []],
    "the page uses the event": [[{ dx: -20, dy: 0 }, { dx: -20, dy: 0, blocked: true }, ...repeat(20, -20)], ["start", "cancel"]],
    "movements of zero": [[...repeat(50, 0), QUIET], []],
    "momentum left over from the previous page": [[ARRIVE, ...repeat(20, -20), QUIET, ...repeat(10, -20)], ["start", "back"]],
  };
  for (const [name, [steps, expected]] of Object.entries(cases)) {
    test(name, () => assert.deepEqual(feed(steps), expected));
  }

  test("something on the page claims it", () => {
    assert.deepEqual(feed(repeat(20, -20), { isClaimed: () => true }), ["start", "cancel"]);
  });

  test("nothing happens until the settings are known", () => {
    assert.deepEqual(feed([...repeat(100, -20), QUIET], { threshold: Infinity }), ["start", "cancel"]);
  });
});

describe("random movements", () => {
  // The same numbers every time, so a failure can be repeated.
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const between = (low, high) => low + random() * (high - low);

  test("at most one page per gesture, in the direction the fingers went", () => {
    for (let i = 0; i < 20000; i++) {
      const lean = between(-40, 40);
      const steps = Array.from({ length: between(1, 60) }, () => ({ dx: lean + between(-25, 25), dy: between(-6, 6) }));
      const log = feed([...steps, QUIET]);
      const trips = log.filter((entry) => entry === "back" || entry === "forward");
      assert.ok(trips.length <= 1, `gesture ${i} went ${trips}`);
      assert.equal(log.filter((entry) => entry === "start").length, trips.length + log.filter((entry) => entry === "cancel").length);
      if (!trips.length) continue;
      // The longest stretch in that direction, wherever it began.
      const sign = trips[0] === "back" ? -1 : 1;
      let stretch = 0;
      const longest = Math.max(...steps.map(({ dx }) => (stretch = Math.max(0, stretch + sign * dx))));
      assert.ok(longest >= 149.9, `gesture ${i} went ${trips[0]} after only ${longest}`);
    }
  });

  test("scrolling up or down never leaves the page, however shaky", () => {
    for (let i = 0; i < 20000; i++) {
      const speed = between(5, 60) * (random() < 0.5 ? -1 : 1);
      const steps = Array.from({ length: between(5, 80) }, () => {
        const dy = speed * between(0.5, 1.5);
        return { dx: dy * between(-0.45, 0.45), dy };
      });
      assert.deepEqual(feed([...steps, QUIET]), [], `gesture ${i}`);
    }
  });
});
