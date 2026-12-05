/** Canonical JSON serializer shared by durable persistence adapters. */
export function canonicalJson(value, ancestors = new Set()) {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Persisted JSON cannot contain non-finite numbers.");
    }
    return JSON.stringify(value);
  }
  if (typeof value !== "object") {
    throw new TypeError("Persisted data must contain only JSON values.");
  }
  if (ancestors.has(value)) {
    throw new TypeError("Persisted data must not contain cycles.");
  }
  ancestors.add(value);

  let output;
  if (Array.isArray(value)) {
    if (Object.getOwnPropertySymbols(value).length !== 0 ||
        Object.getOwnPropertyNames(value).length !== value.length + 1 ||
        Object.keys(value).length !== value.length) {
      throw new TypeError("Persisted arrays must be dense and have no extra properties.");
    }
    const items = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, index)) {
        throw new TypeError("Persisted arrays must not contain sparse entries.");
      }
      items.push(canonicalJson(value[index], ancestors));
    }
    output = "[" + items.join(",") + "]";
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Persisted objects must use plain object prototypes.");
    }
    if (Object.getOwnPropertySymbols(value).length !== 0) {
      throw new TypeError("Persisted objects must not contain symbol properties.");
    }
    const keys = Object.keys(value).sort();
    if (Object.getOwnPropertyNames(value).length !== keys.length) {
      throw new TypeError("Persisted objects must not contain non-enumerable properties.");
    }
    const entries = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !descriptor.enumerable || !("value" in descriptor)) {
        throw new TypeError("Persisted objects must not contain getters or setters.");
      }
      entries.push(JSON.stringify(key) + ":" + canonicalJson(descriptor.value, ancestors));
    }
    output = "{" + entries.join(",") + "}";
  }

  ancestors.delete(value);
  return output;
}
