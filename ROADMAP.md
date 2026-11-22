# Roadmap

This roadmap is a sequencing guide, not a claim that every listed capability already exists. Phases 1–3 are implemented for their documented supported scopes; Phase 4 has an initial, independently tested physical-model slice and remains in progress.

## Phase 0 — Foundation (complete)

- strict TypeScript configuration and package scripts;
- module boundaries and public contract structure;
- SI units, mathematical type definitions, constants, identifiers, and error vocabulary;
- extension-point interfaces and project documentation.

Exit condition: the scaffold type-checks and provides clear ownership for future work. No simulation behavior is required or implied.

## Phase 1 — Deterministic simulation kernel (implemented; CI verified)

Implemented in the current development branch:

- deterministic run creation with caller-supplied simulation/run identifiers and explicit scenario epoch/end time;
- immutable scenario inputs, state snapshots, and monotonically increasing snapshot sequence;
- model registration with stable IDs/versions, dependency validation, deterministic topological ordering, and lexical tie-breaking;
- synchronous model advancement with Result-based errors and transactional publication (failed advances do not replace the last committed snapshot);
- event registration, validation, deterministic ordering, exact-time interval segmentation, and dependency-ordered event dispatch;
- run lookup/cancellation and deterministic run metadata (kernel version, end instant, model order/versions, advance count, and event IDs);
- built-in Node test coverage and a GitHub Actions typecheck/build/test gate.

Explicitly not included: physical models, persistence, content hashing, or proof that independently supplied model functions obey the deterministic/purity contract.

Exit condition: satisfied for the current implementation by the successful GitHub Actions run (strict typecheck, production build, and 7 passing kernel tests). The runtime remains an in-memory, single-process kernel and does not claim crash recovery or scientific model correctness.
## Phase 2 — Mathematics, time, and coordinate foundations (complete; supported scope CI verified)

Implemented on the current development branch:

- immutable Float64 vector operations and immutable row-major 3×3 matrix operations, including checked arithmetic, stable norms, determinant, and scaled inversion with a caller-supplied threshold;
- scalar-last Hamilton unit quaternions with fixed active/right-handed composition convention, axis-angle, Z-Y-X Euler construction, vector rotation, and matrix conversion;
- elapsed SI-second time instants with precision-preserving split-day arithmetic;
- versioned UTC/TAI/TT conversion using the historical IERS leap-second table, including positive leap-second labels and exact TT−TAI = 32.184 s, with strict rejection outside the published table coverage;
- an explicitly bounded geocentric TDB approximation (1980–2100, declared 50 μs model uncertainty); high-precision TDB remains a separately injected SOFA/ERFA/ephemeris capability;
- WGS 84 geodetic ↔ ECEF conversion and local ENU displacement rotations with explicit radians/metres and documented ensemble/realization limits;
- an IERS EOP C04 20u24 dX/dY parser for official fixed-width ASCII and whitespace exports, versioned dataset metadata, validity checks, uncertainty retention, and interpolation;
- CIRS → ITRS orientation matrix using the CIO-based IERS chain (Earth Rotation Angle, polar motion, and TIO locator);
- complete coordinate-velocity conversion for the supported rigid-transform contract, including source-origin linear velocity and angular transport ω × r; unknown rates are rejected rather than silently treated as zero;
- reference tests for time/leap-second boundaries, geodesy/ENU, IERS parsing/interpolation, Earth Rotation Angle, kinematic transforms, and the original math/kernel contracts.

### Supported frame and data scope

Phase 2 closes the shared mathematical/time/frame foundation for the selected implemented paths: WGS 84 geodetic/ECEF/ENU and CIRS/ITRS. The IERS C04 dataset is supplied as a versioned input; a changing operational EOP file is deliberately not bundled as immutable source code. Each loaded dataset retains its source URL, series, data version, publication date, record quality, uncertainties, and validity interval.

The CIRS → ITRS matrix does not include the GCRS → CIRS celestial precession-nutation matrix Q. It must not be described as a complete GCRS → ITRS transformation. A future GCRS provider must add and independently verify the selected IAU 2006/2000A or explicitly chosen lower-accuracy model. WGS 84 ensemble coordinates likewise do not silently become a specific time-dependent ITRF realization or include plate-motion propagation.

### Verification and exit condition

Phase 2 exit conditions are met for the documented supported scope when the current branch passes strict TypeScript checking, production compilation, and all Phase 2 plus Phase 1 Node tests. The implementation records its time/EOP model versions, source references, validity and approximation uncertainty; unsupported coverage, incompatible frames/epochs, invalid rates and degenerate numerical inputs fail explicitly.

