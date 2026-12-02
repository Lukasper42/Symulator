import assert from "node:assert/strict";
import test from "node:test";
import {
  createEpoch,
  createTimeInstant,
  identifier,
  si,
} from "../../dist/foundation/index.js";
import {
  AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION,
  advanceCylindricalPropellantTankState,
  computeAggregateMassProperties,
  computeCylindricalPropellantMassComponent,
  createCylindricalPropellantTankState,
  evaluateAggregateMassPropertyRates,
  evaluateCylindricalPropellantMassPropertyRates,
  evaluateRocketOpenSystemAngularMomentumBalance,
} from "../../dist/vehicle-models/index.js";

const epoch = createEpoch("2026-01-01T00:00:00Z", "UTC");
assert.equal(epoch.ok, true);
const instant = createTimeInstant(epoch.value, 10);
assert.equal(instant.ok, true);
const at = instant.value;

const frameA = identifier("rocket-balance-vv-reference");
const frameB = identifier("rocket-balance-vv-rotated");

function vector(values, unit) {
  return Object.freeze({
    x: unit(values[0]),
    y: unit(values[1]),
    z: unit(values[2]),
  });
}

function inertia(values) {
  return Object.freeze({
    m11: si.kilogramSquareMeters(values[0]),
    m12: si.kilogramSquareMeters(values[1]),
    m13: si.kilogramSquareMeters(values[2]),
    m21: si.kilogramSquareMeters(values[3]),
    m22: si.kilogramSquareMeters(values[4]),
    m23: si.kilogramSquareMeters(values[5]),
    m31: si.kilogramSquareMeters(values[6]),
    m32: si.kilogramSquareMeters(values[7]),
    m33: si.kilogramSquareMeters(values[8]),
  });
}

function inertiaRate(values) {
  return Object.freeze({
    m11: values[0],
    m12: values[1],
    m13: values[2],
    m21: values[3],
    m22: values[4],
    m23: values[5],
    m31: values[6],
    m32: values[7],
    m33: values[8],
  });
}

function rotateZ90([x, y, z]) {
  return [-y, x, z];
}

function rotateTensorZ90(values) {
  const [a, b, c, d, e, f, g, h, i] = values;
  return [e, -d, -f, -b, a, c, -h, g, i];
}

function makeRequest(bodyFrame, rotated = false) {
  const transformVector = rotated ? rotateZ90 : (values) => values;
  const transformTensor = rotated ? rotateTensorZ90 : (values) => values;
  const aggregate = Object.freeze({
    modelVersion: AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION,
    bodyFrame,
    at,
    mass: si.kilograms(12),
    massRate: si.kilogramsPerSecond(-0.4),
    centerOfMass: vector(
      transformVector([0.5, -0.25, 0.75]),
      si.meters,
    ),
    inertiaTensor: inertia(transformTensor([
      4, 1, 0,
      1, 3, 0,
      0, 0, 2,
    ])),
    centerOfMassRateBody: vector(
      transformVector([0.1, 0.2, -0.1]),
      si.metersPerSecond,
    ),
    inertiaTensorRateBody: inertiaRate(transformTensor([
      0.5, 0.25, 0,
      0.25, -0.5, 0,
      0, 0, 0.2,
    ])),
  });

  return Object.freeze({
    exhaust: Object.freeze({
      aggregateMassPropertyRates: aggregate,
      bodyFrame,
      at,
      bodyAngularVelocityBody: vector(
        transformVector([1, -2, 0.5]),
        si.radiansPerSecond,
      ),
      nozzleExitPositionBodyReference: vector(
        transformVector([2, -1, 1.75]),
        si.meters,
      ),
      nozzleExitPositionRateBodyReference: vector(
        transformVector([0.3, 0.1, 0.2]),
        si.metersPerSecond,
      ),
      exhaustVelocityRelativeToNozzleBody: vector(
        transformVector([3, 1, -2]),
        si.metersPerSecond,
      ),
      outgoingMassFlowRate: si.kilogramsPerSecond(0.4),
    }),
    internalAngularMomentum: Object.freeze({
      modelId: identifier("synthetic-internal-angular-momentum"),
      modelVersion: "synthetic-fixed-reference-v1",
      bodyFrame,
      at,
      angularMomentumBody: vector(
        transformVector([0.5, -1, 2]),
        si.kilogramSquareMetersPerSecond,
      ),
      angularMomentumRateBody: vector(
        transformVector([0.1, -0.2, 0.3]),
        si.newtonMeters,
      ),
    }),
    externalMoment: Object.freeze({
      modelId: identifier("synthetic-non-flux-external-moment"),
      modelVersion: "synthetic-non-flux-moment-v1",
      bodyFrame,
      at,
      momentExcludingExhaustFluxBody: vector(
        transformVector([2, -1, 3]),
        si.newtonMeters,
      ),
    }),
    relativeDeterminantTolerance: 1e-12,
  });
}

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function close(actual, expected, tolerance = 3e-12) {
  const allowed = tolerance * Math.max(1, Math.abs(expected));
  assert.ok(
    Math.abs(actual - expected) <= allowed,
    "Expected " + actual + " to be within " + allowed + " of " + expected,
  );
}

