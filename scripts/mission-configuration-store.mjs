import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import {
  link,
  lstat,
  open,
  realpath,
  rename,
  unlink,
} from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { validateMissionConfiguration } from "../dist/configuration/index.js";
import { err, ok } from "../dist/foundation/index.js";
import { canonicalJson } from "./persistence-json.mjs";

export const MISSION_CONFIGURATION_FILE_FORMAT = "symulator-mission-configuration";
export const MISSION_CONFIGURATION_FILE_SCHEMA_VERSION = "1";
export const MAX_MISSION_CONFIGURATION_FILE_BYTES = 2 * 1024 * 1024;

class MissionConfigurationStoreError extends Error {
  constructor(code, message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "MissionConfigurationStoreError";
    this.code = code;
  }
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value, expected) {
  if (!isRecord(value)) return false;
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length &&
    actual.every((key, index) => key === wanted[index]);
}

function isErrorCode(value, code) {
  return typeof value === "object" && value !== null &&
    "code" in value && value.code === code;
}

function domainError(code, message, cause) {
  return Object.freeze({
    name: "DomainError",
    code,
    message,
    ...(cause === undefined ? {} : { cause }),
  });
}

function resultFromFailure(cause, fallbackMessage) {
  if (cause instanceof MissionConfigurationStoreError) {
    return err(domainError(cause.code, cause.message, cause.cause));
  }
  const message = cause instanceof Error ? cause.message : fallbackMessage;
  return err(domainError("persistence.failed", message, cause));
}

function validateId(id) {
  return typeof id === "string" && id.trim().length > 0;
}

function fileNameForId(id) {
  return createHash("sha256").update(id, "utf8").digest("hex") + ".json";
}

function filePathFor(directory, id) {
  return join(directory, fileNameForId(id));
}

function deepFreezeJson(value) {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) deepFreezeJson(child);
    Object.freeze(value);
  }
  return value;
}

function validateMissionDocument(raw) {
  let serialized;
  try {
    serialized = canonicalJson(raw);
    if (Buffer.byteLength(serialized, "utf8") > MAX_MISSION_CONFIGURATION_FILE_BYTES) {
      return err(domainError(
        "validation.failed",
        "Mission configuration document exceeds the 2 MiB size limit.",
      ));
    }
  } catch (cause) {
    return err(domainError(
      "validation.failed",
      "Mission configuration must be strict JSON data: " +
        (cause instanceof Error ? cause.message : "invalid JSON value."),
      cause,
    ));
  }

  const detached = JSON.parse(serialized);
  const validation = validateMissionConfiguration(detached);
  if (!validation.ok) return validation;
  return ok(Object.freeze({
    id: validation.value.configuration.id,
    document: deepFreezeJson(detached),
  }));
}

function createStoredDocument(id, document) {
  return Object.freeze({
    id,
    revision: randomUUID(),
    savedAtIso8601: new Date().toISOString(),
    document,
  });
}

function serializeEnvelope(storedDocument) {
  const digest = createHash("sha256")
    .update(canonicalJson(storedDocument), "utf8")
    .digest("hex");
  const envelope = {
    format: MISSION_CONFIGURATION_FILE_FORMAT,
    schemaVersion: MISSION_CONFIGURATION_FILE_SCHEMA_VERSION,
    integrity: { algorithm: "sha256", digest },
    storedDocument,
  };
  const serialized = JSON.stringify(envelope, null, 2) + "\n";
  const byteLength = Buffer.byteLength(serialized, "utf8");
  if (byteLength > MAX_MISSION_CONFIGURATION_FILE_BYTES) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Mission configuration file exceeds the 2 MiB size limit.",
    );
  }
  return serialized;
}

function validIsoTimestamp(value) {
  if (typeof value !== "string") return false;
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) return false;
  return new Date(milliseconds).toISOString() === value;
}

