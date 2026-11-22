import type { DomainError } from "../foundation/index.js";
import type { ConfigurationId } from "../foundation/index.js";
import type { Result } from "../foundation/index.js";
import type { JsonObject, VersionedDocument } from "../foundation/index.js";

/**
 * Versioned external configuration before it is mapped into a typed core
 * scenario. Parsing and migration remain adapters, not simulation concerns.
 */
export interface ConfigurationDocument<Body extends JsonObject = JsonObject>
  extends VersionedDocument<Body> {
  readonly id: ConfigurationId;
  readonly kind: string;
}

export interface ConfigurationValidation<Configuration> {
  readonly configuration: Configuration;
  readonly warnings: readonly string[];
}

export interface ConfigurationValidator<Raw, Configuration> {
  validate(raw: Raw): Result<ConfigurationValidation<Configuration>, DomainError>;
}

/** Source port for configuration supplied by files, APIs, or authoring tools. */
export interface ConfigurationSource {
  load(id: ConfigurationId): Promise<Result<ConfigurationDocument, DomainError>>;
}
