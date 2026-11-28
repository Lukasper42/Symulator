import type { ConfigurationDocument } from "../configuration/index.js";
import type { ConfigurationId, DocumentId, DomainError, Result } from "../foundation/index.js";

/** Immutable envelope around a versioned document held by a persistence adapter. */
export interface StoredDocument<Document, Id extends string = DocumentId> {
  readonly id: Id;
  /** Opaque compare-and-swap token. A successful replacement must issue a new token. */
  readonly revision: string;
  /** UTC wall-clock audit metadata; this is not simulation time. */
  readonly savedAtIso8601: string;
  readonly document: Document;
}

/**
 * Persistence port with explicit create-only and compare-and-swap semantics.
 *
 * create must fail when the ID already exists. replace must not upsert and may
 * publish only when the stored revision exactly equals expectedRevision.
 * Implementations must make each successful create/replace all-or-nothing.
 * A missing document is distinct from a corrupt or unreadable document.
 */
export interface DocumentRepository<
  Document extends { readonly id: Id },
  Id extends string = DocumentId,
> {
  find(id: Id): Promise<Result<StoredDocument<Document, Id> | undefined, DomainError>>;
  create(document: Document): Promise<Result<StoredDocument<Document, Id>, DomainError>>;
  replace(
    id: Id,
    expectedRevision: string,
    document: Document,
  ): Promise<Result<StoredDocument<Document, Id>, DomainError>>;
}

export type ConfigurationRepository =
  DocumentRepository<ConfigurationDocument, ConfigurationId>;
