// Opens a throwaway Opera GX with SwipeBack loaded and drives it over the DevTools protocol.
// Needs nothing but Node 22 or newer. Your own Opera GX and its profile are never touched.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const LONG_TEXT = "a long line that you have to scroll sideways to read to the end. ".repeat(12);

const OPERA = [
  process.env.OPERA_GX,
  path.join(process.env.LOCALAPPDATA ?? "", "Programs/Opera GX/opera.exe"),
  "C:/Program Files/Opera GX/opera.exe",
  "/Applications/Opera GX.app/Contents/MacOS/Opera",
].find((file) => file && existsSync(file));

// Fingers for the first part, then momentum that slowly dies out.
export function flick(sign) {
  const momentum = Array.from({ length: 14 }, (_, i) => [sign * (28 - i * 2)]);
  return [...Array(8).fill([sign * 30]), ...momentum];
}

export async function openBrowser({ extension = ROOT, network = false } = {}) {
  if (!OPERA) throw new Error("Opera GX was not found. Set OPERA_GX to the path of its program file.");
  const profile = await mkdtemp(path.join(os.tmpdir(), "swipeback-test-"));
  const command = [
    OPERA,
    `--user-data-dir=${profile}`,
    `--load-extension=${extension}`,
    `--disable-extensions-except=${extension}`,
    "--remote-debugging-port=0",
    "--headless=new",
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-features=CalculateNativeWinOcclusion",
    "--window-size=1280,800",
    // Without this, every new profile loads Opera's own news and games pages.
    ...(network ? [] : ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE *.localhost, EXCLUDE localhost, EXCLUDE 127.0.0.1"]),
    "about:blank",
  ];
  const child =
    process.platform === "win32"
      ? spawn(
          "powershell.exe",
          ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(import.meta.dirname, "hidden-desktop.ps1")],
          { env: { ...process.env, HIDDEN_COMMAND: command.map((part) => `"${part}"`).join(" ") }, stdio: "ignore", windowsHide: true }
        )
      : spawn(command[0], command.slice(1), { stdio: "ignore" });
  const kill = () => child.kill();
  process.once("exit", kill);

  const portFile = path.join(profile, "DevToolsActivePort");
  const readPort = () => {
    try {
      return readFileSync(portFile, "utf8").trim().split("\n");
    } catch {
      return []; // not there yet, or Opera is still writing it
    }
  };
  await until(() => readPort().length === 2, 40000, "Opera GX to start").catch((error) => {
    kill(); // or the tests would wait for it forever
    throw error;
  });
  const [port, address] = readPort();
  const browser = new Browser(await connect(`ws://127.0.0.1:${port}${address}`));
  browser.close = async () => {
    const exited = new Promise((resolve) => child.once("exit", resolve));
    kill();
    await exited;
    process.off("exit", kill);
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // Windows can hold on to a file for a moment longer. It is only a temporary folder.
    }
  };
  browser.extensionId = await browser.findExtension("SwipeBack");
  return browser;
}

export async function until(check, timeout, what) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(40);
  }
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("Could not connect to Opera GX"));
  });
  const waiting = new Map();
  const listeners = new Map();
  let lastId = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error, method: event, params, sessionId } = JSON.parse(data);
    if (!id) return listeners.get(sessionId)?.(event, params);
    const { resolve, reject, method } = waiting.get(id);
    waiting.delete(id);
    if (error) reject(new Error(`${method}: ${error.message}`));
    else resolve(result);
  };
  socket.onclose = () => {
    for (const { reject } of waiting.values()) reject(new Error("Opera GX closed"));
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      waiting.set(++lastId, { resolve, reject, method });
      socket.send(JSON.stringify({ id: lastId, method, params, sessionId }));
    });
  send.listen = (sessionId, listener) => listeners.set(sessionId, listener);
  return send;
}

class Browser {
  constructor(send) {
    this.send = send;
  }

  async attach(targetId) {
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    return new Tab(this, targetId, sessionId);
  }

  // Each tab gets its own window, because hidden tabs don't receive input.
  async open(url) {
    const { targetId } = await this.send("Target.createTarget", { url, newWindow: true });
    const tab = await this.attach(targetId);
    // Errors in SwipeBack's own code, on any page this tab visits.
    this.send.listen(tab.session, (event, { exceptionDetails: details }) => {
      if (event !== "Runtime.exceptionThrown") return;
      const text = details.exception?.description ?? details.text;
      const [message, place = ""] = text.split("\n").map((line) => line.trim());
      if (/chrome-extension:/.test(`${details.url} ${text}`)) tab.errors.push(`${message} ${place}`);
    });
    await tab.send("Runtime.enable");
    if (url !== "about:blank") await tab.waitFor("location.href !== 'about:blank' && document.readyState === 'complete'");
    return tab;
  }

