import assert from "node:assert/strict";
import test from "node:test";
import { si } from "../../dist/foundation/index.js";
import {
  computeAggregateMassProperties,
  computeCylindricalPropellantMassComponent,
} from "../../dist/vehicle-models/index.js";

function tank(overrides = {}) {
  return {
    propellantComponentId: "tank-1-propellant",
    bottomCenterBody: {
      x: si.meters(1),
      y: si.meters(-2),
      z: si.meters(10),
    },
    axisDirectionBody: {
      x: si.dimensionless(0),
      y: si.dimensionless(0),
      z: si.dimensionless(1),
    },
    internalRadius: si.meters(1),
    internalLength: si.meters(4),
    propellantDensity: si.kilogramsPerCubicMeter(1000),
    ...overrides,
  };
}

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function close(actual, expected, tolerance = 1e-12) {
  const allowed = tolerance * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= allowed,
    "Expected " + actual + " to be within " + allowed + " of " + expected);
}

test("computes mass, centre and principal moments for a half-filled axial cylinder", () => {
  const sample = value(computeCylindricalPropellantMassComponent(tank(), si.dimensionless(0.5)));
  const expectedMass = 2000 * Math.PI;
  const expectedTransverseInertia = expectedMass * 7 / 12;

  assert.equal(sample.modelVersion, "cylindrical-liquid-column-v1");
  close(sample.fillFraction, 0.5);
  close(sample.propellantMass, expectedMass);
  assert.ok(sample.component);
  close(sample.component.mass, expectedMass);
  close(sample.component.centerOfMassBody.x, 1);
  close(sample.component.centerOfMassBody.y, -2);
  close(sample.component.centerOfMassBody.z, 11);
  close(sample.component.inertiaTensorAboutCenterBody.m11, expectedTransverseInertia);
  close(sample.component.inertiaTensorAboutCenterBody.m22, expectedTransverseInertia);
  close(sample.component.inertiaTensorAboutCenterBody.m33, expectedMass / 2);
  close(sample.component.inertiaTensorAboutCenterBody.m12, 0);
  assert.equal(Object.isFrozen(sample), true);
  assert.equal(Object.isFrozen(sample.component), true);
  assert.equal(Object.isFrozen(sample.component.centerOfMassBody), true);
  assert.equal(Object.isFrozen(sample.component.inertiaTensorAboutCenterBody), true);
});

test("orients the liquid inertia tensor for an oblique body-frame tank axis", () => {
  const sample = value(computeCylindricalPropellantMassComponent(tank({
    bottomCenterBody: {
      x: si.meters(0), y: si.meters(0), z: si.meters(0),
    },
    axisDirectionBody: {
      x: si.dimensionless(10),
      y: si.dimensionless(10),
      z: si.dimensionless(0),
    },
    internalLength: si.meters(2),
    propellantDensity: si.kilogramsPerCubicMeter(1),
  }), si.dimensionless(1)));
  const component = sample.component;
  assert.ok(component);

  close(component.mass, 2 * Math.PI);
  close(component.centerOfMassBody.x, 1 / Math.sqrt(2));
  close(component.centerOfMassBody.y, 1 / Math.sqrt(2));
  close(component.centerOfMassBody.z, 0);
  close(component.inertiaTensorAboutCenterBody.m11, 13 * Math.PI / 12);
  close(component.inertiaTensorAboutCenterBody.m22, 13 * Math.PI / 12);
  close(component.inertiaTensorAboutCenterBody.m33, 7 * Math.PI / 6);
  close(component.inertiaTensorAboutCenterBody.m12, -Math.PI / 12);
  close(component.inertiaTensorAboutCenterBody.m21, -Math.PI / 12);
  close(component.inertiaTensorAboutCenterBody.m13, 0);
  close(component.inertiaTensorAboutCenterBody.m23, 0);
});

test("returns an explicit empty sample instead of a zero-mass rigid component", () => {
  const sample = value(computeCylindricalPropellantMassComponent(tank(), si.dimensionless(0)));
  close(sample.propellantMass, 0);
  assert.equal(sample.component, null);
});

test("mass scales with fill fraction and the column centre follows half the filled height", () => {
  const half = value(computeCylindricalPropellantMassComponent(tank(), si.dimensionless(0.5)));
  const full = value(computeCylindricalPropellantMassComponent(tank(), si.dimensionless(1)));
  close(half.propellantMass / full.propellantMass, 0.5);
  assert.ok(half.component && full.component);
  close(half.component.centerOfMassBody.z, 11);
  close(full.component.centerOfMassBody.z, 12);
});

test("produces a component accepted by the public aggregate mass-property API", () => {
  const sample = value(computeCylindricalPropellantMassComponent(tank(), si.dimensionless(0.5)));
  assert.ok(sample.component);
  const aggregate = value(computeAggregateMassProperties([sample.component]));
  close(aggregate.mass, sample.propellantMass);
  close(aggregate.centerOfMass.z, sample.component.centerOfMassBody.z);
  close(aggregate.inertiaTensor.m11, sample.component.inertiaTensorAboutCenterBody.m11);
  close(aggregate.inertiaTensor.m22, sample.component.inertiaTensorAboutCenterBody.m22);
  close(aggregate.inertiaTensor.m33, sample.component.inertiaTensorAboutCenterBody.m33);
});

test("rejects invalid geometry, fill state, density and axis values", () => {
  assert.equal(computeCylindricalPropellantMassComponent(tank({
    propellantComponentId: "  ",
  }), si.dimensionless(0.5)).ok, false);
  assert.equal(computeCylindricalPropellantMassComponent(tank({
    internalRadius: si.meters(0),
  }), si.dimensionless(0.5)).ok, false);
  assert.equal(computeCylindricalPropellantMassComponent(tank({
    internalLength: si.meters(-1),
  }), si.dimensionless(0.5)).ok, false);
  assert.equal(computeCylindricalPropellantMassComponent(tank({
    propellantDensity: si.kilogramsPerCubicMeter(0),
  }), si.dimensionless(0.5)).ok, false);
  assert.equal(computeCylindricalPropellantMassComponent(tank({
    axisDirectionBody: {
      x: si.dimensionless(0),
      y: si.dimensionless(0),
      z: si.dimensionless(0),
    },
  }), si.dimensionless(0.5)).ok, false);
  assert.equal(computeCylindricalPropellantMassComponent(tank(), si.dimensionless(-0.01)).ok, false);
  assert.equal(computeCylindricalPropellantMassComponent(tank(), si.dimensionless(1.01)).ok, false);
  assert.equal(computeCylindricalPropellantMassComponent(tank(), si.dimensionless(Number.NaN)).ok, false);
  assert.equal(computeCylindricalPropellantMassComponent(tank({
    bottomCenterBody: {
      x: si.meters(Number.POSITIVE_INFINITY),
      y: si.meters(0),
      z: si.meters(0),
    },
  }), si.dimensionless(0.5)).ok, false);
});

test("rejects overflow and underflow instead of returning partial mass properties", () => {
  assert.equal(computeCylindricalPropellantMassComponent(tank({
    internalRadius: si.meters(1e200),
  }), si.dimensionless(0.5)).ok, false);
  assert.equal(computeCylindricalPropellantMassComponent(tank({
    internalRadius: si.meters(1e-200),
  }), si.dimensionless(0.5)).ok, false);
  assert.equal(computeCylindricalPropellantMassComponent(tank({
    internalLength: si.meters(1e200),
  }), si.dimensionless(1)).ok, false);
});
