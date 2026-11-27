import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { link, open, unlink } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import {
  MISSION_RESULT_DOCUMENT_FORMAT,
  MISSION_RESULT_DOCUMENT_SCHEMA_VERSION,
  restoreMissionResultPayload,
} from "../dist/persistence/index.js";

export const MAX_MISSION_RESULT_FILE_BYTES = 256 * 1024 * 1024;

export class MissionResultStoreError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "MissionResultStoreError";
    this.code = "persistence.failed";
  }
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrorCode(value, code) {
  return typeof value === "object" && value !== null && "code" in value &&
    value.code === code;
}

function canonicalJson(value, ancestors = new Set()) {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Mission-result JSON cannot contain non-finite numbers.");
    }
    return JSON.stringify(value);
  }
  if (typeof value !== "object") {
    throw new TypeError("Mission-result data must contain only JSON values.");
  }
  if (ancestors.has(value)) {
    throw new TypeError("Mission-result data must not contain cycles.");
  }
  ancestors.add(value);

  let output;
  if (Array.isArray(value)) {
    if (Object.getOwnPropertySymbols(value).length !== 0 ||
        Object.getOwnPropertyNames(value).length !== value.length + 1 ||
        Object.keys(value).length !== value.length) {
      throw new TypeError("Mission-result arrays must be dense and have no extra properties.");
    }
    const items = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, index)) {
        throw new TypeError("Mission-result arrays must not contain sparse entries.");
      }
      items.push(canonicalJson(value[index], ancestors));
    }
    output = "[" + items.join(",") + "]";
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Mission-result objects must use plain object prototypes.");
    }
    if (Object.getOwnPropertySymbols(value).length !== 0) {
      throw new TypeError("Mission-result objects must not contain symbol properties.");
    }
    const keys = Object.keys(value).sort();
    if (Object.getOwnPropertyNames(value).length !== keys.length) {
      throw new TypeError("Mission-result objects must not contain non-enumerable properties.");
    }
    const entries = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !descriptor.enumerable || !("value" in descriptor)) {
        throw new TypeError("Mission-result objects must not contain getters or setters.");
      }
      entries.push(JSON.stringify(key) + ":" + canonicalJson(descriptor.value, ancestors));
    }
    output = "{" + entries.join(",") + "}";
  }

  ancestors.delete(value);
  return output;
}

function resolveFilePath(filePath) {
  if (typeof filePath !== "string" || filePath.trim().length === 0) {
    throw new MissionResultStoreError("Mission-result path must be a non-empty string.");
  }
  return resolve(filePath);
}