function assertVector(actual, expected) {
  close(actual.x, expected[0]);
  close(actual.y, expected[1]);
  close(actual.z, expected[2]);
}

function components(value) {
  return [value.x, value.y, value.z];
}

test("single-outlet open-system balance matches an independent non-diagonal scalar oracle", () => {
  const result = value(
    evaluateRocketOpenSystemAngularMomentumBalance(makeRequest(frameA)),
  );

  // I*omega = (2, -5, 1); H = I*omega + H_internal = (2.5, -6, 3).
  // omega x H = (-3, -1.75, -1); dot(I)*omega = (0, 1.25, 0.1).
  // r = p_exit - R = (1.5, -0.75, 1) m.
  // rDot = pDot_exit - RDot = (0.2, -0.1, 0.3) m/s.
  // omega x r = (-1.625, -0.25, 2.25) m/s.
  // v = omega x r + rDot + u = (1.575, 0.65, 0.55) m/s.
  // r x v = (-1.0625, 0.75, 2.15625) m^2/s.
  // mdot*(r x v) = (-0.425, 0.3, 0.8625) N m.
  // M_nonflux - dot(I)*omega - dot(H_internal) - omega x H - Phi_out
  //   = (5.325, -0.6, 2.7375) N m.
  // Solving [[4,1],[1,3]]*[alpha_x,alpha_y]=(5.325,-0.6), det=11;
  // alpha_z = 2.7375/2.
  assertVector(result.angularMomentumBody, [2.5, -6, 3]);
  assertVector(result.gyroscopicMomentBody, [-3, -1.75, -1]);
  assertVector(result.inertiaRateMomentBody, [0, 1.25, 0.1]);
  assertVector(result.internalAngularMomentumRateBody, [0.1, -0.2, 0.3]);
  assertVector(result.outgoingAngularMomentumFluxBody, [-0.425, 0.3, 0.8625]);
  assertVector(result.effectiveMomentBody, [5.325, -0.6, 2.7375]);
  assertVector(result.angularAccelerationBody, [
    16.575 / 11,
    -7.725 / 11,
    1.36875,
  ]);
  assert.equal(result.bodyFrame, frameA);
  assert.deepEqual(result.at, at);
});

test("single-outlet balance is covariant under a proper body-axis rotation", () => {
  const original = value(
    evaluateRocketOpenSystemAngularMomentumBalance(makeRequest(frameA)),
  );
  const rotated = value(
    evaluateRocketOpenSystemAngularMomentumBalance(makeRequest(frameB, true)),
  );

  const vectorFields = [
    "angularMomentumBody",
    "gyroscopicMomentBody",
    "inertiaRateMomentBody",
    "internalAngularMomentumRateBody",
    "outgoingAngularMomentumFluxBody",
    "effectiveMomentBody",
    "angularAccelerationBody",
  ];
  for (const field of vectorFields) {
    assertVector(rotated[field], rotateZ90(components(original[field])));
  }
  assert.equal(rotated.bodyFrame, frameB);
  assert.deepEqual(rotated.at, at);
});


