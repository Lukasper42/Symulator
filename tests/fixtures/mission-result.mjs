import { createEpoch, createTimeInstant, identifier } from "../../dist/foundation/index.js";
import { createInMemoryTelemetryRecorder } from "../../dist/telemetry/index.js";
import { missionDocument } from "./mission-document.mjs";

function value(result) {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

export async function createMissionResultPayload() {
  const mission = missionDocument();
  const epoch = value(createEpoch(mission.body.simulation.epoch.iso8601, mission.body.simulation.epoch.standard));
  const startAt = value(createTimeInstant(epoch, mission.body.simulation.startElapsedSeconds));
  const endAt = value(createTimeInstant(epoch, mission.body.simulation.endElapsedSeconds));
  const simulationId = identifier(mission.body.simulation.simulationId);
  const scenarioId = identifier(mission.body.simulation.scenarioId);
  const recorder = createInMemoryTelemetryRecorder(simulationId, scenarioId);

  for (const [sequence, at] of [[0, startAt], [1, endAt]]) {
    const published = await recorder.publish({
      snapshot: {
        simulationId,
        scenarioId,
        sequence,
        state: {
          at,
          vehicles: [{
            vehicleId: identifier("viewer-vehicle"),
            at,
            referenceFrame: identifier("earth-inertial"),
            translationalState: {
              position: { x: 1000 + sequence * 10, y: 20, z: 30 },
              velocity: { x: 1, y: 0, z: 0 },
            },
            massProperties: {
              mass: 100,
              centerOfMass: { x: 0, y: 0, z: 0 },
              inertiaTensor: {
                m11: 1, m12: 0, m13: 0,
                m21: 0, m22: 1, m23: 0,
                m31: 0, m32: 0, m33: 1,
              },
            },
            attitude: { x: 0, y: 0, z: 0, w: 1 },
            angularVelocity: { x: 0, y: 0, z: 0 },
          }],
          extensions: {},
        },
      },
      samples: [{
        channelId: identifier("altitude"),
        at,
        value: { kind: "scalar", value: 1234 + sequence * 10, siUnit: "m" },
      }],
    });
    if (!published.ok) throw new Error(published.error.message);
  }

  return {
    missionDocument: mission,
    integration: {
      status: "completed",
      finalAt: endAt,
      statistics: {
        acceptedSteps: 1, rejectedSteps: 0, derivativeEvaluations: 7,
        eventEvaluations: 0, eventRootIterations: 0,
        lastAcceptedStepSeconds: endAt.elapsed - startAt.elapsed,
        suggestedNextStepSeconds: endAt.elapsed - startAt.elapsed,
        maximumObservedErrorNorm: 0,
      },
      detectedEventId: null,
    },
    telemetryArchive: recorder.archive(),
  };
}