  async targets(type) {
    const { targetInfos } = await this.send("Target.getTargets");
    return targetInfos.filter((target) => target.type === type);
  }

  findExtension(name) {
    return until(async () => {
      for (const { targetId, url } of await this.targets("service_worker")) {
        if (!url.startsWith("chrome-extension://")) continue;
        const worker = await this.attach(targetId);
        const found = await worker.evaluate("chrome.runtime.getManifest().name").catch(() => "");
        if (found === name) return new URL(url).hostname;
      }
    }, 20000, `${name} to load`);
  }

  // An extension page can use every API SwipeBack has. Its address differs from the real popup's.
  async extensionPage({ fresh = false } = {}) {
    if (fresh) this.helper = null;
    this.helper ??= this.open(`chrome-extension://${this.extensionId}/popup.html?helper`);
    return this.helper;
  }

  // Opens the real popup over a tab's window.
  async popup(tab, { card = true } = {}) {
    const { windowId } = await this.send("Browser.getWindowForTarget", { targetId: tab.targetId });
    const worker = await this.worker();
    await until(async () => {
      await this.send("Target.activateTarget", { targetId: tab.targetId }); // only the front window can open one
      return worker.evaluate(`chrome.action.openPopup({ windowId: ${windowId} }).then(() => true, () => false)`);
    }, 5000, "a popup");
    const isPopup = ({ url }) => url === `chrome-extension://${this.extensionId}/popup.html`;
    const target = await until(async () => (await this.targets("page")).find(isPopup), 3000, "the popup");
    const popup = await this.attach(target.targetId);
    const ready = card ? "document.querySelector('main > :not([hidden]) .eyebrow')?.innerText" : "document.querySelector('[name=distance]:checked')";
    await popup.waitFor(ready);
    return popup;
  }

  async worker() {
    const target = (await this.targets("service_worker")).find(({ url }) => url.includes(this.extensionId));
    return this.attach(target.targetId);
  }

  // Opera puts the worker to sleep after half a minute, but never while something is attached to it.
  async stopWorker() {
    const running = async () => (await this.targets("service_worker")).find(({ url }) => url.includes(this.extensionId));
    await this.send("Target.closeTarget", { targetId: (await running()).targetId });
    await until(async () => !(await running()), 3000, "the worker to stop");
  }

  async startWorker() {
    const helper = await this.extensionPage();
    await helper.evaluate("chrome.runtime.sendMessage({}).catch(() => {})");
  }
}

class Tab {
  constructor(browser, targetId, session) {
    Object.assign(this, { browser, targetId, session, errors: [] });
  }

  send(method, params) {
    return this.browser.send(method, params, this.session);
  }