async function syncDirectory(directory) {
  const handle = await open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function writeNewFileAtomically(filePath, contents) {
  const targetPath = resolveFilePath(filePath);
  const directory = dirname(targetPath);
  const temporaryPath = resolve(
    directory,
    "." + basename(targetPath) + "." + process.pid + "." + randomUUID() + ".tmp",
  );
  let temporaryCreated = false;
  let published = false;

  try {
    const handle = await open(temporaryPath, "wx", 0o600);
    temporaryCreated = true;
    try {
      await handle.writeFile(contents, { encoding: "utf8" });
      await handle.sync();
    } finally {
      await handle.close();
    }

    // A hard link publishes the fully-synced temporary file atomically and
    // fails with EEXIST instead of replacing an existing destination.
    await link(temporaryPath, targetPath);
    published = true;
    await syncDirectory(directory);
  } catch (cause) {
    if (isErrorCode(cause, "EEXIST")) {
      throw new MissionResultStoreError(
        "Result file already exists; no data was overwritten.",
        cause,
      );
    }
    if (published) {
      throw new MissionResultStoreError(
        "Result file was published, but the containing directory could not be synchronized. Verify the destination before retrying.",
        cause,
      );
    }
    throw new MissionResultStoreError(
      "Could not atomically create the mission-result file.",
      cause,
    );
  } finally {
    if (temporaryCreated) {
      try {
        await unlink(temporaryPath);
      } catch (cause) {
        if (!isErrorCode(cause, "ENOENT")) {
          throw new MissionResultStoreError(
            "Could not remove the temporary mission-result file.",
            cause,
          );
        }
      }
    }
  }
}

async function readBoundedFile(filePath) {
  const handle = await open(resolveFilePath(filePath), "r");
  try {
    const metadata = await handle.stat();
    if (!metadata.isFile()) {
      throw new MissionResultStoreError("Mission-result input must be a regular file.");
    }
    if (metadata.size > MAX_MISSION_RESULT_FILE_BYTES) {
      throw new MissionResultStoreError("Mission-result file exceeds the 256 MiB size limit.");
    }

    const chunks = [];
    const buffer = Buffer.alloc(64 * 1024);
    let totalBytes = 0;
    while (true) {
      const remaining = MAX_MISSION_RESULT_FILE_BYTES + 1 - totalBytes;
      const length = Math.min(buffer.length, remaining);
      const read = await handle.read(buffer, 0, length, null);
      if (read.bytesRead === 0) break;
      totalBytes += read.bytesRead;
      if (totalBytes > MAX_MISSION_RESULT_FILE_BYTES) {
        throw new MissionResultStoreError("Mission-result file grew beyond the 256 MiB size limit while being read.");
      }
      chunks.push(Buffer.from(buffer.subarray(0, read.bytesRead)));
    }
    return Buffer.concat(chunks, totalBytes);
  } finally {
    await handle.close();
  }
}

export function createMissionResultPayload(missionDocument, execution) {
  if (!isRecord(execution) || !isRecord(execution.flight) ||
      !isRecord(execution.flight.integration)) {
    throw new MissionResultStoreError("Mission execution result is malformed.");
  }
  const integration = execution.flight.integration;
  const detectedEvent = integration.detectedEvent;
  return Object.freeze({
    missionDocument,
    integration: Object.freeze({
      status: integration.status,
      finalAt: integration.finalAt,
      statistics: integration.statistics,
      detectedEventId: isRecord(detectedEvent) ? detectedEvent.id : null,
    }),
    telemetryArchive: execution.telemetryArchive,
  });
}

/** Create-only, atomically published local result storage. Existing files are never replaced. */
export async function writeMissionResultFile(filePath, payload) {
  let payloadJson;
  try {
    payloadJson = canonicalJson(payload);
  } catch (cause) {
    throw new MissionResultStoreError("Mission-result payload is not strict JSON data.", cause);
  }

  const detachedPayload = JSON.parse(payloadJson);
  const validation = await restoreMissionResultPayload(detachedPayload);
  if (!validation.ok) {
    throw new MissionResultStoreError(
      "Mission-result payload failed schema and telemetry validation: " + validation.error.message,
      validation.error,
    );
  }

  const digest = createHash("sha256").update(payloadJson, "utf8").digest("hex");
  const document = {
    format: MISSION_RESULT_DOCUMENT_FORMAT,
    schemaVersion: MISSION_RESULT_DOCUMENT_SCHEMA_VERSION,
    integrity: { algorithm: "sha256", digest },
    payload: detachedPayload,
  };
  const serialized = JSON.stringify(document, null, 2) + "\n";
  const bytesWritten = Buffer.byteLength(serialized, "utf8");
  if (bytesWritten > MAX_MISSION_RESULT_FILE_BYTES) {
    throw new MissionResultStoreError("Mission-result file exceeds the 256 MiB size limit.");
  }

  await writeNewFileAtomically(filePath, serialized);
  return Object.freeze({
    path: resolveFilePath(filePath),
    digest,
    bytesWritten,
    frameCount: validation.value.telemetryArchive.frames.length,
  });
}

/** Load, checksum, schema-validate and restore a version-1 mission result. */
export async function loadMissionResultFile(filePath) {
  const bytes = await readBoundedFile(filePath);
  let source;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new MissionResultStoreError("Mission-result file is not valid UTF-8.", cause);
  }

  let document;
  try {
    document = JSON.parse(source);
  } catch (cause) {
    throw new MissionResultStoreError("Mission-result file is not valid JSON.", cause);
  }
  if (!isRecord(document) || document.format !== MISSION_RESULT_DOCUMENT_FORMAT) {
    throw new MissionResultStoreError("File is not a Symulator mission-result document.");
  }
  if (document.schemaVersion !== MISSION_RESULT_DOCUMENT_SCHEMA_VERSION) {
    throw new MissionResultStoreError(
      "Unsupported mission-result schema version; no automatic migration is registered. Preserve the original file and use a compatible reader.",
    );
  }
  if (!isRecord(document.integrity) || document.integrity.algorithm !== "sha256" ||
      typeof document.integrity.digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(document.integrity.digest)) {
    throw new MissionResultStoreError("Mission-result integrity metadata is malformed.");
  }

  let payloadJson;
  try {
    payloadJson = canonicalJson(document.payload);
  } catch (cause) {
    throw new MissionResultStoreError("Mission-result payload is not canonicalizable JSON.", cause);
  }
  const actualDigest = createHash("sha256").update(payloadJson, "utf8").digest();
  const expectedDigest = Buffer.from(document.integrity.digest, "hex");
  if (!timingSafeEqual(actualDigest, expectedDigest)) {
    throw new MissionResultStoreError("Mission-result SHA-256 integrity check failed.");
  }

  const validation = await restoreMissionResultPayload(document.payload);
  if (!validation.ok) {
    throw new MissionResultStoreError(
      "Mission-result payload failed schema and telemetry restoration: " + validation.error.message,
      validation.error,
    );
  }
  return Object.freeze({
    ...validation.value,
    integrity: Object.freeze({
      algorithm: "sha256",
      digest: document.integrity.digest,
    }),
  });
}
