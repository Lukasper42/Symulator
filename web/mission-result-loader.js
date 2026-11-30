import { err, ok } from "../dist/foundation/index.js";
import { restoreMissionResultPayload } from "../dist/persistence/index.js";
import { projectTelemetryArchive } from "../dist/visualization-3d/index.js";
import { canonicalJson } from "../scripts/persistence-json.mjs";

const DOCUMENT_FORMAT = "symulator-mission-result";
const DOCUMENT_SCHEMA_VERSION = "1";

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function failure(code, message, cause) {
  return err(Object.freeze({
    name: "DomainError",
    code,
    message,
    ...(cause === undefined ? {} : { cause }),
  }));
}

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Decode a selected result file without replacing invalid UTF-8 bytes.
 * JSON parsing is performed here so the byte boundary is directly testable.
 */
export function decodeMissionResultBytes(bytes) {
  try {
    if (!(bytes instanceof ArrayBuffer)) {
      return failure("persistence.failed", "Mission-result file bytes must be an ArrayBuffer.");
    }
    const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return ok(JSON.parse(source));
  } catch (cause) {
    return failure("persistence.failed", "Mission-result file is not valid UTF-8 JSON.", cause);
  }
}

/**
 * Verify a version-1 result envelope in the browser, then restore its domain
 * payload and renderer-neutral poses. The digest is a corruption check, not
 * an authenticity signature.
 */
export async function restoreMissionResultDocument(raw, cryptoProvider = globalThis.crypto) {
  try {
    if (!isRecord(raw) || raw.format !== DOCUMENT_FORMAT) {
      return failure("persistence.failed", "File is not a Symulator mission-result document.");
    }
    if (raw.schemaVersion !== DOCUMENT_SCHEMA_VERSION) {
      return failure(
        "persistence.failed",
        "Unsupported mission-result schema version; no automatic migration is registered.",
      );
    }
    if (!isRecord(raw.integrity) || raw.integrity.algorithm !== "sha256" ||
        typeof raw.integrity.digest !== "string" ||
        !/^[a-f0-9]{64}$/.test(raw.integrity.digest)) {
      return failure("persistence.failed", "Mission-result integrity metadata is malformed.");
    }
    if (!isRecord(cryptoProvider) || !isRecord(cryptoProvider.subtle) ||
        typeof cryptoProvider.subtle.digest !== "function") {
      return failure(
        "persistence.failed",
        "Web Crypto SHA-256 is unavailable; open the viewer through its localhost server.",
      );
    }

    const payloadJson = canonicalJson(raw.payload);
    const digestBytes = await cryptoProvider.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(payloadJson),
    );
    const actualDigest = toHex(digestBytes);
    if (actualDigest !== raw.integrity.digest) {
      return failure("persistence.failed", "Mission-result SHA-256 integrity check failed.");
    }

    const restored = await restoreMissionResultPayload(raw.payload);
    if (!restored.ok) return restored;

    const projected = await projectTelemetryArchive(restored.value.telemetryArchive);
    if (!projected.ok) return projected;

    return ok(Object.freeze({
      mission: restored.value,
      visualizationFrames: projected.value,
      integrity: Object.freeze({ algorithm: "sha256", digest: actualDigest }),
    }));
  } catch (cause) {
    return failure(
      "persistence.failed",
      "Mission-result browser restoration failed without changing the current view.",
      cause,
    );
  }
}
