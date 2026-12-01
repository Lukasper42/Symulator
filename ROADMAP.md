# Roadmap

This roadmap is a sequencing guide, not a claim that every listed capability already exists. Phases 1–5 are implemented and CI-verified for their explicitly documented supported scopes. Phase 6 has host-independent orchestration, a headless single-burn execution path, renderer-neutral pose projection, versioned local mission-result save/reload and a revisioned local mission-configuration repository. The deterministic mission-plan runner now supports in-process phase-boundary checkpoints; interactive mission authoring/execution, a dedicated renderer and database/cloud persistence remain subsequent work.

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

## Phase 4 — Vehicle and environment domain models (complete; bounded reference scope CI verified)

Implemented on the development branch:

### Environment and force models
- COESA U.S. Standard Atmosphere 1976 seven-layer dry/static reference atmosphere from sea level through 84.852 km geopotential altitude, with explicit out-of-range rejection and zero-wind reference sample.
- Newtonian point-mass gravity `a = -μ r / |r|³` for one configured primary body, with stable model identity/version, explicit query frame, gravitational parameter, and minimum-radius guard.
- Ideal fixed-nozzle rocket thrust `F = ṁ Ve + Ae(Pe − Pa)`, including ambient pressure correction, throttle-scaled propellant mass flow and invalid operating-point rejection.
- Quadratic aerodynamic drag `D = ½ ρ V² Cd A` opposing relative airflow; coefficient lift `L = q CL A` projected perpendicular to relative airflow; dynamic pressure and optional Mach number are exposed.
- Immutable, versioned serial-stage mass accounting, active-stage propellant consumption, spent-stage jettison, and a two-body separation impulse that divides the requested relative velocity by mass ratio and conserves centre-of-mass momentum.

### Coupled flight dynamics
- One-dimensional radial ascent reference model remains available for simplified regression and event cases.
- Six-degree-of-freedom rigid-body baseline integrates the 14-component state: inertial position (3), inertial velocity (3), body-to-inertial Hamilton quaternion (4), body angular velocity (3), and propellant mass (1).
- Translational equations couple point-mass gravity, body-axis engine thrust transformed through attitude, rotating-atmosphere/air-relative velocity, drag and coefficient lift.
- Rotational equations use `I ω̇ = M − ω × (I ω)`, with engine-mount and aerodynamic-centre-of-pressure moments plus an explicitly supplied body control moment.
- Earth/planet spin contributes `ω_body × r` to inertial atmosphere velocity; an explicit uniform inertial wind vector may be supplied.
- Root-located terminal events identify propellant depletion and ground impact. The caller owns engine cutoff, stage-state transition, impulse application and restart; no hidden event action is taken.

### Verification evidence and exit condition
The current CI run executes strict TypeScript checking, production compilation and the full Node suite. The 6-DOF cases include:
- torque-free spherical-inertia rotation checked against the analytic quaternion solution;
- body-axis thrust rotated into the inertial frame and off-axis thrust moment sign;
- a point-mass circular-orbit trajectory compared against the independent closed-form circular solution;
- propellant depletion and ground impact root events;
- invalid inertia rejection;
- lift direction/magnitude and two-body stage-separation momentum conservation.

The public model boundaries declare SI units, primary body/reference frame, versioning, configuration bounds and supported assumptions. Source maps and implementation limits are documented in README.md, ARCHITECTURE.md and DEVELOPMENT.md.

### Explicit limitations (not part of this phase's completed baseline)
The completed six-DOF model is a reusable reference baseline, not a vehicle-specific validated launch simulator. It uses a fixed body inertia tensor during each burn, one point-mass gravity source, a dry/static COESA atmosphere with zero wind unless a uniform wind vector is supplied, fixed ideal-nozzle engine parameters, and constant scenario lift/drag coefficients. It does not include GNC/autopilots, engine gimbal dynamics, automatic multistage mission orchestration, propellant slosh, flexible-body modes, detailed separation/contact mechanics, high-order gravity, third-body ephemerides, weather assimilation, heating/ablation or aeroelasticity. A stage event is reported and the separate momentum-conserving impulse utility is provided, but the calling mission layer must apply the stage mass change and restart explicitly.

