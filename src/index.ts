/**
 * Public module namespaces. Consumers should depend on a module's public
 * barrel only, never an internal file, to preserve the intended boundaries.
 */
export * as application from "./application/index.js";
export * as atmosphericModels from "./atmospheric-models/index.js";
export * as configuration from "./configuration/index.js";
export * as coordinateSystems from "./coordinate-systems/index.js";
export * as foundation from "./foundation/index.js";
export * as guidanceControl from "./guidance-control/index.js";
export * as flightDynamics from "./flight-dynamics/index.js";
export * as mathematics from "./mathematics/index.js";
export * as numericalIntegration from "./numerical-integration/index.js";
export * as orbitalMechanics from "./orbital-mechanics/index.js";
export * as persistence from "./persistence/index.js";
export * as physicsModels from "./physics-models/index.js";
export * as simulationCore from "./simulation-core/index.js";
export * as telemetry from "./telemetry/index.js";
export * as testing from "./testing/index.js";
export * as vehicleModels from "./vehicle-models/index.js";
export * as visualization3d from "./visualization-3d/index.js";
export * as trajectoryAnalysis from "./trajectory-analysis/index.js";
export * as missionAnalysis from "./mission-analysis/index.js";
export * as missionDesign from "./mission-design/index.js";