test("axisymmetric tank and axial point outlet match an independent jet-damping and inertia-rate reference", () => {
  const radius = 0.4;
  const length = 4;
  const fillFraction = 0.5;
  const height = length * fillFraction;
  const density = 1000;
  const dryMass = 5000;
  const dryIntrinsicInertia = 1000;
  const massFlowRate = 20;
  const omega = 0.7;
  const area = Math.PI * radius * radius;
  const fill = si.dimensionless(fillFraction);
  const flow = si.kilogramsPerSecond(massFlowRate);

  const tankDefinition = Object.freeze({
    propellantComponentId: "axisymmetric-reference-propellant",
    bottomCenterBody: vector([0, 0, -height], si.meters),
    axisDirectionBody: vector([0, 0, 1], si.dimensionless),
    internalRadius: si.meters(radius),
    internalLength: si.meters(length),
    propellantDensity: si.kilogramsPerCubicMeter(density),
  });
  const tankState = value(createCylindricalPropellantTankState(
    tankDefinition,
    at,
    fill,
  ));
  const propellantSample = value(computeCylindricalPropellantMassComponent(
    tankDefinition,
    fill,
  ));
  assert.ok(propellantSample.component);
  const propellantRates = value(evaluateCylindricalPropellantMassPropertyRates(
    tankState,
    flow,
  ));

  // Place the dry structure on the tank axis so the aggregate centre is at
  // the outlet axis at this instant. Its position is fixed in body axes.
  const propellantMass = Number(propellantSample.propellantMass);
  const dryCenterZ = propellantMass * height / (2 * dryMass);
  const dryComponent = Object.freeze({
    id: "dry-structure",
    mass: si.kilograms(dryMass),
    centerOfMassBody: vector([0, 0, dryCenterZ], si.meters),
    inertiaTensorAboutCenterBody: inertia([
      dryIntrinsicInertia, 0, 0,
      0, dryIntrinsicInertia, 0,
      0, 0, dryIntrinsicInertia,
    ]),
    massRate: si.kilogramsPerSecond(0),
    centerOfMassRateBody: vector([0, 0, 0], si.metersPerSecond),
    inertiaTensorRateAboutCenterBody: inertiaRate([
      0, 0, 0,
      0, 0, 0,
      0, 0, 0,
    ]),
  });
  const propellantRateComponent = Object.freeze({
    ...propellantSample.component,
    massRate: propellantRates.massRate,
    centerOfMassRateBody: propellantRates.centerOfMassRateBody,
    inertiaTensorRateAboutCenterBody: propellantRates.inertiaTensorRateBody,
  });
  const aggregate = value(evaluateAggregateMassPropertyRates(
    [dryComponent, propellantRateComponent],
    frameA,
    at,
  ));

  // Independent scalar parallel-axis oracle for Ixx about the instantaneous
  // aggregate centre. The dry component is spherical and remains fixed.
  const expectedInertia =
    dryIntrinsicInertia +
    propellantMass * (3 * radius * radius + height * height) / 12 +
    propellantMass * (height * height / 4) +
    dryMass * dryCenterZ * dryCenterZ;

  // Differentiate the liquid's centroidal inertia and its parallel-axis
  // contribution separately. The aggregate centre rate is zero by construction.
  const liquidCenterRateZ = -massFlowRate / (2 * density * area);
  const intrinsicInertiaRate =
    -massFlowRate * (radius * radius + height * height) / 4;
  const changingMassOffsetRate = -massFlowRate * (height * height / 4);
  const movingOffsetRate =
    2 * propellantMass * (-height / 2) * liquidCenterRateZ;
  const expectedInertiaRate =
    intrinsicInertiaRate + changingMassOffsetRate + movingOffsetRate;

  close(aggregate.mass, dryMass + propellantMass);
  close(aggregate.centerOfMass.x, 0);
  close(aggregate.centerOfMass.y, 0);
  close(aggregate.centerOfMass.z, 0);
  close(aggregate.centerOfMassRateBody.x, 0);
  close(aggregate.centerOfMassRateBody.y, 0);
  close(aggregate.centerOfMassRateBody.z, 0);
  close(aggregate.inertiaTensor.m11, expectedInertia);
  close(aggregate.inertiaTensorRateBody.m11, expectedInertiaRate);
  close(expectedInertiaRate, -massFlowRate * radius * radius / 4);

  // Independent finite-difference recomputation of the aggregate inertia.
  // This includes the centre-of-mass shift after the reference instant.
  const step = 1e-4;
  const nextAt = value(createTimeInstant(epoch.value, Number(at.elapsed) + step));
  const advancedTank = value(advanceCylindricalPropellantTankState(
    tankState,
    nextAt,
    flow,
  ));
  const nextPropellant = value(computeCylindricalPropellantMassComponent(
    tankDefinition,
    advancedTank.state.fillFraction,
  ));
  assert.ok(nextPropellant.component);
  const nextAggregate = value(computeAggregateMassProperties([
    dryComponent,
    nextPropellant.component,
  ]));
  close(
    (nextAggregate.inertiaTensor.m11 - aggregate.inertiaTensor.m11) / step,
    aggregate.inertiaTensorRateBody.m11,
    2e-6,
  );

  /*
   * Reference-only flow limit: the tank/structure are axisymmetric and the
   * internal flow is axisymmetric with no swirl. In this limit the relative-
   * flow angular-momentum integral is zero. This explicit test source is not
   * a production flow provider and must not be generalized to slosh, swirl,
   * off-axis tanks or feed/chamber/nozzle inventory.
   */
  const internalAngularMomentum = Object.freeze({
    modelId: identifier("axisymmetric-no-swirl-internal-reference"),
    modelVersion: "axisymmetric-no-relative-flow-reference-v1",
    bodyFrame: frameA,
    at,
    angularMomentumBody: vector([0, 0, 0], si.kilogramSquareMetersPerSecond),
    angularMomentumRateBody: vector([0, 0, 0], si.newtonMeters),
  });
  const externalMoment = Object.freeze({
    modelId: identifier("zero-external-moment-reference"),
    modelVersion: "zero-external-moment-reference-v1",
    bodyFrame: frameA,
    at,
    momentExcludingExhaustFluxBody: vector([0, 0, 0], si.newtonMeters),
  });

  // The ideal point outlet is on the tank axis at its bottom face. Its axial
  // velocity has no direct r x u contribution; body rotation supplies the
  // analytic jet-damping flux mdot * height^2 * omega about x.
  const exhaust = Object.freeze({
    aggregateMassPropertyRates: aggregate,
    bodyFrame: frameA,
    at,
    bodyAngularVelocityBody: vector([omega, 0, 0], si.radiansPerSecond),
    nozzleExitPositionBodyReference: tankDefinition.bottomCenterBody,
    nozzleExitPositionRateBodyReference: vector([0, 0, 0], si.metersPerSecond),
    exhaustVelocityRelativeToNozzleBody: vector([0, 0, -100], si.metersPerSecond),
    outgoingMassFlowRate: flow,
  });
  const result = value(evaluateRocketOpenSystemAngularMomentumBalance({
    exhaust,
    internalAngularMomentum,
    externalMoment,
    relativeDeterminantTolerance: 1e-12,
  }));

  const expectedFlux = massFlowRate * height * height * omega;
  const expectedEffectiveMoment = -expectedInertiaRate * omega - expectedFlux;
  const expectedAngularAcceleration = expectedEffectiveMoment / expectedInertia;

  close(result.angularMomentumBody.x, expectedInertia * omega);
  assertVector(result.gyroscopicMomentBody, [0, 0, 0]);
  assertVector(result.inertiaRateMomentBody, [expectedInertiaRate * omega, 0, 0]);
  assertVector(result.internalAngularMomentumRateBody, [0, 0, 0]);
  assertVector(result.outgoingAngularMomentumFluxBody, [expectedFlux, 0, 0]);
  assertVector(result.effectiveMomentBody, [expectedEffectiveMoment, 0, 0]);
  assertVector(result.angularAccelerationBody, [expectedAngularAcceleration, 0, 0]);
  assert.equal(result.bodyFrame, frameA);
  assert.deepEqual(result.at, at);
});