Phase 4 is complete for this documented physical-model and 6-DOF reference scope. These implementations and tests do not establish vehicle-specific predictive accuracy, flight safety, certification or qualification. Phase 5 adds mission-level orchestration, telemetry, replay, trajectory analysis and comparison workflows.

## Phase 5 — Trajectory, mission, orbit, telemetry, and analysis (bounded baseline complete; CI verified)

### Implemented first increment

- append-only in-memory telemetry recorder with immutable snapshots and schema-versioned archives;
- strict simulation/scenario identity, contiguous snapshot sequence, monotonic simulation time, exact sample/snapshot instant, unique channel, finite-value and SI-unit-label validation;
- archive restore, sequential replay to a caller-provided sink, and bounded channel-series selection;
- frame-explicit trajectory analysis for geocentric altitude extrema, apogee time, speed extrema, elapsed duration and sampled polyline path length;
- trajectory comparison over the common interval using linear interpolation at the union of both sample grids, reporting RMS and maximum position/velocity errors.

### Implemented second increment

- validated mission plans with named prelaunch, powered-flight, coast, stage-separation, payload, recovery and custom phases;
- positive SI-duration coverage of the full run interval, final-duration normalization bounded by Float64 summation tolerance, and immutable per-boundary snapshots;
- exact phase-boundary event scheduling through the deterministic runtime; registered handlers execute in dependency order;
- replay manifests binding scenario/run identity, phase/event schedule, solver settings, kernel version, model order/versions and external dataset provenance;
- canonical input fingerprints and per-snapshot/output replay evidence for repeat-run comparison;
- osculating two-body orbital elements for elliptic, parabolic and hyperbolic conics, including singular-angle handling and independent analytical reference cases;
- a versioned analytical Hohmann transfer calculator between distinct coplanar circular radii, preserving primary-body/frame and gravitational-parameter source metadata and reporting signed impulses, total delta-v and transfer time.

### Remaining Phase 5 scope

- database/cloud telemetry storage, backup/retention and long-term retrieval;
- explicit trajectory resampling/export and higher-order interpolation when verified dense output is available;
- covariance propagation, uncertainty/sensitivity analysis and cross-tool comparison against authoritative datasets;
- perturbed/multi-body, non-coplanar and finite-burn transfers, launch-window/phase-angle analysis and trajectory targeting when authoritative ephemerides, frame/time contracts and explicit mission constraints are available;
- design-space exploration, performance trades and uncertainty/sensitivity analysis tied to traceable vehicle and environment inputs.

### Scope limits

Mission phases schedule workflows and registered events; they do not automatically implement engine cutoff, physical stage mass transitions, separation contact mechanics, GNC, payload deployment or recovery physics. Replay uses a non-cryptographic FNV-1a 64-bit change-detection fingerprint, not a signature or authenticity proof. Evidence covers only inputs and snapshots included in the manifest. Osculating elements are instantaneous two-body descriptors and require a suitable inertial Cartesian state relative to the named primary; they do not propagate the orbit or include perturbations. The Hohmann calculator is an analytical two-body reference between coplanar circular orbits; it reports two instantaneous tangential impulses and transfer time, not a propagated trajectory, launch window, vehicle performance or feasibility result. Its caller-supplied gravitational-parameter provenance and inertial-frame declaration are not independently authenticated. Perturbations and uncertainty are excluded. The existing telemetry recorder remains in-memory and trajectory comparison remains piecewise-linear diagnostics.

Exit condition: mission inputs, solver/model/data provenance, phase-boundary events and committed snapshots are traceable; repeated runs with identical included inputs produce matching replay evidence. The implemented baseline passed strict TypeScript checking, production build and the complete Node suite (**103 passed, 0 failed**) for commit 4269eeffa634718bdbdb974e7769bcfab843160b. Durable storage, flight-data correlation and operational qualification remain separate requirements. The existing telemetry recorder is in-memory only; trajectory comparison is not a high-order interpolator or validation against flight data.

## Phase 6 — Application and visualization adapters

### Implemented first increment (not phase-complete)

