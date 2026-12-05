import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

import {
  createMissionConfigurationFileRepository,
  MAX_MISSION_CONFIGURATION_FILE_BYTES,
} from "../../scripts/mission-configuration-store.mjs";
import { missionDocument } from "../fixtures/mission-document.mjs";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

async function withRepository(run) {
  const directory = await mkdtemp(join(tmpdir(), "symulator-mission-config-"));
  try {
    const repository = await createMissionConfigurationFileRepository(directory);
    await run(directory, repository);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function pathFor(directory, id) {
  const fileName = createHash("sha256").update(id, "utf8").digest("hex") + ".json";
  return join(directory, fileName);
}

test("creates and finds an immutable, versioned mission configuration", async () => {
  await withRepository(async (directory, repository) => {
    const document = missionDocument();
    const stored = value(await repository.create(document));
    const found = value(await repository.find(document.id));

    assert.equal(stored.id, document.id);
    assert.match(stored.revision, /^[0-9a-f-]{36}$/);
    assert.equal(new Date(stored.savedAtIso8601).toISOString(), stored.savedAtIso8601);
    assert.deepEqual(found, stored);
    assert.equal(Object.isFrozen(found), true);
    assert.equal(Object.isFrozen(found.document), true);
    assert.equal(Object.isFrozen(found.document.body.simulation), true);
    assert.equal(Object.isFrozen(document), false);

    const metadata = await stat(pathFor(directory, document.id));
    assert.equal(metadata.mode & 0o077, 0);
    assert.deepEqual(await readdir(directory), [createHash("sha256").update(document.id).digest("hex") + ".json"]);
  });
});

test("missing documents are distinct from invalid or corrupt documents", async () => {
  await withRepository(async (_directory, repository) => {
    const missing = await repository.find("not-present");
    assert.equal(missing.ok, true);
    assert.equal(missing.value, undefined);

    const invalidId = await repository.find(" ");
    assert.equal(invalidId.ok, false);
    assert.equal(invalidId.error.code, "validation.failed");
  });
});

test("create is atomic and never overwrites an existing configuration", async () => {
  await withRepository(async (directory, repository) => {
    const document = missionDocument();
    const outcomes = await Promise.all([
      repository.create(document),
      repository.create(document),
    ]);
    assert.equal(outcomes.filter((result) => result.ok).length, 1);
    assert.equal(outcomes.filter((result) => !result.ok).length, 1);
    const rejected = outcomes.find((result) => !result.ok);
    assert.equal(rejected.error.code, "persistence.document-exists");

    const stored = value(await repository.find(document.id));
    assert.deepEqual(stored.document, document);
    assert.deepEqual(await readdir(directory), [createHash("sha256").update(document.id).digest("hex") + ".json"]);
  });
});

test("invalid mission input is rejected before any file is published", async () => {
  await withRepository(async (directory, repository) => {
    const document = missionDocument();
    document.schemaVersion = "2";
    const result = await repository.create(document);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "validation.failed");
    assert.deepEqual(await readdir(directory), []);
  });
});

test("replace requires the current revision, releases its lock and always issues a new revision", async () => {
  await withRepository(async (directory, repository) => {
    const original = missionDocument();
    const created = value(await repository.create(original));
    const replacement = missionDocument({ simulation: { endElapsedSeconds: 20 } });
    const replaced = value(await repository.replace(created.id, created.revision, replacement));

    assert.notEqual(replaced.revision, created.revision);
    assert.equal(replaced.document.body.simulation.endElapsedSeconds, 20);

    const stale = await repository.replace(created.id, created.revision, original);
    assert.equal(stale.ok, false);
    assert.equal(stale.error.code, "persistence.revision-conflict");

    const current = value(await repository.find(created.id));
    assert.equal(current.revision, replaced.revision);
    assert.equal(current.document.body.simulation.endElapsedSeconds, 20);
    assert.equal((await readdir(directory)).some((name) => name.endsWith(".lock")), false);
  });
});

test("replace does not upsert and rejects a mismatched document ID", async () => {
  await withRepository(async (_directory, repository) => {
    const document = missionDocument();
    const missingDocument = { ...document, id: "missing-id" };
    const missing = await repository.replace("missing-id", "revision", missingDocument);
    assert.equal(missing.ok, false);
    assert.equal(missing.error.code, "persistence.document-not-found");

    const created = value(await repository.create(document));
    const mismatched = await repository.replace(
      created.id,
      created.revision,
      { ...document, id: "different-id" },
    );
    assert.equal(mismatched.ok, false);
    assert.equal(mismatched.error.code, "validation.failed");
  });
});

test("concurrent replacements cannot silently lose an update", async () => {
  await withRepository(async (_directory, repository) => {
    const original = missionDocument();
    const created = value(await repository.create(original));
    const first = missionDocument({ simulation: { endElapsedSeconds: 20 } });
    const second = missionDocument({ simulation: { endElapsedSeconds: 30 } });

    const outcomes = await Promise.all([
      repository.replace(created.id, created.revision, first),
      repository.replace(created.id, created.revision, second),
    ]);
    assert.equal(outcomes.filter((result) => result.ok).length, 1);
    assert.equal(outcomes.filter((result) => !result.ok).length, 1);
    const rejected = outcomes.find((result) => !result.ok);
    assert.ok(
      rejected.error.code === "persistence.locked" ||
      rejected.error.code === "persistence.revision-conflict",
    );

    const current = value(await repository.find(created.id));
    assert.ok(
      current.document.body.simulation.endElapsedSeconds === 20 ||
      current.document.body.simulation.endElapsedSeconds === 30,
    );
    const staleRetry = await repository.replace(created.id, created.revision, original);
    assert.equal(staleRetry.ok, false);
    assert.equal(staleRetry.error.code, "persistence.revision-conflict");
  });
});

test("an existing writer lock fails closed and is not removed by another writer", async () => {
  await withRepository(async (directory, repository) => {
    const document = missionDocument();
    const created = value(await repository.create(document));
    const lockPath = pathFor(directory, document.id) + ".lock";
    await writeFile(lockPath, "active-or-stale-lock", { mode: 0o600 });

    const result = await repository.replace(created.id, created.revision, document);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "persistence.locked");
    assert.equal(await readFile(lockPath, "utf8"), "active-or-stale-lock");
  });
});

