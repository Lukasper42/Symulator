import { rotateVectorByQuaternion } from "../dist/mathematics/index.js";
import {
  decodeMissionResultBytes,
  restoreMissionResultDocument,
} from "./mission-result-loader.js";
import { buildMissionSceneGeometry } from "./mission-viewer-geometry.js";

const MAX_RESULT_FILE_BYTES = 256 * 1024 * 1024;
const fileInput = document.getElementById("result-file");
const statusElement = document.getElementById("status");
const summaryPanel = document.getElementById("mission-summary");
const viewerPanel = document.getElementById("viewer");
const vehicleSelect = document.getElementById("vehicle-select");
const sampleIndexInput = document.getElementById("sample-index");
const sampleIndexLabel = document.getElementById("sample-index-label");
const sampleTime = document.getElementById("sample-time");
const sceneCaption = document.getElementById("scene-caption");
const canvas = document.getElementById("scene-canvas");
const telemetryRows = document.getElementById("telemetry-rows");
const context = canvas.getContext("2d");
const cameraButtons = [
  document.getElementById("rotate-left"),
  document.getElementById("rotate-right"),
  document.getElementById("rotate-up"),
  document.getElementById("rotate-down"),
  document.getElementById("zoom-out"),
  document.getElementById("zoom-in"),
];

let loadedResult = null;
let selectedVehicleId = "";
let selectedIndex = 0;
let yaw = -0.65;
let pitch = 0.55;
let zoom = 1;
let dragging = false;
let lastPointer = { x: 0, y: 0 };

function setStatus(message, kind = "info") {
  statusElement.textContent = message;
  statusElement.dataset.kind = kind;
}

function formatNumber(value) {
  return new Intl.NumberFormat(undefined, { maximumSignificantDigits: 8 }).format(value);
}

function formatInstant(instant) {
  return "t = " + formatNumber(instant.elapsed) + " s · " +
    instant.epoch.iso8601 + " (" + instant.epoch.standard + ")";
}

function setText(id, value) {
  document.getElementById(id).textContent = value;
}

function renderSummary() {
  const mission = loadedResult.mission;
  const configuration = mission.configuration;
  setText("summary-name", configuration.name);
  setText("summary-id", configuration.id);
  setText(
    "summary-identities",
    configuration.simulation.simulationId + " / " + configuration.simulation.scenarioId,
  );
  setText(
    "summary-epoch",
    configuration.simulation.epoch.iso8601 + " (" + configuration.simulation.epoch.standard + ")",
  );
  setText(
    "summary-interval",
    formatNumber(configuration.simulation.startAt.elapsed) + " s → " +
      formatNumber(configuration.simulation.endAt.elapsed) + " s",
  );
  setText(
    "summary-integration",
    mission.integration.status + " · accepted " +
      mission.integration.statistics.acceptedSteps + " · rejected " +
      mission.integration.statistics.rejectedSteps,
  );
  setText(
    "summary-samples",
    String(mission.telemetryArchive.frames.length) + " recorded frames",
  );
  setText("summary-digest", loadedResult.integrity.digest);
}

function availableVehicleIds() {
  const ids = new Set();
  for (const frame of loadedResult.visualizationFrames) {
    for (const entity of frame.entities) ids.add(entity.id);
  }
  return [...ids].sort();
}

function renderVehicleOptions() {
  const ids = availableVehicleIds();
  vehicleSelect.replaceChildren();
  if (ids.length === 0) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No vehicle states in archive";
    vehicleSelect.append(option);
    vehicleSelect.disabled = true;
    selectedVehicleId = "";
    return;
  }
  for (const id of ids) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = id;
    vehicleSelect.append(option);
  }
  vehicleSelect.disabled = false;
  selectedVehicleId = ids[0];
  vehicleSelect.value = selectedVehicleId;
}

function currentTelemetryFrame() {
  return loadedResult.mission.telemetryArchive.frames[selectedIndex];
}

