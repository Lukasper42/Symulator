import type { NumericBrand } from "./brands.js";

/**
 * Every dimensional value in the simulation kernel is represented internally
 * in an SI base or derived unit. These nominal types prevent accidental unit
 * mixing at compile time; boundary adapters own conversion from user units.
 */
export type Seconds = NumericBrand<"seconds">;
export type Meters = NumericBrand<"meters">;
export type SquareMeters = NumericBrand<"square-meters">;
export type CubicMeters = NumericBrand<"cubic-meters">;
export type Kilograms = NumericBrand<"kilograms">;
export type KilogramsPerSecond = NumericBrand<"kilograms-per-second">;
export type KilogramSquareMeters = NumericBrand<"kilogram-square-meters">;
export type KilogramSquareMetersPerSecond = NumericBrand<"kilogram-square-meters-per-second">;
export type MetersPerSecond = NumericBrand<"meters-per-second">;
export type MetersPerSecondSquared = NumericBrand<"meters-per-second-squared">;
export type CubicMetersPerSecondSquared = NumericBrand<"cubic-meters-per-second-squared">;
export type CubicMetersPerKilogramSecondSquared = NumericBrand<"cubic-meters-per-kilogram-second-squared">;
export type Newtons = NumericBrand<"newtons">;
export type NewtonMeters = NumericBrand<"newton-meters">;
export type Pascals = NumericBrand<"pascals">;
export type Kelvin = NumericBrand<"kelvin">;
export type KilogramsPerCubicMeter = NumericBrand<"kilograms-per-cubic-meter">;
export type Radians = NumericBrand<"radians">;
export type RadiansPerSecond = NumericBrand<"radians-per-second">;
export type RadiansPerSecondSquared = NumericBrand<"radians-per-second-squared">;
export type Dimensionless = NumericBrand<"dimensionless">;

function finite(value: number, unit: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError("Expected a finite SI value in " + unit + ".");
  }

  return value;
}

/**
 * Constructors for already-SI values. They deliberately do not convert units;
 * parsing, conversion, and domain-range validation belong at an adapter edge.
 */
export const si = {
  seconds: (value: number): Seconds => finite(value, "s") as Seconds,
  meters: (value: number): Meters => finite(value, "m") as Meters,
  squareMeters: (value: number): SquareMeters => finite(value, "m²") as SquareMeters,
  cubicMeters: (value: number): CubicMeters => finite(value, "m³") as CubicMeters,
  kilograms: (value: number): Kilograms => finite(value, "kg") as Kilograms,
  kilogramsPerSecond: (value: number): KilogramsPerSecond =>
    finite(value, "kg/s") as KilogramsPerSecond,
  kilogramSquareMeters: (value: number): KilogramSquareMeters =>
    finite(value, "kg·m²") as KilogramSquareMeters,
  kilogramSquareMetersPerSecond: (value: number): KilogramSquareMetersPerSecond =>
    finite(value, "kg·m²/s") as KilogramSquareMetersPerSecond,
  metersPerSecond: (value: number): MetersPerSecond =>
    finite(value, "m/s") as MetersPerSecond,
  metersPerSecondSquared: (value: number): MetersPerSecondSquared =>
    finite(value, "m/s²") as MetersPerSecondSquared,
  cubicMetersPerSecondSquared: (value: number): CubicMetersPerSecondSquared =>
    finite(value, "m³/s²") as CubicMetersPerSecondSquared,
  cubicMetersPerKilogramSecondSquared: (value: number): CubicMetersPerKilogramSecondSquared =>
    finite(value, "m³/(kg·s²)") as CubicMetersPerKilogramSecondSquared,
  newtons: (value: number): Newtons => finite(value, "N") as Newtons,
  newtonMeters: (value: number): NewtonMeters => finite(value, "N·m") as NewtonMeters,
  pascals: (value: number): Pascals => finite(value, "Pa") as Pascals,
  kelvin: (value: number): Kelvin => finite(value, "K") as Kelvin,
  kilogramsPerCubicMeter: (value: number): KilogramsPerCubicMeter =>
    finite(value, "kg/m³") as KilogramsPerCubicMeter,
  radians: (value: number): Radians => finite(value, "rad") as Radians,
  radiansPerSecond: (value: number): RadiansPerSecond =>
    finite(value, "rad/s") as RadiansPerSecond,
  radiansPerSecondSquared: (value: number): RadiansPerSecondSquared =>
    finite(value, "rad/s²") as RadiansPerSecondSquared,
  dimensionless: (value: number): Dimensionless =>
    finite(value, "1") as Dimensionless,
} as const;
