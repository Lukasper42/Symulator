/**
 * Nominal typing primitives used to keep incompatible scalar quantities apart
 * at compile time. Brands do not change the runtime representation.
 */
declare const typeBrand: unique symbol;

export type Branded<Value, Tag extends string> = Value & {
  readonly [typeBrand]: Tag;
};

export type NumericBrand<Tag extends string> = Branded<number, Tag>;
export type StringBrand<Tag extends string> = Branded<string, Tag>;
