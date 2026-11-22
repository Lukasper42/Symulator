import type { DomainError } from "./errors.js";

/** Explicit, serializable-friendly success/failure boundary for expected errors. */
export type Result<Value, Failure extends DomainError = DomainError> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly error: Failure };

export const ok = <Value>(value: Value): Result<Value, never> => ({ ok: true, value });

export const err = <Failure extends DomainError>(error: Failure): Result<never, Failure> => ({
  ok: false,
  error,
});
