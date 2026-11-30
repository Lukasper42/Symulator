function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finitePoint(value, label) {
  if (!isRecord(value) ||
      ![value.x, value.y, value.z].every((component) =>
        typeof component === "number" && Number.isFinite(component))) {
    throw new TypeError(label + " must contain three finite coordinates.");
  }
  return Object.freeze({ x: value.x, y: value.y, z: value.z });
}

function projectedPoint(point, center, scale, cosineYaw, sineYaw, cosinePitch, sinePitch) {
  const yawX = cosineYaw * point.x - sineYaw * point.y;
  const yawY = sineYaw * point.x + cosineYaw * point.y;
  const pitchedY = cosinePitch * yawY - sinePitch * point.z;
  const result = Object.freeze({
    x: center.x + yawX * scale,
    y: center.y - pitchedY * scale,
  });
  if (!Number.isFinite(result.x) || !Number.isFinite(result.y)) {
    throw new RangeError("Scene projection exceeded the finite screen-coordinate range.");
  }
  return result;
}

/**
 * Create a deterministic orthographic view of already-projected SI position
 * offsets. This function performs presentation projection only; it does not
 * transform reference frames or interpolate telemetry.
 */
export function buildMissionSceneGeometry(input) {
  if (!isRecord(input)) throw new TypeError("Scene geometry input is required.");

  const width = input.width;
  const height = input.height;
  const yaw = input.yaw;
  const pitch = input.pitch;
  const zoom = input.zoom;
  if (![width, height, yaw, pitch, zoom].every(Number.isFinite) ||
      width <= 0 || height <= 0 || zoom < 0.05 || zoom > 20) {
    throw new RangeError("Scene viewport, camera angles and zoom must be finite and within supported bounds.");
  }
  if (!Array.isArray(input.segments)) {
    throw new TypeError("Trajectory segments must be an array.");
  }

  const segments = [];
  let radius = 1;
  const includeInBounds = (point) => {
    radius = Math.max(radius, Math.abs(point.x), Math.abs(point.y), Math.abs(point.z));
  };
  for (let segmentIndex = 0; segmentIndex < input.segments.length; segmentIndex += 1) {
    if (!(segmentIndex in input.segments) || !Array.isArray(input.segments[segmentIndex])) {
      throw new TypeError("Trajectory segments must be dense arrays.");
    }
    const sourceSegment = input.segments[segmentIndex];
    const segment = [];
    for (let pointIndex = 0; pointIndex < sourceSegment.length; pointIndex += 1) {
      if (!(pointIndex in sourceSegment)) throw new TypeError("Trajectory samples must not be sparse.");
      const point = finitePoint(sourceSegment[pointIndex], "Trajectory sample");
      segment.push(point);
      includeInBounds(point);
    }
    if (segment.length > 0) segments.push(Object.freeze(segment));
  }

  const currentPosition = input.currentPosition === null
    ? null
    : finitePoint(input.currentPosition, "Current position");
  if (currentPosition !== null) includeInBounds(currentPosition);

  let bodyAxes = null;
  if (input.bodyAxes !== null) {
    if (!Array.isArray(input.bodyAxes) || input.bodyAxes.length !== 3 ||
        currentPosition === null) {
      throw new TypeError("Body axes require exactly three unit vectors and a current vehicle position.");
    }
    bodyAxes = input.bodyAxes.map((axis, index) => {
      const vector = finitePoint(axis, "Body axis " + index);
      const magnitude = Math.hypot(vector.x, vector.y, vector.z);
      if (!Number.isFinite(magnitude) || Math.abs(magnitude - 1) > 1e-10) {
        throw new RangeError("Body axes must be unit vectors in the declared reference frame.");
      }
      return vector;
    });
  }

  const scale = Math.min(width, height) * 0.38 / radius * zoom;
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError("Scene scale is outside the finite Float64 range.");
  }

  const center = Object.freeze({ x: width / 2, y: height / 2 });
  const cosineYaw = Math.cos(yaw);
  const sineYaw = Math.sin(yaw);
  const cosinePitch = Math.cos(pitch);
  const sinePitch = Math.sin(pitch);
  const project = (point) => projectedPoint(
    point, center, scale, cosineYaw, sineYaw, cosinePitch, sinePitch,
  );

  const axisLength = radius * 0.75;
  const axes = Object.freeze([
    Object.freeze({ label: "+X", from: center, to: project({ x: axisLength, y: 0, z: 0 }) }),
    Object.freeze({ label: "+Y", from: center, to: project({ x: 0, y: axisLength, z: 0 }) }),
    Object.freeze({ label: "+Z", from: center, to: project({ x: 0, y: 0, z: axisLength }) }),
  ]);

  const trajectorySegments = Object.freeze(segments.map((segment) =>
    Object.freeze(segment.map(project)),
  ));
  const current = currentPosition === null ? null : project(currentPosition);
  const bodyAxisLength = radius * 0.14;
  const bodyAxisSegments = bodyAxes === null || currentPosition === null
    ? Object.freeze([])
    : Object.freeze(bodyAxes.map((axis, index) => {
        const endpoint = Object.freeze({
          x: currentPosition.x + axis.x * bodyAxisLength,
          y: currentPosition.y + axis.y * bodyAxisLength,
          z: currentPosition.z + axis.z * bodyAxisLength,
        });
        return Object.freeze({
          label: ["xᵦ", "yᵦ", "zᵦ"][index],
          from: current,
          to: project(endpoint),
        });
      }));

  return Object.freeze({
    origin: center,
    axes,
    trajectorySegments,
    current,
    bodyAxes: bodyAxisSegments,
    viewRadiusMeters: radius,
    scale,
  });
}
