import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { resolve } from "node:path";
import {
  createMissionConfigurationFileRepository,
  MAX_MISSION_CONFIGURATION_FILE_BYTES,
} from "./mission-configuration-store.mjs";

async function readMissionDocument(path) {
  const noFollow = constants.O_NOFOLLOW;
  if (typeof noFollow !== "number" || noFollow === 0) {
    throw new Error("This host does not expose O_NOFOLLOW; refusing to read mission files without symlink protection.");
  }
  const handle = await open(path, constants.O_RDONLY | noFollow);
  try {
    const metadata = await handle.stat();
    if (!metadata.isFile()) {
      throw new Error("Mission input must be a regular file.");
    }
    if (metadata.size > MAX_MISSION_CONFIGURATION_FILE_BYTES) {
      throw new Error("Mission input exceeds the 2 MiB size limit.");
    }
    const bytes = await handle.readFile();
    if (bytes.length > MAX_MISSION_CONFIGURATION_FILE_BYTES) {
      throw new Error("Mission input grew beyond the 2 MiB size limit while being read.");
    }
    const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return JSON.parse(source);
  } finally {
    await handle.close();
  }
}

function usage() {
  process.stderr.write(
    "Usage:\n" +
    "  npm run mission-config -- create <repository-directory> <mission.json>\n" +
    "  npm run mission-config -- show <repository-directory> <mission-id>\n" +
    "  npm run mission-config -- export <repository-directory> <mission-id>\n" +
    "  npm run mission-config -- replace <repository-directory> <mission.json> <expected-revision>\n",
  );
}

function writeFailure(result) {
  process.stderr.write(
    "Mission configuration operation failed [" + result.error.code + "]: " +
    result.error.message + "\n",
  );
  process.exitCode = 1;
}

async function main() {
  const arguments_ = process.argv.slice(2);
  const command = arguments_[0];
  const directory = arguments_[1];

  if (typeof directory !== "string" || directory.trim().length === 0) {
    usage();
    process.exitCode = 2;
    return;
  }

  const expectedArgumentCount =
    command === "create" || command === "show" || command === "export" ? 3 :
    command === "replace" ? 4 : -1;
  if (arguments_.length !== expectedArgumentCount) {
    usage();
    process.exitCode = 2;
    return;
  }

  const repository = await createMissionConfigurationFileRepository(directory);
  if (command === "show" || command === "export") {
    const result = await repository.find(arguments_[2]);
    if (!result.ok) {
      writeFailure(result);
      return;
    }
    if (result.value === undefined) {
      process.stderr.write("Mission configuration was not found.\n");
      process.exitCode = 1;
      return;
    }
    const output = command === "export" ? result.value.document : result.value;
    process.stdout.write(JSON.stringify(output, null, 2) + "\n");
    return;
  }

  const documentPath = resolve(arguments_[2]);
  const document = await readMissionDocument(documentPath);
  const result = command === "create"
    ? await repository.create(document)
    : await repository.replace(document.id, arguments_[3], document);
  if (!result.ok) {
    writeFailure(result);
    return;
  }
  process.stdout.write(JSON.stringify({
    id: result.value.id,
    revision: result.value.revision,
    savedAtIso8601: result.value.savedAtIso8601,
  }, null, 2) + "\n");
}

try {
  await main();
} catch (cause) {
  const message = cause instanceof Error ? cause.message : "Unknown mission-configuration CLI error.";
  process.stderr.write("Mission configuration CLI failed: " + message + "\n");
  process.exitCode = 1;
}