function validateEnvelope(envelope, expectedId) {
  if (!hasExactKeys(envelope, ["format", "schemaVersion", "integrity", "storedDocument"]) ||
      envelope.format !== MISSION_CONFIGURATION_FILE_FORMAT) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "File is not a Symulator mission-configuration document.",
    );
  }
  if (envelope.schemaVersion !== MISSION_CONFIGURATION_FILE_SCHEMA_VERSION) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Unsupported mission-configuration file schema version; preserve the file and use a compatible reader.",
    );
  }
  if (!hasExactKeys(envelope.integrity, ["algorithm", "digest"]) ||
      envelope.integrity.algorithm !== "sha256" ||
      typeof envelope.integrity.digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(envelope.integrity.digest)) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Mission-configuration integrity metadata is malformed.",
    );
  }
  if (!hasExactKeys(envelope.storedDocument, [
    "id",
    "revision",
    "savedAtIso8601",
    "document",
  ])) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Stored mission-configuration envelope is malformed.",
    );
  }

  const stored = envelope.storedDocument;
  if (typeof stored.id !== "string" || stored.id !== expectedId ||
      typeof stored.revision !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stored.revision) ||
      !validIsoTimestamp(stored.savedAtIso8601)) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Stored mission-configuration identity, revision or save timestamp is invalid.",
    );
  }

  const actualDigest = createHash("sha256")
    .update(canonicalJson(stored), "utf8")
    .digest();
  const expectedDigest = Buffer.from(envelope.integrity.digest, "hex");
  if (!timingSafeEqual(actualDigest, expectedDigest)) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Mission-configuration SHA-256 integrity check failed.",
    );
  }

  const validation = validateMissionConfiguration(stored.document);
  if (!validation.ok || validation.value.configuration.id !== expectedId) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Stored mission configuration failed schema validation or has a mismatched ID.",
      validation.ok ? undefined : validation.error,
    );
  }

  return Object.freeze({
    id: stored.id,
    revision: stored.revision,
    savedAtIso8601: stored.savedAtIso8601,
    document: deepFreezeJson(stored.document),
  });
}

async function syncDirectory(directory) {
  const handle = await open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function writeSyncedTemporary(directory, targetPath, contents) {
  const temporaryPath = join(
    directory,
    "." + basename(targetPath) + "." + process.pid + "." + randomUUID() + ".tmp",
  );
  const handle = await open(temporaryPath, "wx", 0o600);
  let failed = false;
  let failure;
  try {
    await handle.writeFile(contents, { encoding: "utf8" });
    await handle.sync();
  } catch (cause) {
    failed = true;
    failure = cause;
  }
  try {
    await handle.close();
  } catch (cause) {
    if (!failed) {
      failed = true;
      failure = cause;
    }
  }
  if (failed) {
    try {
      await unlink(temporaryPath);
    } catch (cause) {
      if (!isErrorCode(cause, "ENOENT")) {
        throw new MissionConfigurationStoreError(
          "persistence.failed",
          "Could not clean up an incomplete mission-configuration temporary file.",
          cause,
        );
      }
    }
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Could not write and synchronize the mission-configuration temporary file.",
      failure,
    );
  }
  return temporaryPath;
}

async function removeTemporary(temporaryPath) {
  if (temporaryPath === undefined) return;
  try {
    await unlink(temporaryPath);
  } catch (cause) {
    if (!isErrorCode(cause, "ENOENT")) {
      throw new MissionConfigurationStoreError(
        "persistence.failed",
        "Could not remove a mission-configuration temporary file.",
        cause,
      );
    }
  }
}

async function createFileAtomically(directory, targetPath, serialized) {
  let temporaryPath;
  let published = false;
  let operationFailure;
  try {
    temporaryPath = await writeSyncedTemporary(directory, targetPath, serialized);
    await link(temporaryPath, targetPath);
    published = true;
    await syncDirectory(directory);
  } catch (cause) {
    operationFailure = cause;
  }

  let cleanupFailure;
  try {
    await removeTemporary(temporaryPath);
  } catch (cause) {
    cleanupFailure = cause;
  }

  if (cleanupFailure !== undefined) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Mission configuration creation did not complete cleanly; inspect the repository directory before retrying.",
      cleanupFailure,
    );
  }
  if (operationFailure !== undefined) {
    if (isErrorCode(operationFailure, "EEXIST")) {
      throw new MissionConfigurationStoreError(
        "persistence.document-exists",
        "Mission configuration already exists; create never overwrites an existing document.",
        operationFailure,
      );
    }
    if (published) {
      throw new MissionConfigurationStoreError(
        "persistence.failed",
        "Mission configuration was published, but directory synchronization failed; re-read it before retrying.",
        operationFailure,
      );
    }
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Could not atomically create the mission-configuration file.",
      operationFailure,
    );
  }
}

