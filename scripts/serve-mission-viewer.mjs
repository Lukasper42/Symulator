import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WEB_ROOT = resolve(PROJECT_ROOT, "web");
const DIST_ROOT = resolve(PROJECT_ROOT, "dist");
const STATIC_ASSETS = new Map([
  ["/", { path: resolve(WEB_ROOT, "index.html"), contentType: "text/html; charset=utf-8" }],
  ["/mission-viewer.css", { path: resolve(WEB_ROOT, "mission-viewer.css"), contentType: "text/css; charset=utf-8" }],
  ["/mission-viewer.js", { path: resolve(WEB_ROOT, "mission-viewer.js"), contentType: "text/javascript; charset=utf-8" }],
  ["/mission-result-loader.js", { path: resolve(WEB_ROOT, "mission-result-loader.js"), contentType: "text/javascript; charset=utf-8" }],
  ["/mission-viewer-geometry.js", { path: resolve(WEB_ROOT, "mission-viewer-geometry.js"), contentType: "text/javascript; charset=utf-8" }],
  ["/scripts/persistence-json.mjs", { path: resolve(PROJECT_ROOT, "scripts/persistence-json.mjs"), contentType: "text/javascript; charset=utf-8" }],
]);

function assetForPath(pathname) {
  const known = STATIC_ASSETS.get(pathname);
  if (known !== undefined) return known;
  if (!pathname.startsWith("/dist/")) return undefined;

  const relativePath = pathname.slice("/dist/".length);
  const segments = relativePath.split("/");
  if (!relativePath.endsWith(".js") ||
      segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) {
    return undefined;
  }
  const path = resolve(DIST_ROOT, relativePath);
  if (!path.startsWith(DIST_ROOT + sep) || extname(path) !== ".js") return undefined;
  return { path, contentType: "text/javascript; charset=utf-8" };
}

function applySecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; " +
      "img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
  response.setHeader("Cache-Control", "no-store");
}

export function createMissionViewerServer() {
  return createServer(async (request, response) => {
    applySecurityHeaders(response);
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader("Allow", "GET, HEAD");
      response.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Method not allowed.");
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
    } catch {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Invalid request path.");
      return;
    }
    if (pathname.includes("\\") || pathname.includes("\0")) {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Invalid request path.");
      return;
    }

    const asset = assetForPath(pathname);
    if (asset === undefined) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found.");
      return;
    }

    let contents;
    try {
      contents = await readFile(asset.path);
    } catch (cause) {
      const status = cause && typeof cause === "object" && "code" in cause && cause.code === "ENOENT"
        ? 404
        : 500;
      response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
      response.end(status === 404 ? "Asset not found. Run npm run visualize to build the application first." : "Could not read application asset.");
      return;
    }

    response.writeHead(200, {
      "Content-Type": asset.contentType,
      "Content-Length": contents.byteLength,
    });
    response.end(request.method === "HEAD" ? undefined : contents);
  });
}

export async function listenMissionViewer(port) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError("Mission viewer port must be an integer from 0 through 65535.");
  }
  const server = createMissionViewerServer();
  await new Promise((resolveListen, rejectListen) => {
    const onError = (cause) => {
      server.removeListener("listening", onListening);
      rejectListen(cause);
    };
    const onListening = () => {
      server.removeListener("error", onError);
      resolveListen();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
  const address = server.address();
  if (address === null || typeof address === "string" ||
      address.address !== "127.0.0.1") {
    server.close();
    throw new Error("Mission viewer did not bind to the expected loopback TCP address.");
  }
  return Object.freeze({ server, port: address.port, host: address.address });
}

function parsePort(value) {
  if (value === undefined) return 4173;
  if (!/^(0|[1-9][0-9]{0,4})$/.test(value)) {
    throw new Error("PORT must be an integer from 0 through 65535.");
  }
  const port = Number(value);
  if (!Number.isSafeInteger(port) || port > 65535) {
    throw new Error("PORT must be an integer from 0 through 65535.");
  }
  return port;
}

const isMain = process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  try {
    const listening = await listenMissionViewer(parsePort(process.env.PORT));
    const server = listening.server;
    process.stdout.write("Mission Result Viewer: http://127.0.0.1:" + listening.port + "/\n");
    process.stdout.write("Local read-only server; only static application assets are served.\n");
    const shutdown = () => server.close();
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch (cause) {
    process.stderr.write("Could not start mission viewer: " +
      (cause instanceof Error ? cause.message : "unknown startup error") + "\n");
    process.exitCode = 1;
  }
}
