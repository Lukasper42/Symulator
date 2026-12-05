import assert from "node:assert/strict";
import test from "node:test";

import { listenMissionViewer } from "../../scripts/serve-mission-viewer.mjs";

async function withServer(run) {
  const listening = await listenMissionViewer(0);
  const server = listening.server;
  try {
    await run("http://127.0.0.1:" + listening.port, listening);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("local viewer server binds to loopback and serves only the application entry point and assets", async () => {
  await withServer(async (baseUrl, listening) => {
    assert.equal(listening.host, "127.0.0.1");
    const response = await fetch(baseUrl + "/");
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/html/);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.match(response.headers.get("content-security-policy"), /default-src 'none'/);
    const html = await response.text();
    assert.match(html, /Mission Result Viewer/);
    assert.match(html, /result-file/);
    assert.match(html, /mission-viewer\.js/);

    const address = new URL(baseUrl);
    assert.equal(address.hostname, "127.0.0.1");
  });
});

test("viewer server serves browser modules and compiled domain modules with JavaScript MIME types", async () => {
  await withServer(async (baseUrl) => {
    for (const path of [
      "/mission-viewer.js",
      "/mission-result-loader.js",
      "/mission-viewer-geometry.js",
      "/scripts/persistence-json.mjs",
      "/dist/persistence/index.js",
      "/dist/visualization-3d/index.js",
      "/dist/mathematics/index.js",
    ]) {
      const response = await fetch(baseUrl + path);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get("content-type"), /javascript/);
      assert.ok((await response.text()).length > 0, path);
    }
  });
});

test("viewer server supports HEAD, rejects writes and does not expose arbitrary project files", async () => {
  await withServer(async (baseUrl) => {
    const head = await fetch(baseUrl + "/mission-viewer.css", { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");

    const post = await fetch(baseUrl + "/", { method: "POST" });
    assert.equal(post.status, 405);
    assert.match(post.headers.get("allow"), /GET, HEAD/);

    for (const path of ["/package.json", "/README.md", "/scripts/run-mission.mjs", "/dist/index.d.ts"]) {
      const response = await fetch(baseUrl + path);
      assert.equal(response.status, 404, path);
    }
  });
});