This completion does not establish geodetic survey certification, flight-dynamics accuracy, ephemeris accuracy, physical-model validity, or operational safety. Those require their own reference datasets and acceptance criteria in later domain phases.

## Phase 3 — Numerical integration and events (complete; supported scope CI verified)

Implemented on the current development branch:

- a deterministic adaptive Dormand–Prince 5(4) explicit Runge–Kutta solver for finite Float64 state vectors, using the embedded fifth/fourth-order pair and fifth-order propagated state;
- component-wise absolute tolerances and scalar relative tolerance combined as a weighted RMS error norm, with bounded safety-factor step control, initial/minimum/maximum step sizes, and accepted/rejected work limits;
- deterministic retry of rejected steps, finite-value validation, SI-second step timing against an explicit TimeInstant, and FSAL reuse of the accepted endpoint derivative;
- continuous scalar event functions with positive, negative, or either-direction sign-crossing filters; earliest-root selection with deterministic ID tie-breaking; bisection root location by re-integrating the shortened interval; and root substep tolerance verification;
- explicit event-stop results and immutable checkpoints. The caller decides how to process a terminal event or apply a nonterminal state reset and then resume;
- versioned restart checkpoints carrying method version, equation-system ID/version, settings fingerprint, epoch/time, state, next proposed step, and deterministic work counters;
- deterministic full-run replay, checkpoint serialization/resume, changed-equation rejection, event direction/ordering, state-reset restart, analytic reference and convergence tests.

### Numerical contract

The concrete API is exported from the numerical-integration module:

- integrateDormandPrince54(problem, settings) creates a checkpoint from the supplied initial state/time and integrates toward the explicit end instant.
- resumeDormandPrince54({ checkpoint, endAt, system, events }, settings) continues from a compatible checkpoint.
- createDormandPrince54Checkpoint(input, settings) creates an explicit restart point, including after a caller-applied state reset.
- Float64DerivativeSystem provides a stable caller-owned ID and version, plus a pure derivative evaluator. Change the version whenever its equation, constants, data or parameters change.

The state is a finite numeric vector. Each state component receives its own positive absolute tolerance in that component's units; the relative tolerance is dimensionless. The derivative returns component-units per SI second. Inputs, stage outputs, derivatives and error estimates must remain finite.

The solver is the explicit, non-stiff Dormand–Prince 5(4) method. Its accepted solution uses the fifth-order formula; the embedded fourth-order formula estimates local error. The step controller uses the fifth-root exponent appropriate to the embedded error estimate and reuses the endpoint derivative on the following accepted step (FSAL). A restart intentionally recomputes that derivative; no hidden cache is required in the checkpoint.

### Event and restart semantics

Event functions are expected to be continuous and deterministic. Detection is based on endpoint sign changes; direction +1 means negative-to-positive, -1 positive-to-negative, and 0 either. Tangential roots without a sign change are not detected. The caller must choose maximumStep small enough that relevant event crossings are not skipped between endpoints.

When an event is found, the integrator returns at the earliest located root and stops regardless of the event's terminal flag. The flag is returned for the caller's domain policy; the solver does not silently execute a physical state reset. A caller can resume the event checkpoint unchanged or create a new checkpoint with a reset state and the same equation identity/version. Resuming with a different equation ID/version, method version, state dimension, or settings fingerprint is rejected.

Event root location uses repeated Dormand–Prince substeps from the accepted step's start state and bisection of the event function. It does not use an unverified straight-line state interpolation. Event root substeps must satisfy the configured local error tolerance; otherwise the operation fails rather than publishing an under-tolerance event state.

### Scope limits

This baseline is designed for smooth, non-stiff initial-value problems. It does not include stiffness detection, implicit or symplectic methods, high-order dense output, automatic event handlers, sensitivity equations, or parameter estimation. Sign-change event detection cannot guarantee detection of multiple crossings inside a step; set maximumStep and event functions for the physical timescales being modeled. The generic solver is not a rocket model, flight-dynamics model, or safety-certified propagation engine.

### Verification and exit condition

Phase 3 is complete for this documented solver scope when the current branch passes strict TypeScript checking, production compilation and the full Phase 1–3 Node suite. The tests include exponential analytic growth, harmonic-oscillator convergence, forced step rejection, event root/direction/ordering, compatible and incompatible checkpoint continuation, and explicit state-reset restart. The current CI evidence is recorded in the active pull request.

## Phase 4 — Vehicle and environment domain models (in progress; first component slice implemented)

Implemented on the current development branch and covered by the Node test suite:

- COESA U.S. Standard Atmosphere 1976 seven-layer dry/static reference atmosphere from sea level to 84.852 km geopotential altitude (approximately 86 km geometric), with explicit out-of-range rejection and zero-wind assumption;
- Newtonian point-mass gravity `a = -μ r / |r|³` for one configured primary body, explicit reference-frame propagation, model version, and caller-selected minimum-radius guard;
- ideal fixed-nozzle rocket engine thrust `F = ṁ Ve + Ae(Pe − Pa)`, including ambient-pressure correction, throttle-scaled propellant flow, and invalid negative-thrust operating-point rejection;
- quadratic aerodynamic drag `D = ½ ρ V² Cd A`, opposite explicitly supplied relative airflow, with dynamic pressure and optional Mach number;
- immutable versioned serial-stage mass state, active-stage-only propellant accounting, dry-mass jettison, and explicit spent-stage separation;
- an initial one-dimensional radial ascent model in a separate `flight-dynamics` composition module, coupling COESA atmosphere, point-mass gravity, fixed-nozzle thrust, quadratic drag and propellant mass derivative through the Phase 3 integrator;
- root-located terminal events for propellant depletion and ground impact, returned as explicit event-stop results rather than hidden state changes.

The implementation carries SI quantity types, explicit versions/frames/body identity where relevant, typed range/configuration errors, declared sources and scope limits. CI verifies typecheck, production build and reference/behavior tests.

### Outstanding Phase 4 work

- extend the current 1D radial state to a frame-explicit 3D translational and ultimately six-degree-of-freedom rigid-body state;
- rotate thrust direction from vehicle/body coordinates into the propagation frame and establish inertial/body-fixed/air-relative velocity transformations, including Earth's rotation and wind assumptions;
- add verified rotational dynamics, inertia evolution, aerodynamic moments/lift, and thrust-vector/attitude coupling;
- connect propellant depletion, engine cutoff, stage separation and impact to root-located integration events and explicit state resets;
- add attitude/angular-rate dynamics, inertia tensor evolution, aerodynamic moments/lift and documented engine/aerodynamic performance maps;
- compare integrated trajectories against independently generated reference cases with declared error budgets and parameter provenance.

### Scientific scope and exclusions

The current coupled flight demonstrator is one-dimensional and radial. It assumes thrust always acts outward along the radial axis, a non-rotating reference frame and zero wind. It does not yet provide 3D or six-degree-of-freedom dynamics, thrust-vector/attitude coupling, GNC, weather/wind, non-spherical or multi-body gravity, variable-nozzle/chamber maps, aerodynamic lift/moments/heating, physical stage-separation impulses, or a realistic end-to-end launch trajectory. COESA 1976 remains a dry/static reference profile, not a weather model, with a strict 84.852 km geopotential ceiling.

Phase 4 is complete only when the component models are coupled into explicit, frame-consistent equations of motion and staging/cutoff events, and representative integrated trajectories pass independent reference comparisons. Component unit tests alone are not the exit condition.

## Phase 5 — Trajectory, orbit, telemetry, and analysis

- integrate verified model combinations into bounded mission scenarios;
- add telemetry sinks, replay metadata, analysis queries, and export adapters;
- implement orbital mechanics only after frame/time and gravity contracts are verified;
- add uncertainty, sensitivity, and comparison tooling as explicitly scoped capabilities.

Exit condition: results are traceable to scenario/configuration/model/data versions and can be reproduced from stored inputs.

## Phase 6 — Application and visualization adapters

- build a composition root around the stable core APIs;
- select UI and 3D rendering technology based on concrete requirements;
- map immutable telemetry/snapshot data into renderer-specific scene updates;
- add configuration authoring and persistence adapters.

Exit condition: the application can be replaced or run headlessly without changing the simulation core.

## Phase 7 — Verification, performance, and operational readiness

- develop reference trajectories, regression baselines, cross-tool comparison, and domain-expert review;
- profile allocations, throughput, precision, and parallel execution only after representative workloads exist;
- document supported operating envelopes, uncertainty, failure modes, and data provenance;
- establish release, security, license, and reproducible-build practices.

Exit condition: evidence supports the intended use case. This is distinct from, and does not automatically establish, safety or flight certification.

## Decision gates

Do not start a later phase solely because a directory or interface exists. Before each phase, confirm:

1. its prerequisites have been implemented and independently validated;
2. required reference data and authoritative sources are available;
3. numerical and coordinate conventions are agreed and documented;
4. interfaces do not need a boundary revision;
5. the proposed work remains within the platform's intended civil-aerospace scope.

The highest-risk work is the validation of physical and numerical behavior, not the assembly of UI or visualization. Maintain that ordering as the project evolves.