function formatTelemetryValue(value) {
  switch (value.kind) {
    case "scalar":
      return formatNumber(value.value) + " " + value.siUnit;
    case "vector3":
      return "(" + formatNumber(value.value.x) + ", " +
        formatNumber(value.value.y) + ", " + formatNumber(value.value.z) +
        ") " + value.siUnit;
    case "text":
      return value.value;
    case "boolean":
      return value.value ? "true" : "false";
    default:
      return "Unsupported telemetry value";
  }
}

function renderTelemetry() {
  const frame = currentTelemetryFrame();
  sampleIndexLabel.textContent = (selectedIndex + 1) + " / " +
    loadedResult.mission.telemetryArchive.frames.length;
  sampleTime.textContent = formatInstant(frame.snapshot.state.at) +
    " · sequence " + frame.snapshot.sequence;

  telemetryRows.replaceChildren();
  if (frame.samples.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 2;
    cell.textContent = "No telemetry channels were recorded at this sample.";
    row.append(cell);
    telemetryRows.append(row);
    return;
  }

  for (const sample of frame.samples) {
    const row = document.createElement("tr");
    const channel = document.createElement("td");
    const value = document.createElement("td");
    channel.textContent = sample.channelId;
    value.textContent = formatTelemetryValue(sample.value);
    row.append(channel, value);
    telemetryRows.append(row);
  }
}

function relativePosition(position, origin) {
  return Object.freeze({
    x: position.x - origin.x,
    y: position.y - origin.y,
    z: position.z - origin.z,
  });
}

function collectVehicleSeries(vehicleId) {
  let referenceFrame = null;
  let origin = null;
  let originAt = null;
  let currentEntity = null;
  let currentPosition = null;
  const segments = [];
  let activeSegment = [];

  const flushSegment = () => {
    if (activeSegment.length > 0) segments.push(Object.freeze(activeSegment));
    activeSegment = [];
  };

  for (let index = 0; index < loadedResult.visualizationFrames.length; index += 1) {
    const frame = loadedResult.visualizationFrames[index];
    const entity = frame.entities.find((candidate) => candidate.id === vehicleId);
    if (entity === undefined) {
      flushSegment();
      continue;
    }
    if (referenceFrame === null) {
      referenceFrame = entity.referenceFrame;
    } else if (referenceFrame !== entity.referenceFrame) {
      throw new Error(
        "Vehicle reference frame changed within this archive. Frames are not combined or transformed by the viewer.",
      );
    }
    if (origin === null) {
      origin = entity.position;
      originAt = frame.at;
    }
    const offset = relativePosition(entity.position, origin);
    activeSegment.push(offset);
    if (index === selectedIndex) {
      currentEntity = entity;
      currentPosition = offset;
    }
  }
  flushSegment();

  if (origin === null || originAt === null || referenceFrame === null) return null;
  return Object.freeze({
    referenceFrame,
    originAt,
    segments: Object.freeze(segments),
    currentEntity,
    currentPosition,
  });
}

function rotatedBodyAxes(entity) {
  const basis = [
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 1 },
  ];
  return Object.freeze(basis.map((axis) => {
    const rotated = rotateVectorByQuaternion(entity.orientation, axis);
    if (!rotated.ok) {
      throw new Error("Could not rotate a body axis using the recorded quaternion: " + rotated.error.message);
    }
    return rotated.value;
  }));
}

function drawArrow(from, to, label, color) {
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = 1.6;
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(to.x, to.y);
  context.stroke();

  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const headLength = 8;
  context.beginPath();
  context.moveTo(to.x, to.y);
  context.lineTo(
    to.x - headLength * Math.cos(angle - 0.45),
    to.y - headLength * Math.sin(angle - 0.45),
  );
  context.lineTo(
    to.x - headLength * Math.cos(angle + 0.45),
    to.y - headLength * Math.sin(angle + 0.45),
  );
  context.closePath();
  context.fill();
  context.font = "12px system-ui, sans-serif";
  context.fillText(label, to.x + 6, to.y + 5);
}