async function replaceFileAtomically(directory, targetPath, serialized) {
  let temporaryPath;
  let published = false;
  let operationFailure;
  try {
    temporaryPath = await writeSyncedTemporary(directory, targetPath, serialized);
    await rename(temporaryPath, targetPath);
    temporaryPath = undefined;
    published = true;
    await syncDirectory(directory);
  } catch (cause) {
    operationFailure = cause;
  }

  let cleanupFailure;
  try {
    await removeTemporary(temporaryPath);
  } catch (cause) {
    cleanupFailure = cause;
  }

  if (cleanupFailure !== undefined) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Mission configuration replacement did not complete cleanly; re-read it before retrying.",
      cleanupFailure,
    );
  }
  if (operationFailure !== undefined) {
    if (published) {
      throw new MissionConfigurationStoreError(
        "persistence.failed",
        "Mission configuration was replaced, but directory synchronization failed; re-read it before retrying.",
        operationFailure,
      );
    }
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Could not atomically replace the mission-configuration file.",
      operationFailure,
    );
  }
}

async function readStoredDocument(directory, id) {
  const noFollow = constants.O_NOFOLLOW;
  if (typeof noFollow !== "number" || noFollow === 0) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "This host does not expose O_NOFOLLOW; refusing to read mission-configuration files without symlink protection.",
    );
  }

  const path = filePathFor(directory, id);
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | noFollow);
  } catch (cause) {
    if (isErrorCode(cause, "ENOENT")) return undefined;
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Could not open the mission-configuration file without following symlinks.",
      cause,
    );
  }

  let bytes;
  try {
    const metadata = await handle.stat();
    if (!metadata.isFile()) {
      throw new MissionConfigurationStoreError(
        "persistence.failed",
        "Mission-configuration input must be a regular file.",
      );
    }
    if (metadata.size > MAX_MISSION_CONFIGURATION_FILE_BYTES) {
      throw new MissionConfigurationStoreError(
        "persistence.failed",
        "Mission-configuration file exceeds the 2 MiB size limit.",
      );
    }

    const chunks = [];
    const buffer = Buffer.alloc(64 * 1024);
    let totalBytes = 0;
    while (true) {
      const remaining = MAX_MISSION_CONFIGURATION_FILE_BYTES + 1 - totalBytes;
      const length = Math.min(buffer.length, remaining);
      const read = await handle.read(buffer, 0, length, null);
      if (read.bytesRead === 0) break;
      totalBytes += read.bytesRead;
      if (totalBytes > MAX_MISSION_CONFIGURATION_FILE_BYTES) {
        throw new MissionConfigurationStoreError(
          "persistence.failed",
          "Mission-configuration file grew beyond the 2 MiB size limit while being read.",
        );
      }
      chunks.push(Buffer.from(buffer.subarray(0, read.bytesRead)));
    }
    bytes = Buffer.concat(chunks, totalBytes);
  } finally {
    await handle.close();
  }

  let source;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Mission-configuration file is not valid UTF-8.",
      cause,
    );
  }

  let envelope;
  try {
    envelope = JSON.parse(source);
  } catch (cause) {
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Mission-configuration file is not valid JSON.",
      cause,
    );
  }
  return validateEnvelope(envelope, id);
}

async function acquireLock(directory, targetPath) {
  const lockPath = targetPath + ".lock";
  let handle;
  try {
    handle = await open(lockPath, "wx", 0o600);
  } catch (cause) {
    if (isErrorCode(cause, "EEXIST")) {
      throw new MissionConfigurationStoreError(
        "persistence.locked",
        "Mission configuration is being changed by another writer or a previous writer left a lock; inspect the lock before retrying.",
        cause,
      );
    }
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Could not acquire the mission-configuration write lock.",
      cause,
    );
  }

  try {
    await handle.writeFile(JSON.stringify({
      pid: process.pid,
      startedAtIso8601: new Date().toISOString(),
    }), { encoding: "utf8" });
    await handle.sync();
    await syncDirectory(directory);
  } catch (cause) {
    try {
      await handle.close();
    } finally {
      try {
        await unlink(lockPath);
        await syncDirectory(directory);
      } catch (cleanupCause) {
        throw new MissionConfigurationStoreError(
          "persistence.failed",
          "Could not establish or clean up the mission-configuration write lock.",
          cleanupCause,
        );
      }
    }
    throw new MissionConfigurationStoreError(
      "persistence.failed",
      "Could not synchronize the mission-configuration write lock.",
      cause,
    );
  }
  return { handle, lockPath };
}

