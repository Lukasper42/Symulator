import { loadMissionResultFile } from "./mission-result-store.mjs";

const arguments_ = process.argv.slice(2);
if (arguments_.length !== 1) {
  process.stderr.write("Usage: npm run inspect-result -- <mission-result.json>\n");
  process.exitCode = 2;
} else {
  try {
    const result = await loadMissionResultFile(arguments_[0]);
    const first = result.telemetryArchive.frames[0];
    const last = result.telemetryArchive.frames[result.telemetryArchive.frames.length - 1];
    process.stdout.write("Verified mission result\n");
    process.stdout.write("Mission: " + result.configuration.name + " (" + result.configuration.id + ")\n");
    process.stdout.write("Simulation: " + result.configuration.simulation.simulationId + "\n");
    process.stdout.write("Telemetry frames: " + result.telemetryArchive.frames.length + "\n");
    process.stdout.write(
      "Simulation elapsed: " + first.snapshot.state.at.elapsed + " s to " +
      last.snapshot.state.at.elapsed + " s\n",
    );
    process.stdout.write(
      "Integration: " + result.integration.status + "; accepted steps: " +
      result.integration.statistics.acceptedSteps + "; rejected steps: " +
      result.integration.statistics.rejectedSteps + "\n",
    );
    if (result.integration.detectedEventId !== null) {
      process.stdout.write("Detected event: " + result.integration.detectedEventId + "\n");
    }
    process.stdout.write("Integrity: SHA-256 verified (not an authenticity signature).\n");
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Unknown mission-result error.";
    process.stderr.write("Could not restore mission result: " + message + "\n");
    process.exitCode = 1;
  }
}