function clearCanvas() {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
}

function drawGeometry(geometry) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(width * pixelRatio));
  canvas.height = Math.max(1, Math.round(height * pixelRatio));
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);

  const axisColors = ["#b43c32", "#267a4a", "#2869a8"];
  for (let index = 0; index < geometry.axes.length; index += 1) {
    const axis = geometry.axes[index];
    drawArrow(axis.from, axis.to, axis.label, axisColors[index]);
  }

  context.strokeStyle = "#34495a";
  context.fillStyle = "#34495a";
  context.lineWidth = 2;
  context.lineJoin = "round";
  context.lineCap = "round";
  for (const segment of geometry.trajectorySegments) {
    if (segment.length === 0) continue;
    if (segment.length === 1) {
      context.beginPath();
      context.arc(segment[0].x, segment[0].y, 3, 0, Math.PI * 2);
      context.fill();
      continue;
    }
    context.beginPath();
    context.moveTo(segment[0].x, segment[0].y);
    for (let index = 1; index < segment.length; index += 1) {
      context.lineTo(segment[index].x, segment[index].y);
    }
    context.stroke();
  }

  const bodyColors = ["#d36b24", "#168b83", "#7552a3"];
  for (let index = 0; index < geometry.bodyAxes.length; index += 1) {
    const axis = geometry.bodyAxes[index];
    drawArrow(axis.from, axis.to, axis.label, bodyColors[index]);
  }

  if (geometry.current !== null) {
    context.beginPath();
    context.arc(geometry.current.x, geometry.current.y, 5, 0, Math.PI * 2);
    context.fillStyle = "#17212b";
    context.fill();
    context.lineWidth = 1.5;
    context.strokeStyle = "#fff";
    context.stroke();
  }
}

function renderScene() {
  if (context === null) {
    sceneCaption.textContent = "This browser does not provide a 2D canvas context.";
    return;
  }
  clearCanvas();
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  if (selectedVehicleId === "") {
    sceneCaption.textContent = "The archive contains no vehicle pose samples.";
    return;
  }

  try {
    const series = collectVehicleSeries(selectedVehicleId);
    if (series === null) {
      sceneCaption.textContent = "No pose was recorded for this vehicle.";
      return;
    }
    const bodyAxes = series.currentEntity === null
      ? null
      : rotatedBodyAxes(series.currentEntity);
    const geometry = buildMissionSceneGeometry({
      segments: series.segments,
      currentPosition: series.currentPosition,
      bodyAxes,
      width,
      height,
      yaw,
      pitch,
      zoom,
    });
    drawGeometry(geometry);
    sceneCaption.textContent =
      "Δr = r(t) − r(t₀), origin at " + formatInstant(series.originAt) +
      "; right-handed axes aligned with " + series.referenceFrame + " (m), view radius parameter " +
      formatNumber(geometry.viewRadiusMeters) + " m." +
      (series.currentEntity === null
        ? " No pose exists at this sample; no interpolation is performed."
        : " Body axes xᵦ/yᵦ/zᵦ use the active body-to-frame quaternion.");
  } catch (cause) {
    clearCanvas();
    sceneCaption.textContent = cause instanceof Error
      ? cause.message
      : "Scene projection failed for this sample.";
  }
}

function renderSelection() {
  if (loadedResult === null) return;
  renderTelemetry();
  renderScene();
}

function setCameraControlsEnabled(enabled) {
  for (const button of cameraButtons) button.disabled = !enabled;
}

function adjustCamera(deltaYaw, deltaPitch, zoomFactor = 1) {
  yaw += deltaYaw;
  pitch = Math.max(-1.45, Math.min(1.45, pitch + deltaPitch));
  zoom = Math.max(0.2, Math.min(5, zoom * zoomFactor));
  renderScene();
}

