# Application, 3D and quality progress

## 2026-11-22 — Host-independent application composition

### Implemented

- Added `createSimulationApplication` as the first executable Phase 6 composition root.
- Added a headless runtime path and optional telemetry/visualization output ports.
- Added explicit host projection functions from committed simulation runs to telemetry and renderer-neutral visualization frames.
- Added independent delivery statuses so output failures cannot be mistaken for rollback of already-committed simulation state.
- Validated adapter contracts, captured selected methods at construction time, and contained unexpected runtime/projection/publisher exceptions at the application boundary.
- Added tests for headless operation, ordered delivery, independent output failure, invalid adapter configuration, runtime failure isolation, thrown exceptions and dependency-object mutation.
- Updated ROADMAP.md, ARCHITECTURE.md, README.md and DEVELOPMENT.md.

### Scope and limitations

- No browser/desktop UI, concrete 3D engine, durable persistence adapter, configuration editor, or end-to-end user workflow was implemented.
- Projection functions are supplied by the host. The application layer does not invent vehicle attitude, physical telemetry, reference frames or scene geometry.
- Output delivery is post-commit and is not transactional across independent adapters. A failed output must be retried/reconciled against the same committed run; the simulation must not be advanced again merely to retry rendering or telemetry.
- The existing simulation runtime remains in-memory. This change does not add crash recovery or durable outbox semantics.

### Verification

- Source and test changes were committed on the existing development branch.
- CI verification is required for the final commit; results must be read from the corresponding GitHub Actions run before this entry is considered verified.