test("tampered configuration payload fails its SHA-256 integrity check", async () => {
  await withRepository(async (directory, repository) => {
    const document = missionDocument();
    value(await repository.create(document));
    const path = pathFor(directory, document.id);
    const envelope = JSON.parse(await readFile(path, "utf8"));
    envelope.storedDocument.document.body.name = "tampered";
    await writeFile(path, JSON.stringify(envelope), "utf8");

    const result = await repository.find(document.id);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "persistence.failed");
    assert.match(result.error.message, /SHA-256 integrity check failed/);
  });
});

test("unsupported repository schema versions fail closed", async () => {
  await withRepository(async (directory, repository) => {
    const document = missionDocument();
    value(await repository.create(document));
    const path = pathFor(directory, document.id);
    const envelope = JSON.parse(await readFile(path, "utf8"));
    envelope.schemaVersion = "2";
    await writeFile(path, JSON.stringify(envelope), "utf8");

    const result = await repository.find(document.id);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "persistence.failed");
    assert.match(result.error.message, /Unsupported mission-configuration file schema version/);
  });
});

test("the CLI creates, shows, exports and compare-and-swap replaces a mission configuration", async () => {
  await withRepository(async (directory) => {
    const inputPath = join(directory, "mission-input.json");
    await writeFile(inputPath, JSON.stringify(missionDocument()), "utf8");

    const created = spawnSync(
      process.execPath,
      ["scripts/mission-config.mjs", "create", directory, inputPath],
      { cwd: process.cwd(), encoding: "utf8" },
    );
    assert.equal(created.status, 0, created.stderr);
    const createdMetadata = JSON.parse(created.stdout);

    const shown = spawnSync(
      process.execPath,
      ["scripts/mission-config.mjs", "show", directory, createdMetadata.id],
      { cwd: process.cwd(), encoding: "utf8" },
    );
    assert.equal(shown.status, 0, shown.stderr);
    const shownDocument = JSON.parse(shown.stdout);
    assert.equal(shownDocument.revision, createdMetadata.revision);
    assert.equal(shownDocument.document.id, createdMetadata.id);

    const exported = spawnSync(
      process.execPath,
      ["scripts/mission-config.mjs", "export", directory, createdMetadata.id],
      { cwd: process.cwd(), encoding: "utf8" },
    );
    assert.equal(exported.status, 0, exported.stderr);
    assert.deepEqual(JSON.parse(exported.stdout), shownDocument.document);

    const replacementPath = join(directory, "mission-replacement.json");
    await writeFile(
      replacementPath,
      JSON.stringify(missionDocument({ simulation: { endElapsedSeconds: 25 } })),
      "utf8",
    );
    const replaced = spawnSync(
      process.execPath,
      [
        "scripts/mission-config.mjs",
        "replace",
        directory,
        replacementPath,
        createdMetadata.revision,
      ],
      { cwd: process.cwd(), encoding: "utf8" },
    );
    assert.equal(replaced.status, 0, replaced.stderr);
    const replacedMetadata = JSON.parse(replaced.stdout);
    assert.notEqual(replacedMetadata.revision, createdMetadata.revision);
  });
});


test("rejects a mission document larger than the configured file bound before publication", async () => {
  await withRepository(async (directory, repository) => {
    const document = missionDocument();
    document.auditNote = "x".repeat(MAX_MISSION_CONFIGURATION_FILE_BYTES);
    const result = await repository.create(document);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "validation.failed");
    assert.deepEqual(await readdir(directory), []);
  });
});

test("rejects symlinked mission-configuration files", async () => {
  await withRepository(async (directory, repository) => {
    const document = missionDocument();
    const target = join(directory, "external-target.json");
    await writeFile(target, "{}");
    await symlink(target, pathFor(directory, document.id));

    const result = await repository.find(document.id);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "persistence.failed");
  });
});

test("repository factory rejects a symlink directory", async () => {
  const parent = await mkdtemp(join(tmpdir(), "symulator-mission-config-link-"));
  const actual = join(parent, "actual");
  const alias = join(parent, "alias");
  try {
    await mkdir(actual);
    await symlink(actual, alias, "dir");
    await assert.rejects(
      createMissionConfigurationFileRepository(alias),
      /existing real directory/,
    );
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