async function releaseLock(directory, lock) {
  let failure;
  try {
    await lock.handle.close();
  } catch (cause) {
    failure = cause;
  }
  try {
    await unlink(lock.lockPath);
  } catch (cause) {
    if (failure === undefined) failure = cause;
  }
  try {
    await syncDirectory(directory);
  } catch (cause) {
    if (failure === undefined) failure = cause;
  }
  return failure;
}

function validateRepositoryId(id) {
  if (!validateId(id)) {
    return err(domainError("validation.failed", "Mission configuration ID must be a non-empty string."));
  }
  return ok(id);
}

/**
 * Open a repository over an existing, non-symlink directory.
 *
 * Each configuration ID maps to a SHA-256-derived filename, so IDs never
 * become path components. All writers must use this adapter for revision
 * checks to coordinate correctly across processes.
 */
export async function createMissionConfigurationFileRepository(directory) {
  if (typeof directory !== "string" || directory.trim().length === 0) {
    throw new TypeError("Mission-configuration repository directory must be a non-empty path.");
  }
  const absoluteDirectory = resolve(directory);
  const metadata = await lstat(absoluteDirectory);
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
    throw new TypeError("Mission-configuration repository path must be an existing real directory.");
  }
  const repositoryDirectory = await realpath(absoluteDirectory);

  return Object.freeze({
    async find(id) {
      const validId = validateRepositoryId(id);
      if (!validId.ok) return validId;
      try {
        const stored = await readStoredDocument(repositoryDirectory, validId.value);
        return ok(stored);
      } catch (cause) {
        return resultFromFailure(cause, "Could not read mission configuration.");
      }
    },

    async create(document) {
      const validated = validateMissionDocument(document);
      if (!validated.ok) return validated;
      const stored = createStoredDocument(validated.value.id, validated.value.document);
      try {
        const targetPath = filePathFor(repositoryDirectory, stored.id);
        const serialized = serializeEnvelope(stored);
        await createFileAtomically(repositoryDirectory, targetPath, serialized);
        return ok(stored);
      } catch (cause) {
        return resultFromFailure(cause, "Could not create mission configuration.");
      }
    },

    async replace(id, expectedRevision, document) {
      const validId = validateRepositoryId(id);
      if (!validId.ok) return validId;
      if (typeof expectedRevision !== "string" || expectedRevision.trim().length === 0) {
        return err(domainError(
          "validation.failed",
          "Expected mission-configuration revision must be a non-empty token.",
        ));
      }
      const validated = validateMissionDocument(document);
      if (!validated.ok) return validated;
      if (validated.value.id !== validId.value) {
        return err(domainError(
          "validation.failed",
          "Replacement mission configuration ID must match the requested repository ID.",
        ));
      }

      const targetPath = filePathFor(repositoryDirectory, validId.value);
      let lock;
      try {
        lock = await acquireLock(repositoryDirectory, targetPath);
      } catch (cause) {
        return resultFromFailure(cause, "Could not lock mission configuration.");
      }

      let outcome;
      try {
        const current = await readStoredDocument(repositoryDirectory, validId.value);
        if (current === undefined) {
          outcome = err(domainError(
            "persistence.document-not-found",
            "Mission configuration does not exist; replace never creates a new document.",
          ));
        } else if (current.revision !== expectedRevision) {
          outcome = err(domainError(
            "persistence.revision-conflict",
            "Mission configuration revision changed; reload before applying this replacement.",
          ));
        } else {
          const replacement = createStoredDocument(validId.value, validated.value.document);
          await replaceFileAtomically(
            repositoryDirectory,
            targetPath,
            serializeEnvelope(replacement),
          );
          outcome = ok(replacement);
        }
      } catch (cause) {
        outcome = resultFromFailure(cause, "Could not replace mission configuration.");
      }

      const releaseFailure = await releaseLock(repositoryDirectory, lock);
      if (releaseFailure !== undefined) {
        return err(domainError(
          "persistence.failed",
          "Mission-configuration write-lock cleanup failed; re-read the document before retrying.",
          releaseFailure,
        ));
      }
      return outcome;
    },
  });
}