- `createSimulationApplication` composes the stable simulation runtime with optional telemetry and renderer-neutral visualization output ports;
- host-supplied projection functions convert committed runs into telemetry frames and visualization frames without adding UI or renderer dependencies to the simulation core;
- output delivery is reported independently from core run success. A telemetry or rendering failure is visible to the caller and is not misrepresented as a rollback of an already committed simulation state;
- the composition root validates required adapters, captures the selected port methods, supports headless operation, and contains unexpected runtime/adapter exceptions at the application boundary;
- added `validateMissionConfiguration` and schema version 1 for an immutable, SI-only, Earth single-burn configuration boundary, including explicit epoch/frame/model/provenance inputs, inertia and solver validation, and an explicit not-propagated uncertainty declaration.

### Implemented second increment

- implemented a headless schema-v1 mission use case that maps validated configuration to the six-DOF solver outside the synchronous deterministic-kernel contract, with a dependency-free Node CLI;
- the mission use case opts into optional Dormand–Prince accepted-state history and archives the initial state plus each accepted fifth-order endpoint; event termination records the located root, not the overshooting trial endpoint. This is a non-uniform sample sequence, not dense output;
- `projectTelemetryArchive` validates an archived telemetry sequence and maps each time-matched vehicle snapshot into an immutable renderer-neutral pose while preserving the declared reference frame, SI-metre position, scalar-last body-to-reference-frame attitude and exact simulation instant; it rejects missing/invalid poses and performs no interpolation or wall-clock animation.

### Implemented third increment — versioned local mission-result persistence

- Added `restoreMissionResultPayload(raw)` as a platform-neutral TypeScript boundary that revalidates the original schema-v1 mission document, restores the telemetry archive, and cross-checks simulation/scenario identity, start/final instants, mission interval and accepted-step count.
- Added a Node-only host adapter that writes a `symulator-mission-result` v1 envelope containing the original mission document, integration summary and telemetry archive. Canonical-JSON SHA-256 detects accidental payload changes; it is not a signature or authenticity proof.
- Result creation uses a mode-0600 same-directory temporary file, file synchronization and atomic hard-link publication, so existing destinations are never overwritten. The loader enforces a 256 MiB bound, strict UTF-8/JSON, checksum verification and domain restoration. `npm run inspect-result` exercises the reload path.
- Unsupported versions fail closed. No migration is registered until a later schema version and its explicit migration tests exist. The adapter is create-only local-file storage, not a mutable repository, database, cloud service or backup system.

### Implemented fourth increment — revisioned mission configuration persistence

- Replaced the ambiguous generic save(StoredDocument) port with explicit find, create-only create(document) and compare-and-swap replace(id, expectedRevision, document) contracts. A replacement never upserts and every successful write returns a new opaque revision.
- Added a Node-only local mission-configuration repository with SHA-256-derived filenames, schema-v1 envelope validation, canonical-JSON SHA-256 integrity checking, strict UTF-8/JSON reads, a 2 MiB bound, mode-0600 files and symlink-rejecting reads.
- Creation uses atomic hard-link publication. Replacement uses an exclusive per-document lock, a synchronized same-directory temporary file and atomic rename. Concurrent repository writers cannot silently overwrite one another; stale revisions and existing locks fail closed. Stale locks are not reclaimed automatically.
- Added npm run mission-config with create/show/export/replace commands and tests for validation, integrity failure, no-overwrite creation, revision conflicts, concurrent replacement and the CLI round trip.
- The mission document remains schema v1 and is preserved as the original JSON. The repository envelope is independently versioned; unsupported versions fail closed and no migration is implied.

### Implemented fifth increment — in-process deterministic mission phase sessions

- Added `beginMissionPlan` and `resumeMissionPlan` for one-phase-at-a-time execution with immutable phase-boundary checkpoints. The existing `executeMissionPlan` API is retained as a one-shot wrapper over the same state machine.
- Checkpoints bind mission identity/version, replay-manifest fingerprint, kernel/model metadata, the exact committed snapshot prefix, phase index and processed event IDs. Resume rejects stale checkpoints and checkpoints from another in-memory runtime before scheduling or advancing.
- Scope is intentionally in-process and single-owner. This does not persist the deterministic runtime's private scenario/model registry or event payload queue, and it does not yet pause/resume the separate six-DOF application mission use case or survive process restart.

### Implemented sixth increment — in-process six-DOF application sessions

