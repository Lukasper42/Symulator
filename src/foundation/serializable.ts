/** JSON-compatible data exchanged by configuration and persistence adapters. */
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | readonly JsonValue[];

export interface JsonObject {
  readonly [property: string]: JsonValue;
}

export interface VersionedDocument<Body extends JsonObject = JsonObject> {
  readonly schemaVersion: string;
  readonly body: Body;
}
