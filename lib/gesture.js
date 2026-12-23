// Decides whether a stream of wheel events is a deliberate sideways swipe.
// Nothing in here touches the page, so test/gesture.test.mjs can run it in plain Node.
(() => {
  const DECIDE_PX = 10; // movement needed before calling it a swipe or a scroll
  const AXIS_RATIO = 2; // a swipe goes at least this many times further sideways than up or down
  // This much movement along the other axis, without a break, has to be a new movement.
  const TURN_PX = 40;
  const TURN_RATIO = 4;
  const TURN_EVENTS = 3;

  // idle      waiting for the first event
  // deciding  too little movement to tell what it is
  // swiping   sideways, and progress is being reported
  // vertical  an ordinary scroll, unless it turns sharply sideways
  // spent     the rest of a finished swipe or sideways scroll, momentum included
  // blocked   not a swipe, whatever happens next
  // The last three end when the touchpad goes quiet.
  class SwipeRecognizer {
    constructor({ getThreshold, isClaimed, onStart, onProgress, onTrigger, onCancel }) {
      Object.assign(this, { getThreshold, isClaimed, onStart, onProgress, onTrigger, onCancel });
      this.reset();
    }

    reset() {
      this.state = "idle";
      this.direction = null;
      this.travel = 0;
      this.totals = { events: 0, x: 0, sideways: 0, vertical: 0 };
      this.run = { axis: null, events: 0, x: 0, distance: 0 };
    }

    push({ dx, dy, blocked = false }) {
      if (this.state === "idle") this.state = "deciding";
      if (blocked) return this.leave("blocked");
      if (this.state === "blocked") return;

      this.extendRun(dx, dy);
      if (this.state === "spent") {
        // Momentum never changes axis, so this is new movement and may lead to a new swipe.
        if (this.turned("vertical")) this.state = "vertical";
        return;
      }
      if (this.state === "vertical") {
        if (!this.turned("sideways")) return;
        const { events, x, distance } = this.run;
        this.totals = { events, x, sideways: distance, vertical: 0 };
        this.state = "deciding";
      } else {
        this.totals.events += 1;
        this.totals.x += dx;
        this.totals.sideways += Math.abs(dx);
        this.totals.vertical += Math.abs(dy);
      }

      const { x, sideways, vertical } = this.totals;
      if (this.state === "deciding" && sideways + vertical < DECIDE_PX) return;
      if (sideways < AXIS_RATIO * vertical) return this.leave("vertical");

      if (this.state === "deciding") {
        this.state = "swiping";
        this.direction = x < 0 ? "back" : "forward";
        this.travel = Math.abs(x);
        this.onStart(this.direction);
      } else {
        // Moving back again undoes progress, but never turns into a swipe the other way.
        this.travel = Math.max(0, this.travel + (this.direction === "back" ? -dx : dx));
      }

      if (this.isClaimed(this.direction, this.travel)) return this.leave("spent");

      const threshold = this.getThreshold();
      this.onProgress(this.direction, Math.min(1, this.travel / threshold));

      // One event on its own is a notch of a mouse wheel, not a swipe.
      if (this.travel >= threshold && this.totals.events > 1) {
        this.state = "spent";
        this.onTrigger(this.direction);
      }
    }

    // The fingers were lifted and any momentum has run out. What comes next is a new gesture.
    quiet() {
      if (this.state === "swiping") this.onCancel();
      this.reset();
    }

    ignoreUntilQuiet() {
      this.reset();
      this.state = "spent";
    }

    leave(state) {
      if (this.state === "swiping") this.onCancel();
      this.state = state;
    }

    // How far the movement has gone along a single axis without a break.
    extendRun(dx, dy) {
      const [sideways, vertical] = [Math.abs(dx), Math.abs(dy)];
      let axis = null;
      if (sideways >= TURN_RATIO * vertical) axis = "sideways";
      else if (vertical >= TURN_RATIO * sideways) axis = "vertical";

      if (axis !== this.run.axis) this.run = { axis, events: 0, x: 0, distance: 0 };
      this.run.events += 1;
      this.run.x += dx;
      this.run.distance += axis === "sideways" ? sideways : vertical;
    }

    turned(axis) {
      const { events, x, distance } = this.run;
      const far = axis === "sideways" ? Math.abs(x) : distance;
      return this.run.axis === axis && events >= TURN_EVENTS && far >= TURN_PX;
    }
  }

  globalThis.SwipeBack = { ...globalThis.SwipeBack, SwipeRecognizer };
})();
