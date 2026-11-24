import { open, unlink } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { executeMissionConfiguration } from "../dist/application/index.js";

const MAX_MISSION_FILE_BYTES = 1_048_576;

async function readMissionFile(path) {
  const handle = await open(path, "r");
  try {
    const metadata = await handle.stat();
    if (!metadata.isFile()) {
      throw new Error("Mission input must be a regular file.");
    }
    if (metadata.size > MAX_MISSION_FILE_BYTES) {
      throw new Error("Mission input exceeds the 1 MiB size limit.");
    }
    const source = await handle.readFile({ encoding: "utf8" });
    return JSON.parse(source);
  } finally {
    await handle.close();
  }
}

async function writeNewResultFile(path, content) {
  const handle = await open(path, "wx", 0o600);
  try {
    await handle.writeFile(content, { encoding: "utf8" });
    await handle.sync();
  } catch (cause) {
    await handle.close();
    await unlink(path);
    throw cause;
  }
  await handle.close();
}

async function main() {
  const arguments_ = process.argv.slice(2);
  if (arguments_.length !== 2) {
    process.stderr.write(
      "Usage: npm run simulate -- <mission.json> <new-result.json>\n",
    );
    process.exitCode = 2;
    return;
  }

  const inputPath = resolve(arguments_[0]);
  const outputPath = resolve(arguments_[1]);
  if (inputPath === outputPath) {
    process.stderr.write("Mission input and result output must be different paths.\n");
    process.exitCode = 2;
    return;
  }

  let raw;
  try {
    raw = await readMissionFile(inputPath);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Unknown file or JSON error.";
    process.stderr.write("Could not read mission input: " + message + "\n");
    process.exitCode = 1;
    return;
  }

  const execution = await executeMissionConfiguration(raw);
  if (!execution.ok) {
    process.stderr.write(
      "Mission execution failed [" + execution.error.code + "]: " +
      execution.error.message + "\n",
    );
    process.exitCode = 1;
    return;
  }

  let output;
  try {
    output = JSON.stringify(execution.value, null, 2) + "\n";
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Unknown serialization error.";
    process.stderr.write("Could not serialize mission result: " + message + "\n");
    process.exitCode = 1;
    return;
  }

  try {
    await writeNewResultFile(outputPath, output);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Unknown file write error.";
    process.stderr.write("Could not create result file (existing files are never overwritten): " + message + "\n");
    process.exitCode = 1;
    return;
  }

  const finalElapsed = execution.value.flight.integration.finalAt.elapsed;
  const termination = execution.value.flight.integration.detectedEvent?.id ?? "requested-end-time";
  process.stdout.write(
    "Mission executed. Final simulation elapsed time: " + finalElapsed +
    " s; termination: " + termination + "; result: " +
    relative(process.cwd(), outputPath) + "\n",
  );
}

await main();
