import { err, ok, si } from "../foundation/index.js";
import type { DomainError, Result, TimeInstant } from "../foundation/index.js";
import { normalizeQuaternion } from "../mathematics/index.js";
import { restoreTelemetryArchive } from "../telemetry/index.js";
import type { TelemetryArchive, TelemetryFrame } from "../telemetry/index.js";
import type { VisualEntity, VisualizationFrame } from "./contracts.js";

type SnapshotVehicle = TelemetryFrame["snapshot"]["state"]["vehicles"][number];

const UNIT_QUATERNION_NORM_TOLERANCE = 32 * Number.EPSILON;

function failure(
  message: string,
  code: DomainError["code"] = "validation.failed",
): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

function sameInstant(left: TimeInstant, right: TimeInstant): boolean {
  if (typeof left !== "object" || left === null ||
      typeof left.epoch !== "object" || left.epoch === null) {
    return false;
  }
  return left.epoch.iso8601 === right.epoch.iso8601 &&
    left.epoch.standard === right.epoch.standard &&
    left.elapsed === right.elapsed;
}

function projectVehicle(
  vehicle: SnapshotVehicle,
  at: TimeInstant,
  sequence: number,
): Result<VisualEntity, DomainError> {
  if (typeof vehicle !== "object" || vehicle === null) {
    return err(failure("Visualization requires every snapshot vehicle to be an object.", "simulation.invalid-state"));
  }
  if (typeof vehicle.vehicleId !== "string" || vehicle.vehicleId.trim().length === 0 ||
      typeof vehicle.referenceFrame !== "string" || vehicle.referenceFrame.trim().length === 0) {
    return err(failure("Visualization requires a non-empty vehicle ID and reference-frame ID.", "coordinate.frame-mismatch"));
  }
  if (!sameInstant(vehicle.at, at)) {
    return err(failure("Vehicle state and telemetry snapshot must use the exact same simulation instant.", "simulation.invalid-time"));
  }

  const position = vehicle.translationalState?.position;
  if (typeof position !== "object" || position === null ||
      ![position.x, position.y, position.z].every(Number.isFinite)) {
    return err(failure("Visualization requires finite position components in the declared reference frame.", "simulation.invalid-state"));
  }

  const attitude = vehicle.attitude;
  if (typeof attitude !== "object" || attitude === null ||
      ![attitude.x, attitude.y, attitude.z, attitude.w].every(Number.isFinite)) {
    return err(failure("Visualization requires an explicit finite vehicle attitude.", "simulation.invalid-state"));
  }
  const quaternionNorm = Math.hypot(attitude.x, attitude.y, attitude.z, attitude.w);
  if (!Number.isFinite(quaternionNorm) || quaternionNorm === 0 ||
      Math.abs(quaternionNorm - 1) > UNIT_QUATERNION_NORM_TOLERANCE) {
    return err(failure(
      "Vehicle attitude must already be a unit quaternion; only floating-point round-off is normalized.",
      "mathematics.invalid-input",
    ));
  }
  const normalizedAttitude = normalizeQuaternion({
    x: attitude.x,
    y: attitude.y,
    z: attitude.z,
    w: attitude.w,
  });
  if (!normalizedAttitude.ok) return normalizedAttitude;

  return ok(Object.freeze({
    id: vehicle.vehicleId,
    referenceFrame: vehicle.referenceFrame,
    position: Object.freeze({
      x: si.meters(position.x),
      y: si.meters(position.y),
      z: si.meters(position.z),
    }),
    orientation: normalizedAttitude.value,
    metadata: Object.freeze({
      vehicleId: vehicle.vehicleId,
      positionUnit: "m",
      positionAxes: "x,y,z in the declared reference frame",
      orientationConvention: "active right-handed Hamilton; scalar-last; body-to-reference-frame",
      simulationTimeBasis: "source TimeInstant; no wall-clock time",
      snapshotSequence: String(sequence),
    }),
  }));
}

function projectFrame(frame: TelemetryFrame): Result<VisualizationFrame, DomainError> {
  const at = frame.snapshot.state.at;
  const entities: VisualEntity[] = [];
  const seenVehicleIds = new Set<string>();

  for (const vehicle of frame.snapshot.state.vehicles) {
    const projected = projectVehicle(vehicle, at, frame.snapshot.sequence);
    if (!projected.ok) return projected;
    if (seenVehicleIds.has(projected.value.id)) {
      return err(failure("A visualization frame cannot contain duplicate vehicle IDs.", "simulation.invalid-state"));
    }
    seenVehicleIds.add(projected.value.id);
    entities.push(projected.value);
  }

  return ok(Object.freeze({
    at,
    sourceTelemetry: frame,
    entities: Object.freeze(entities),
  }));
}

/**
 * Project a validated telemetry archive into renderer-neutral poses.
 *
 * One visualization frame is produced for each telemetry frame. Vehicle
 * positions remain in their declared reference frames and SI metres; no
 * coordinate transform, resampling, interpolation, or wall-clock timestamp
 * is introduced. Every vehicle must provide a time-matched position and a
 * unit body-to-reference-frame quaternion.
 */
export async function projectTelemetryArchive(
  archive: TelemetryArchive,
): Promise<Result<readonly VisualizationFrame[], DomainError>> {
  try {
    const restored = await restoreTelemetryArchive(archive);
    if (!restored.ok) return restored;

    const frames = restored.value.archive().frames;
    const projectedFrames: VisualizationFrame[] = [];
    for (const frame of frames) {
      const projected = projectFrame(frame);
      if (!projected.ok) return projected;
      projectedFrames.push(projected.value);
    }

    return ok(Object.freeze(projectedFrames));
  } catch (cause) {
    return err(Object.freeze({
      name: "DomainError",
      code: "data.unavailable",
      message: "Telemetry archive could not be projected into visualization frames.",
      cause,
    }));
  }
}