  async evaluate(expression, { userGesture = false } = {}) {
    const { result, exceptionDetails } = await this.send("Runtime.evaluate", {
      expression, userGesture, returnByValue: true, awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  // The page may be in the middle of navigating, so failures here only mean "not yet".
  waitFor(expression, timeout = 10000) {
    return until(() => this.evaluate(expression).catch(() => false), timeout, expression);
  }

  async goto(url) {
    this.send("Page.navigate", { url }).catch(() => {});
    await this.waitFor(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`);
  }

  async pointAt(selector) {
    if (!selector) return { x: 300, y: 200 };
    return this.evaluate(`(() => {
      const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: box.x + Math.min(box.width, innerWidth) / 2, y: box.y + Math.min(box.height, innerHeight) / 2 };
    })()`);
  }

  // Where the page ended up: "back", "forward" or "stay".
  async outcome(expected) {
    const names = { "/before": "back", "/after": "forward", [this.pathname]: "stay" };
    const read = () => this.evaluate("location.pathname").catch(() => "");
    if (expected === "stay") await sleep(400);
    else await until(async () => names[await read()] === expected, 2500, expected).catch(() => {});
    // The browser knows about a navigation before the page does, so wait until they agree.
    const outcome = await until(async () => {
      const { currentIndex, entries } = await this.send("Page.getNavigationHistory");
      const pathname = await read();
      return new URL(entries[currentIndex].url).pathname === pathname && names[pathname];
    }, 2500, "the page to settle");
    return this.errors.length ? `${outcome}, with errors: ${[...new Set(this.errors)].join("; ")}` : outcome;
  }

  // The state of the swipe arrow, or null when it isn't in the page. It lives in a closed shadow root.
  async arrow() {
    const { root } = await this.send("DOM.getDocument", { depth: -1, pierce: true });
    const search = (node) => {
      if (node.localName === "swipeback-arrow") return node.shadowRoots[0].children[0].attributes[1];
      for (const child of node.children ?? []) {
        const found = search(child);
        if (found) return found;
      }
      return null;
    };
    return search(root);
  }

  // Sends real wheel input, the way a touchpad does. steps is a list of [sideways, vertical] movements,
  // or a number for a pause in milliseconds.
  async wheel(steps, { on, every = 16, modifiers = 0, buttons = 0 } = {}) {
    const point = await this.pointAt(on);
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point, buttons });
    const sent = [];
    for (const step of steps) {
      if (typeof step === "number") {
        await sleep(step);
        continue;
      }
      const [deltaX, deltaY = 0] = step;
      const timestamp = Date.now() / 1000; // the event may arrive later if the browser is busy
      sent.push(this.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX, deltaY, modifiers, buttons, timestamp }));
      await sleep(every);
    }
    // Events can get lost when the page changes halfway through, so don't wait for them forever.
    await Promise.race([Promise.allSettled(sent), sleep(1000)]);
  }

  swipe(dx, { events = 10, dy = 0, ...options } = {}) {
    return this.wheel(Array(events).fill([dx, dy]), options);
  }

  // Alt + an arrow key, held for a number of repeats. The page may leave before it has answered.
  async key(name, { modifiers = 1, repeat = 0, ...options } = {}) {
    const code = { ArrowLeft: 37, ArrowRight: 39 }[name];
    const key = { key: name, code: name, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers, ...options };
    await this.input("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
    for (let i = 0; i < repeat; i++) {
      await sleep(40);
      await this.input("Input.dispatchKeyEvent", { type: "rawKeyDown", autoRepeat: true, ...key });
    }
    await this.input("Input.dispatchKeyEvent", { type: "keyUp", ...key });
  }

  // The buttons on the side of a mouse: "back" or "forward".
  async button(button, { on } = {}) {
    const event = { ...(await this.pointAt(on)), button, clickCount: 1 };
    await this.input("Input.dispatchMouseEvent", { type: "mousePressed", ...event, buttons: button === "back" ? 8 : 16 });
    await this.input("Input.dispatchMouseEvent", { type: "mouseReleased", ...event });
  }

  input(method, params) {
    return Promise.race([this.send(method, params).catch(() => {}), sleep(300)]);
  }

  flick(sign, options) {
    return this.wheel(flick(sign), options);
  }

  close() {
    return this.browser.send("Target.closeTarget", { targetId: this.targetId }).catch(() => {});
  }
}

// One browser plus a small web server, shared by every test. Several copies of Opera GX running at
// once block each other for seconds at a time. One copy is quickest with about five busy windows.
export class Lab {
  idle = [];

  async start(options) {
    this.server = await startServer();
    this.browser = await openBrowser(options);
  }

  // Opens a page with another one before it and a third one after it, so a test can tell whether it
  // went back, went forward or stayed. Windows are reused, because opening one is slow.
  async visit(body, { host = "127.0.0.1", reuse = true, settle = 50, ...options }, run) {
    const { server } = this;
    const pathname = server.add(body, options);
    const tab = this.idle.pop() ?? (await this.browser.open("about:blank"));
    tab.errors.length = 0;
    try {
      await tab.goto(server.url("/before", host));
      await tab.goto(server.url(pathname, host));
      await tab.evaluate("history.pushState(null, '', '/after'); history.back()");
      await tab.waitFor(`location.pathname === '${pathname}'`);
      await sleep(settle);
      tab.pathname = pathname;
      await run(tab);
    } catch (error) {
      await tab.close();
      throw error;
    }
    if (reuse) this.idle.push(tab);
    else await tab.close();
  }

  async stop() {
    this.server?.close();
    await this.browser?.close();
  }
}

async function startServer() {
  const pages = new Map();
  const waiting = new Set(); // slow pages that have been asked for, but not sent yet
  const server = http.createServer(async (request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const page = pages.get(pathname);
    if (!page) return response.writeHead(404).end();
    waiting.add(pathname);
    await sleep(page.delay);
    waiting.delete(pathname);
    response.writeHead(page.status, { "content-type": page.type, ...page.headers });
    response.end(page.body);
  });
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  let count = 0;
  const api = {
    waiting,
    slowDown: (pathname, delay) => (pages.get(pathname).delay = delay),
    add(body, { type = "text/html; charset=utf-8", headers = {}, status = 200, delay = 0, doctype = true, pathname = `/case-${++count}` } = {}) {
      const isHtml = type.startsWith("text/html");
      pages.set(pathname, { type, headers, status, delay, body: isHtml ? `${doctype ? "<!doctype html>" : ""}<title>${pathname}</title>${body}` : body });
      return pathname;
    },
    url: (pathname, host = "127.0.0.1") => `http://${host}:${port}${pathname}`,
    close: () => (server.closeAllConnections(), server.close()),
  };
  api.add("<h1>before</h1>", { pathname: "/before" });
  return api;
}