async function loadSelectedFile() {
  const file = fileInput.files?.item(0);
  if (file === null || file === undefined) return;
  if (file.size > MAX_RESULT_FILE_BYTES) {
    setStatus("The selected result exceeds the 256 MiB file limit. The previously loaded result is unchanged.", "error");
    fileInput.value = "";
    return;
  }

  fileInput.disabled = true;
  setStatus("Reading and validating " + file.name + "…");
  try {
    const bytes = await file.arrayBuffer();
    const decoded = decodeMissionResultBytes(bytes);
    if (!decoded.ok) {
      throw new Error("[" + decoded.error.code + "] " + decoded.error.message);
    }
    const restored = await restoreMissionResultDocument(decoded.value);
    if (!restored.ok) {
      throw new Error("[" + restored.error.code + "] " + restored.error.message);
    }

    // Replace the visible document only after digest, schema, archive and pose
    // projection have all succeeded. A failed load preserves the previous view.
    loadedResult = restored.value;
    selectedIndex = loadedResult.mission.telemetryArchive.frames.length - 1;
    renderVehicleOptions();
    sampleIndexInput.min = "0";
    sampleIndexInput.max = String(loadedResult.mission.telemetryArchive.frames.length - 1);
    sampleIndexInput.value = String(selectedIndex);
    sampleIndexInput.disabled = loadedResult.mission.telemetryArchive.frames.length <= 1;
    setCameraControlsEnabled(true);
    renderSummary();
    summaryPanel.hidden = false;
    viewerPanel.hidden = false;
    renderSelection();
    setStatus(
      "Verified result loaded: " + file.name + " · SHA-256 checked · " +
        loadedResult.mission.telemetryArchive.frames.length + " recorded frames.",
      "success",
    );
    fileInput.value = "";
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Unknown file or validation error.";
    setStatus(
      "Could not load " + file.name + ": " + message +
        " The previously loaded result, if any, remains displayed.",
      "error",
    );
    fileInput.value = "";
  } finally {
    fileInput.disabled = false;
  }
}

fileInput.addEventListener("change", () => { void loadSelectedFile(); });
vehicleSelect.addEventListener("change", () => {
  selectedVehicleId = vehicleSelect.value;
  renderScene();
});
sampleIndexInput.addEventListener("input", () => {
  selectedIndex = Number(sampleIndexInput.value);
  renderSelection();
});
window.addEventListener("resize", renderScene);

canvas.addEventListener("pointerdown", (event) => {
  dragging = true;
  lastPointer = { x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener("pointermove", (event) => {
  if (!dragging) return;
  const deltaX = event.clientX - lastPointer.x;
  const deltaY = event.clientY - lastPointer.y;
  lastPointer = { x: event.clientX, y: event.clientY };
  adjustCamera(deltaX * 0.008, deltaY * 0.008);
});
canvas.addEventListener("pointerup", () => { dragging = false; });
canvas.addEventListener("pointercancel", () => { dragging = false; });
canvas.addEventListener("wheel", (event) => {
  event.preventDefault();
  adjustCamera(0, 0, Math.exp(-event.deltaY * 0.001));
}, { passive: false });

document.getElementById("rotate-left").addEventListener("click", () => adjustCamera(-0.15, 0));
document.getElementById("rotate-right").addEventListener("click", () => adjustCamera(0.15, 0));
document.getElementById("rotate-up").addEventListener("click", () => adjustCamera(0, -0.12));
document.getElementById("rotate-down").addEventListener("click", () => adjustCamera(0, 0.12));
document.getElementById("zoom-out").addEventListener("click", () => adjustCamera(0, 0, 0.8));
document.getElementById("zoom-in").addEventListener("click", () => adjustCamera(0, 0, 1.25));

setCameraControlsEnabled(false);
setStatus("No result loaded. Open a saved mission-result JSON file to begin.");
