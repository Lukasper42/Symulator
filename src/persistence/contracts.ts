import type { ConfigurationDocument } from "../configuration/index.js";
import type { DomainError } from "../foundation/index.js";
import type { DocumentId } from "../foundation/index.js";
import type { Result } from "../foundation/index.js";

/** Immutable envelope around a versioned document held by a persistence adapter. */
export interface StoredDocument<Document> {
  readonly id: DocumentId;
  readonly revision: string;
  readonly savedAtIso8601: string;
  readonly document: Document;
}

/** Persistence port with optimistic-concurrency information but no storage choice. */
export interface DocumentRepository<Document> {
  find(id: DocumentId): Promise<Result<StoredDocument<Document> | undefined, DomainError>>;
  save(document: StoredDocument<Document>): Promise<Result<StoredDocument<Document>, DomainError>>;
}

export type ConfigurationRepository = DocumentRepository<ConfigurationDocument>;
