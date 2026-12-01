import assert from "node:assert/strict";
import { accessSync, constants } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";

import { writeMissionResultFile } from "./mission-result-store.mjs";
import { listenMissionViewer } from "./serve-mission-viewer.mjs";
import { createMissionResultPayload } from "../tests/fixtures/mission-result.mjs";

function findBrowserBinary() {
  const candidates = [
    process.env.CHROME_BIN, "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome", "chromium", "chromium-browser", "google-chrome",
  ].filter((candidate) => typeof candidate === "string" && candidate.length > 0);
  for (const candidate of candidates) {
    if (candidate.includes("/")) {
      try { accessSync(candidate, constants.X_OK); return candidate; }
      catch { continue; }
    }
    const lookup = spawnSync("which", [candidate], { encoding: "utf8" });
    if (lookup.status === 0 && lookup.stdout.trim().length > 0) return lookup.stdout.trim();
  }
  throw new Error("A Chromium-compatible browser is required. Set CHROME_BIN to its executable path.");
}

async function reservePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const address = probe.address();
  if (address === null || typeof address === "string") throw new Error("Could not reserve a Chromium debugging port.");
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

async function waitForDevTools(port, browser, getStderr) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (browser.exitCode !== null) throw new Error("Chromium exited before DevTools startup: " + getStderr());
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/json/version");
      if (response.ok) return await response.json();
    } catch { /* Wait for Chromium's local endpoint. */ }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Timed out waiting for Chromium DevTools: " + getStderr());
}

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = new Map();
    socket.addEventListener("message", (event) => this.receive(String(event.data)));
    socket.addEventListener("close", () => {
      for (const pending of this.pending.values()) pending.reject(new Error("Chromium DevTools connection closed."));
      this.pending.clear();
    });
  }
  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("Could not connect to Chromium DevTools.")), { once: true });
    });
    return new CdpClient(socket);
  }
  receive(message) {
    const payload = JSON.parse(message);
    if (Number.isInteger(payload.id)) {
      const pending = this.pending.get(payload.id);
      if (pending === undefined) return;
      this.pending.delete(payload.id);
      if (payload.error !== undefined) pending.reject(new Error(pending.method + ": " + payload.error.message));
      else pending.resolve(payload.result ?? {});
      return;
    }
    const listeners = this.listeners.get(payload.method);
    if (listeners !== undefined) for (const listener of listeners) listener(payload.params ?? {});
  }
  on(method, listener) {
    const listeners = this.listeners.get(method) ?? new Set();
    listeners.add(listener);
    this.listeners.set(method, listeners);
  }
  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { method, resolve, reject });
      try { this.socket.send(JSON.stringify({ id, method, params })); }
      catch (cause) { this.pending.delete(id); reject(cause); }
    });
  }
  close() { this.socket.close(); }
}

async function evaluate(client, expression) {
  const response = await client.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails !== undefined) throw new Error(response.exceptionDetails.text ?? "Browser expression failed.");
  return response.result?.value;
}

async function waitFor(client, expression, predicate, description, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let value;
  while (Date.now() < deadline) {
    value = await evaluate(client, expression);
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Timed out waiting for " + description + "; last value: " + String(value));
}

async function selectLocalFile(client, path) {
  const inputObject = await client.send("Runtime.evaluate", {
    expression: "document.getElementById('result-file')",
    returnByValue: false,
  });
  const objectId = inputObject.result?.objectId;
  if (typeof objectId !== "string") {
    throw new Error("The mission-result file input is not available in the active browser document.");
  }
  const previousStatus = await evaluate(client, "document.getElementById('status').textContent");
  await client.send("DOM.setFileInputFiles", { objectId, files: [path] });
  await client.send("Runtime.releaseObject", { objectId });
  const selectedName = await evaluate(client, "document.getElementById('result-file').files[0]?.name ?? null");
  if (selectedName !== basename(path)) {
    throw new Error("Chromium did not attach the selected local file to the file input.");
  }

  let changeObserved = false;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const currentStatus = await evaluate(client, "document.getElementById('status').textContent");
    if (currentStatus !== previousStatus) {
      changeObserved = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  if (!changeObserved) {
    await evaluate(client, "(() => { const input = document.getElementById('result-file'); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
  }
}

async function pressKey(client, key, code, windowsVirtualKeyCode) {
  await client.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode });
  await client.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode });
}

async function waitForBrowserExit(browser, timeoutMs) {
  if (browser.exitCode !== null) return;
  await new Promise((resolve) => {
    const timeout = setTimeout(() => {
      browser.removeListener("exit", onExit);
      resolve();
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timeout);
      resolve();
    };
    browser.once("exit", onExit);
  });
}

function signalBrowserProcessGroup(browser, signal) {
  if (browser.pid === undefined) return;
  try {
    if (process.platform === "win32") browser.kill(signal);
    else process.kill(-browser.pid, signal);
  } catch (cause) {
    if (typeof cause !== "object" || cause === null || !("code" in cause) || cause.code !== "ESRCH") {
      throw cause;
    }
  }
}