- Added `createMissionExecutionSession` with explicit `advanceUntil(TimeInstant)` slices for the asynchronous six-DOF mission use case. Each slice commits an accepted-state checkpoint; a host pauses between calls and resumes on the same in-process session.
- The application merges per-slice accepted-state histories and telemetry without duplicating the shared checkpoint frame. Telemetry is rebuilt transactionally for each slice before the session advances its committed state.
- Concurrent slice advancement is rejected. Invalid time bounds and mismatched epochs do not mutate the session. The one-shot `executeMissionConfiguration` API now delegates to the same session path.
- Six-DOF restart compatibility binds the full physical configuration, including initial state, vehicle mass/inertia, environment kinematics, engine, gravity, aerodynamic parameters, force application points and optional attitude-controller settings, in addition to the integrator's existing settings fingerprint.
- This is simulation-time boundary control only: a running slice cannot be interrupted, the session is single-owner and in-process, and the checkpoint is not durable across process restart.

### Implemented seventh increment — read-only local browser mission-result viewer

- Added a dependency-free browser host started by npm run visualize. Its Node.js static server binds exclusively to loopback, serves only explicit application assets and compiled JavaScript modules, applies restrictive response headers/CSP, rejects write methods and exposes no upload or file-system endpoint.
- The browser reads a user-selected result locally, enforces the 256 MiB bound and strict UTF-8 decoding, verifies the existing version-1 canonical-JSON SHA-256 digest with Web Crypto, and invokes the package's mission-result restoration and telemetry-to-pose projection boundaries before replacing the current view.
- Added a read-only telemetry inspector with vehicle selection, exact archived-sample selection, SI-labelled channel values, an orthographic Canvas 2D projection of recorded 3D positions, and body axes rotated by the recorded scalar-last Hamilton quaternion.
- The plotted origin is translated to the first recorded vehicle position and explicitly labelled as Δr = r(t) − r(t₀); axes remain parallel to the declared reference frame. Missing samples split path segments, frame changes are rejected, and no interpolation, extrapolation, physical calculation or wall-clock animation is performed.
- Added Node tests for browser digest/schema/domain restoration, projection handedness/zoom/immutability and the static server's asset allow-list, loopback binding and method policy. No browser automation, visual snapshot, keyboard-only review or accessibility scan has yet been run; this increment does not satisfy the Phase 6 exit condition.

### Implemented eighth increment — real-browser viewer acceptance

- Added a dependency-free Chromium end-to-end acceptance script driven through the local Chrome DevTools Protocol; the project does not add a browser-automation package or production dependency.
- The test starts the actual loopback host, creates a versioned result through the production file writer, assigns its bytes to a browser `File` through the real file input using `DataTransfer` (the native OS chooser is not automated), and checks Web Crypto verification, mission summary, telemetry channel values and exact archived sample selection.
- Keyboard input changes the selected sample and activates camera controls through normal Tab/Space behavior. Chromium's accessibility tree is checked for named camera buttons, the labelled sample slider and the status region; the sample-time output is announced as a polite atomic live region.
- A second result with a changed payload and unchanged digest is rejected, and the previously displayed valid mission/sample remains unchanged. The browser test is a dedicated CI step after the ordinary typecheck/build/Node suite.
- This is a focused Chromium integration and accessibility smoke gate only. It is not a WCAG audit, screenshot/visual-regression baseline or cross-browser acceptance. Phase 6 remains open.

### Remaining Phase 6 work

- complete mission authoring and interactive execution in a supported host, including pause/resume and inspection of sampled telemetry;
- complete a manual keyboard-only review, automated accessibility scan, visual-regression baseline and cross-browser compatibility checks for the browser viewer;
- select and integrate a 3D renderer based on tested coordinate, precision and performance requirements;
- provide database/cloud storage and backup/retention, plus repository implementations beyond the mission-specific local file adapter;
- add end-to-end tests that exercise the chosen host and real adapters.

Exit condition: the application can be replaced or run headlessly without changing the simulation core; at least one supported host can create/validate a mission, run/pause/resume it, inspect telemetry, and save/reload results without data loss.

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


## Cross-phase vehicle mass-property foundation

The vehicle-model layer provides deterministic rigid-component mass-property aggregation using the centre-of-mass definition and parallel-axis theorem, including symmetric positive-semidefinite inertia and second-moment realizability checks. It also provides the versioned `cylindrical-liquid-column-v1` propellant geometry approximation and a versioned tank inventory/rate model. `evaluateAggregateMassPropertyRates` differentiates the aggregate centre-of-mass definition and parallel-axis theorem for caller-supplied component mass, centre and intrinsic-inertia rates at one explicit instant in one fixed body frame. It includes changing component masses and moving aggregate-centre offsets in `dot(I)`. The point-stream outlet evaluator and `evaluateRocketOpenSystemAngularMomentumBalance` add a bounded instantaneous, single-outlet balance about the instantaneous centre of mass, including body-basis transport and the moving-centre outlet kinematics. The balance requires independently supplied, versioned internal angular momentum/rate and resultant non-flux external moment; it does not infer these from tank mass-property rates or couple to flight propagation. This remains short of a validated variable-mass 6-DOF model: internal propellant flow/slosh dynamics, distributed or multiple-outlet flux, non-CM origin corrections and independent integrated flight validation remain open. Do not couple changing mass properties into flight propagation until those inputs and coupled reference cases are established.


## Cross-phase GNC foundation — time-tagged attitude handoff contract (initial separation only)

- Added an attitude-specific Guidance reference with a body-to-inertial target quaternion, vehicle and frame identities, source model/version, and explicit inclusive validity interval.
- Added an externally supplied Navigation attitude/rate estimate with sample TimeInstant, estimator identity/version and an explicit valid/degraded/invalid quality state.
- Added a Control entry point that requires matching vehicle and body/inertial frames, a common epoch/time standard, an in-range guidance validity interval and valid navigation quality. Its output is a timestamped ideal body-frame moment request with saturation and source provenance.
- The contract does not implement translational guidance, a navigation estimator, covariance propagation, asynchronous resampling, controller scheduling, actuator mapping or vehicle-coupled TVC. It is an attitude-channel boundary only, not completion of GNC.

## Cross-phase GNC foundation — fixed-attitude quaternion regulator (initial increment only)

- Added a pure `guidance-control` module with a shortest-arc scalar-last Hamilton quaternion attitude error expressed in current body axes.
- Added a constant-inertia computed-torque PD regulation law: `tau = I * (Kp * attitudeError - Kd * bodyRate) + omega × (I * omega)`.
- Added finite-input, symmetric positive-definite inertia, non-negative gain and positive per-axis moment-limit validation; output includes unconstrained moment, saturated command and saturation flags.
- Added an optional coupling to the six-DOF reference model. The pure controller is evaluated from the current integrated attitude/rate at ODE derivative stages and its ideal moment is added to the configured external body moment.
- Tests cover a known 90-degree target, quaternion sign equivalence, gyroscopic compensation, rate damping, independent axis saturation, invalid inputs, and the six-DOF closed-loop path.

This does **not** complete GNC. The current controller has a fixed attitude target, zero desired angular rate, constant inertia and ideal direct moment application. It does not include guidance trajectory generation, navigation/state estimation, discrete sample timing, sensor/actuator/TVC dynamics, command delays, flexible modes, failure handling or a system-level stability/robustness proof. Saturation can prevent exact gyroscopic cancellation. Gain selection is not certified and must be validated for each vehicle and operating envelope before any engineering use.


## Cross-phase propellant tank inventory transition

The vehicle-model layer now provides a versioned, deterministic tank-state transition for piecewise-constant engine mass flow. It captures tank geometry and an explicit epoch/time instant, applies the analytical constant-flow mass balance, and stops exactly at the analytically determined depletion instant instead of consuming beyond zero. The caller supplies the engine mass-flow rate and must split intervals when it changes.

This closes only the tank inventory bookkeeping step. The point-stream exhaust flux and single-outlet centre-of-mass angular-momentum balance are separate instantaneous evaluators; the tank state still does not provide the internal propellant angular momentum or its rate required by that balance. Variable-mass 6-DOF dynamics remain unimplemented: the rigid-body solver uses constant inertia during a burn, and acceleration-dependent fluid distribution, slosh, distributed/multiple-outlet flow and independent integrated validation remain open. Do not connect the tank transition or mass-property rates directly to flight propagation.