async function stopBrowser(browser, client) {
  if (browser === undefined) {
    client?.close();
    return;
  }
  if (browser.exitCode === null) {
    try {
      await client?.send("Browser.close");
    } catch {
      // Chromium may close the DevTools socket before acknowledging Browser.close.
    }
  }
  if (process.platform === "win32") {
    if (browser.exitCode === null) browser.kill("SIGTERM");
    await waitForBrowserExit(browser, 2000);
    if (browser.exitCode === null) {
      browser.kill("SIGKILL");
      await waitForBrowserExit(browser, 2000);
    }
  } else {
    signalBrowserProcessGroup(browser, "SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 300));
    signalBrowserProcessGroup(browser, "SIGKILL");
    await waitForBrowserExit(browser, 2000);
  }
  client?.close();
}

test("Chromium viewer loads persisted telemetry, supports keyboard controls and preserves the last valid view on integrity failure", { timeout: 60000 }, async () => {
  const browserBinary = findBrowserBinary();
  const directory = await mkdtemp(join(tmpdir(), "symulator-browser-e2e-"));
  const validPath = join(directory, "mission-result.json");
  const invalidPath = join(directory, "tampered-result.json");
  const listening = await listenMissionViewer(0);
  let browser;
  let client;
  let stderr = "";
  try {
    await writeMissionResultFile(validPath, await createMissionResultPayload());
    const tampered = JSON.parse(await readFile(validPath, "utf8"));
    tampered.payload.integration.statistics.acceptedSteps = 2;
    await writeFile(invalidPath, JSON.stringify(tampered), "utf8");

    const debuggingPort = await reservePort();
    browser = spawn(browserBinary, [
      "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
      "--disable-background-networking", "--disable-extensions", "--no-first-run",
      "--no-default-browser-check", "--remote-allow-origins=*",
      "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=" + debuggingPort,
      "--user-data-dir=" + join(directory, "chromium-profile"), "about:blank",
    ], { stdio: ["ignore", "ignore", "pipe"], detached: process.platform !== "win32" });
    browser.stderr.setEncoding("utf8");
    browser.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-8000); });

    await waitForDevTools(debuggingPort, browser, () => stderr);
    const targetsResponse = await fetch("http://127.0.0.1:" + debuggingPort + "/json/list");
    assert.equal(targetsResponse.ok, true);
    const targets = await targetsResponse.json();
    const page = targets.find((target) => target.type === "page");
    assert.ok(page?.webSocketDebuggerUrl, "Chromium exposes a page debugging target");

    client = await CdpClient.connect(page.webSocketDebuggerUrl);
    const pageErrors = [];
    client.on("Runtime.exceptionThrown", (params) => pageErrors.push(params.exceptionDetails?.text ?? "Uncaught browser exception"));
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("DOM.enable");
    await client.send("Accessibility.enable");
    await client.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    const navigation = await client.send("Page.navigate", { url: "http://127.0.0.1:" + listening.port + "/" });
    if (navigation.errorText !== undefined) {
      throw new Error("Chromium could not navigate to the local viewer: " + navigation.errorText);
    }
    await waitFor(client, "document.title", (value) => value === "Symulator — Mission Result Viewer", "viewer document title");
    await waitFor(client, "document.readyState", (value) => value === "complete", "viewer document load");
    await waitFor(
      client,
      "document.getElementById('status').textContent",
      (value) => value === "No result loaded. Open a saved mission-result JSON file to begin.",
      "viewer module initialization",
    );

    await selectLocalFile(client, validPath);
    const loadedStatus = await waitFor(client, "document.getElementById('status').textContent",
      (value) => typeof value === "string" && value.startsWith("Verified result loaded:"), "valid result load");
    assert.match(loadedStatus, /2 recorded frames/);
    assert.equal(await evaluate(client, "document.getElementById('summary-name').textContent"), "Synthetic headless application test");
    assert.equal(await evaluate(client, "document.getElementById('sample-index').value"), "1");
    assert.match(await evaluate(client, "document.getElementById('telemetry-rows').textContent"), /altitude/);
    assert.match(await evaluate(client, "document.getElementById('sample-time').textContent"), /t = 10 s/);
    assert.equal(await evaluate(client, "document.getElementById('sample-time').getAttribute('aria-live')"), "polite");

    await evaluate(client, "document.getElementById('sample-index').focus()");
    await pressKey(client, "Home", "Home", 36);
    await waitFor(client, "document.getElementById('sample-index').value", (value) => value === "0", "keyboard sample selection");
    assert.match(await evaluate(client, "document.getElementById('sample-time').textContent"), /t = 0 s/);

    await evaluate(client, "document.getElementById('result-file').focus()");
    await pressKey(client, "Tab", "Tab", 9);
    assert.equal(await evaluate(client, "document.activeElement.id"), "rotate-left");
    await pressKey(client, "Tab", "Tab", 9);
    assert.equal(await evaluate(client, "document.activeElement.id"), "rotate-right");
    const before = await evaluate(client, "document.getElementById('scene-canvas').toDataURL()");
    await pressKey(client, " ", "Space", 32);
    const after = await evaluate(client, "document.getElementById('scene-canvas').toDataURL()");
    assert.notEqual(after, before, "Space activates the focused camera button and redraws the projection");

    const accessibility = await client.send("Accessibility.getFullAXTree");
    const hasNode = (role, name) => accessibility.nodes.some((node) => node.role?.value === role && node.name?.value === name);
    assert.equal(hasNode("button", "Rotate right"), true);
    assert.equal(hasNode("slider", "Recorded telemetry sample"), true);
    assert.equal(accessibility.nodes.some((node) => node.role?.value === "status"), true);

    await selectLocalFile(client, invalidPath);
    const rejectedStatus = await waitFor(client, "document.getElementById('status').textContent",
      (value) => typeof value === "string" && value.includes("SHA-256 integrity check failed"), "tampered result rejection");
    assert.match(rejectedStatus, /previously loaded result.*remains displayed/);
    assert.equal(await evaluate(client, "document.getElementById('summary-name').textContent"), "Synthetic headless application test");
    assert.match(await evaluate(client, "document.getElementById('sample-time').textContent"), /t = 0 s/);
    assert.deepEqual(pageErrors, []);
  } finally {
    await stopBrowser(browser, client);
    listening.server.closeAllConnections();
    await new Promise((resolve, reject) => listening.server.close((error) => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
