# Symulator Engineering Acceptance Standard

**Document ID:** SYM-ENG-STD-001  
**Status:** Normative project policy  
**Applies to:** Every production change, model, domain, UI, integration and release  
**Effective scope:** Development branches and pull requests targeting master

## 1. Purpose, references and limits

This standard defines minimum, evidence-based acceptance criteria. “Builds”, “looks plausible” or “tests are green” are not sufficient acceptance arguments. A capability that lacks required evidence must remain explicitly unaccepted.

Reference frameworks:
- [NASA-STD-7009B — Standard for Models and Simulations](https://standards.nasa.gov/standard/nasa/nasa-std-7009), Version B, Change 1.
- [NASA-HDBK-7009B — Implementation Guide](https://standards.nasa.gov/standard/nasa/nasa-hdbk-7009), Version B.
- [NASA-STD-8739.8B — Software Assurance and Software Safety Standard](https://standards.nasa.gov/standard/nasa/nasa-std-87398).
- [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/).

These are reference frameworks, not a declaration of compliance. This project policy does not certify Symulator, establish flight qualification, safety approval or operational suitability. Such claims require a separately defined compliance programme and independent authority.

No checklist can guarantee that defects do not exist. This standard instead creates falsifiable gates, demands traceable evidence and prohibits claims beyond that evidence.

The words **MUST**, **MUST NOT**, **SHOULD**, **SHOULD NOT** and **MAY** are normative.

## 2. Evidence states — do not conflate them

Every model, subsystem and release MUST carry one evidence state:

| State | Minimum meaning | Allowed claim |
|---|---|---|
| DRAFT | Requirements/design incomplete | Proposed |
| IMPLEMENTED | Code exists; execution demonstrated | Implemented, not yet verified |
| SOFTWARE_VERIFIED | Code conforms to documented software requirements/contracts | Software-verified |
| MATHEMATICALLY_VERIFIED | Equations/numerics pass independent analytical, invariant or reference checks | Mathematically verified for named cases |
| VALIDATED | Predictions compared to suitable independent empirical/experimental/operational data, with uncertainty and applicability assessed | Validated only for documented envelope |
| ACCEPTED_FOR_USE | Requirements, verification, validation, risk, documentation and intended-use review all pass | Accepted only for named use/configuration |

These states are not interchangeable. Unit tests do not prove equations. Mathematical verification does not prove that the model represents reality. One validation dataset does not establish accuracy outside its operating envelope.

Existing features do not become accepted automatically when this policy is adopted. Their state remains the highest level supported by traceable evidence until audited.

## 3. Universal gates for every production change

Every applicable gate MUST pass. “Not applicable” requires a technical reason and reviewer agreement.

### G-01 Requirements and traceability
- Every externally observable behavior/capability MUST have a requirement or issue ID.
- Acceptance criteria MUST be measurable or objectively testable.
- Requirements MUST link to implementation, tests and evidence.
- Intended users, intended use, operating envelope and exclusions MUST be stated.
- Public contracts, units, frames, time conventions, schema and error semantics MUST NOT change silently.
- Unresolved requirements remain open; they are not presumed complete.

**Evidence:** requirement-to-code-to-test links in the PR and acceptance record.

### G-02 Architecture and design
- Respect documented module dependency direction and public API boundaries.
- Keep the generic simulation core independent from rocket-, aircraft-, ship-, car- or material-specific assumptions.
- State ownership, lifecycle, side effects, concurrency and failure semantics MUST be explicit.
- Physical APIs MUST define units, frame, epoch/time scale, version, provenance and validity where applicable.
- New abstraction or dependency MUST solve a demonstrated need.
- Breaking API/schema changes require migration, compatibility and rollback/rejection behavior.

**Tests:** contract, dependency-boundary, compatibility and failure-path tests.

### G-03 Code quality and maintainability
- TypeScript remains strict. Production code MUST NOT introduce any, unchecked type assertions, hidden global mutation, swallowed errors, silent physical defaults or fake production results.
- Validate untrusted/public inputs at boundaries.
- Functions/modules have cohesive responsibilities and explicit error behavior.
- Public APIs document dimensions, units, frame, time, provenance and valid range as applicable.
- No placeholder, TODO-only commit, mock-only implementation or inert control advertised as working.
- Dependencies are justified, lockfile-pinned and reviewed.
- Non-trivial production changes SHOULD receive review by someone other than the author. Physics/numerical changes require independent domain review before subsystem acceptance.

**Evidence:** typecheck, build, tests, review record and known limitations.

### G-04 Units, frames, time and provenance
- Use SI internally unless a documented domain convention requires otherwise.
- Demonstrate dimensional consistency of equations and interfaces.
- Every spatial vector/tensor declares frame, origin and axis convention.
- Every time-tagged value declares epoch and time scale; intervals declare units.
- Transformations declare source/destination frames and required epoch/EOP/ephemeris inputs.
- Quaternion convention, handedness, multiplication order and active/passive mapping are explicit.
- Model identity/version, parameter set and external data source/version are traceable.
- Missing, stale, incompatible or out-of-range data MUST fail explicitly or return a clearly classified degraded state. Never silently substitute zero or a plausible default.

**Tests:** dimensional/reference checks, frame round trips, time conversion boundaries, invalid/mismatched frames, provenance mismatch and validity-range rejection.

### G-05 Verification, validation and uncertainty
- Report software verification, mathematical verification and empirical validation separately.
- Every critical scientific computation needs at least one independent reference, derivation, invariant or oracle.
- A test that simply repeats the production formula is not independent verification.
- Tolerances MUST be derived from method order, conditioning, reference uncertainty, truncation/round-off and intended use. Arbitrary epsilon values are not accepted as accuracy claims.
- State assumptions, validity domain, excluded phenomena and uncertainty sources.
- Experimental comparisons disclose measurement uncertainty, calibration, processing and mismatch between test and simulated conditions.
- Perform sensitivity/uncertainty analysis when uncertain parameters can materially change an output or decision.
- When suitable empirical data are absent, state NOT VALIDATED; more unit tests do not replace validation.

**Evidence:** verification-matrix entry, sources/datasets, tolerance rationale, results and limitations.

### G-06 Determinism and lifecycle
Where deterministic behavior is promised:
- Versioned identical inputs, parameters, models, settings and datasets reproduce the documented result.
- Ordering, event tie-breaking, random seeds and time advancement are explicit.
- Checkpoints bind all state/configuration needed for valid continuation.
- Failed operations do not publish partial state as successful.
- Retry, cancellation, pause, resume and crash semantics are defined.
- Replay reports distinguish exact equality from tolerance-based floating-point comparison.

**Tests:** repeat-run, replay, restart, stale-checkpoint rejection, failure injection, duplicate calls and partial-publication behavior.

### G-07 Security and data integrity
- Never commit or log secrets.
- Validate paths, sizes, schemas and all untrusted data.
- Persistence defines atomicity, permissions, concurrency, corruption and recovery behavior.
- A checksum is not an authentication mechanism or digital signature unless that is actually implemented.
- Review dependencies, build actions and external data inputs.
- Do not allow user input to trigger arbitrary code execution or unsafe filesystem access.
- Document and address hazards proportionate to intended use.

**Tests:** malformed/oversized input, path traversal/symlink, corruption, interrupted writes, stale/concurrent writers and permission boundaries where applicable.

### G-08 Documentation and handover
Every material change MUST record:
- what changed and why; requirement/issue IDs;
- affected modules and public contracts;
- equations, assumptions, units, frame, model/schema version;
- sources, parameters, data provenance and uncertainty;
- exact commands/checks run and exact outcomes;
- local versus CI execution and checks not run;
- limitations, unsupported use, migration implications;
- follow-up owner and next step.

A CI result must refer to the exact candidate commit.

## 4. Severity and stop-work rules

| Severity | Meaning | Gate |
|---|---|---|
| P0 Critical | Wrong critical result, conservation violation, data loss/corruption, exploitable security issue or unsafe state transition | Stop affected work; must fix and regression-test; no merge/release |
| P1 Major | Wrong/unsupported equation, frame/unit/time mismatch, invalid model contract, unbounded failure or missing mandatory evidence for claimed use | Blocks affected subsystem/release acceptance |
| P2 Significant | Material boundary, robustness, usability, performance or coverage gap | Blocks acceptance of affected capability; may be excluded only with explicit scope restriction |
| P3 Minor | Low-impact documentation, maintainability or usability issue | May be deferred with owner and review date |

No P0 may be waived. Any P1/P2 risk acceptance requires written rationale, scope restriction, owner and expiry/review date. A waiver does not convert missing evidence into a pass.

## 5. Required test layers

For each capability, identify applicable layers and exact evidence:
1. Unit tests: nominal, invalid, boundary and deterministic pure behavior.
2. Contract tests: API, adapter, provider and schema compatibility.
3. Independent analytical/reference tests: exact or published solutions not derived from production code.
4. Property/invariant tests: conservation, symmetry, positivity, normalization, frame covariance or domain-specific properties.
5. Numerical convergence tests: systematic step/tolerance refinement and observed order/error.
6. Integration tests: multiple production modules using real contracts.
7. End-to-end tests: full user/mission workflow through production paths.
8. Regression tests: every discovered defect remains covered.
9. Fault-injection tests: failures, cancellation, corrupt data, partial operations and restart.
10. Performance/resource tests: measured against declared workloads and budgets.
11. Empirical validation: independent experiments/observations where available.

Rules:
- Every defect fix MUST include a regression test unless impossible; justify exceptions.
- Flaky tests must be fixed or quarantined with owner/issue; never count as passes.
- Report skipped tests; unexplained critical skips block acceptance.
- Coverage percentage alone is not proof; critical branches and failure paths need explicit tests.
- Fixtures declare units, frame, epoch, source and uncertainty where relevant.
- Golden data is versioned and traceable.
- Randomized tests record seeds.
- CI must run on the exact candidate SHA.

## 6. Domain-specific acceptance criteria and tests

### 6.1 Simulation core and runtime
**Accept only if:** state ownership, run lifecycle, dependency ordering, event semantics and transactional failures are explicit and deterministic; dependency cycles/missing dependencies fail before execution; published snapshots have defined immutability; same-time event ordering is stable; failures preserve last committed state; cancellation/restart cannot duplicate or lose committed events; generic core has no rocket-specific types/assumptions.

**Mandatory tests:** repeat-run/replay; model ordering and cycle rejection; same-time event tie-breaking; immutable snapshot; failure rollback; each lifecycle transition fault-injected; checkpoint/stale-state rejection; at least one non-rocket fixture demonstrating generic-core independence.

### 6.2 Mathematics, units, time and coordinate frames
**Accept only if:** vector/matrix/quaternion storage, handedness, axes, mapping direction and multiplication order are documented; rotations satisfy orthogonality and det=+1 within derived tolerance; quaternion normalization policy is explicit; time models identify leap-second table/version/range; EOP/ephemeris sources retain validity and uncertainty; unsupported transforms are not represented as complete.

**Mandatory tests:** analytical vector/matrix/quaternion cases; inverse/composition; frame round trips/covariance; SO(3) properties; leap-second/time-scale boundaries where supported; EOP interpolation at/between/outside records; invalid frame/epoch/time-scale/non-finite values; authoritative published references.

### 6.3 Numerical integration and events
**Accept only if:** method/order, error norm, tolerance units, stability assumptions and supported problem class are documented; per-component absolute and relative tolerances are justified; accepted/rejected steps and work limits are observable; event continuity/direction/root tolerance and missed-crossing limits are explicit; restart binds method, equations, parameters and settings.

**Mandatory tests:** analytic IVPs; oscillator/orbit references; tolerance/step refinement and observed convergence; forced rejection and min/max/work limits; event direction/root/order; restart vs uninterrupted integration; changed equation/settings rejection; non-finite/ill-conditioned inputs. Do not claim stiffness handling, symplectic properties or dense output unless implemented and verified.

### 6.4 Physical model common gate
Every model has a model card: governing equations and derivation, assumptions, excluded phenomena, input/output dimensions, frame/time, parameter provenance/uncertainty, validity envelope, extrapolation policy, software verification, mathematical verification and empirical validation state.

**Mandatory tests:** dimensional consistency; nominal/limiting/invalid points; applicable conservation/invariants; independent reference; sensitivity/uncertainty when material; explicit out-of-domain rejection or classified degraded behavior.

### 6.5 Rocket propulsion and feed system
**Accept only if:** thrust/mass-flow/pressure equations and nozzle/chamber assumptions are explicit; flow sign and throttle semantics are consistent; engine validity envelope is declared; thermal/combustion/transient/variable-geometry effects are modelled or explicitly excluded; tank inventory, residuals and feed assumptions are traceable.

**Mandatory tests:** independent thrust/mass-flow references; ambient/exit pressure limits; zero/min/max throttle; integrated mass-flow vs tank inventory conservation; invalid nozzle/chamber/pressure input rejection; thrust vector/application-point frame tests; reference-data comparison over declared operating envelope.

### 6.6 Vehicle mass properties and variable-mass dynamics
**Accept only if:** total mass, centre of mass and inertia are derived from component states in one frame; parallel-axis and time derivatives are consistent; internal propellant angular momentum is modelled or supplied by a versioned provider, never guessed/defaulted to zero; open-system linear/angular momentum flux uses consistent boundaries and signs; inlet/outlet flows and moving/rotating-origin terms are derived or explicitly excluded; vehicle mass depletion agrees with flow accounting; variable-mass terms are not integrated into 6-DOF until complete equations and independent coupled references are accepted.

**Mandatory tests:** analytical aggregation; parallel-axis and inertia realizability; derivative vs finite differences with refinement; one/multiple component mass conservation; internal angular momentum boundaries; open-system linear/angular momentum references; frame rotation and moving-centre invariance; integrated no-external-moment conservation; mass inventory vs flow consistency.

### 6.7 Rocket flight dynamics and staging
**Accept only if:** translational/rotational equations, gravity, atmosphere, thrust, aero forces/moments and frames are explicit; quaternion mapping is verified; per-burn mass/inertia assumptions are stated; cutoff/staging discontinuities use defined reset/impulse semantics; vehicle operating envelope is documented; no real-vehicle accuracy claim without matching data and validation.

**Mandatory tests:** free-flight/zero-force limits; analytic point-mass orbit/trajectory; torque-free rigid-body cases; off-axis thrust moment; lift perpendicular to relative airflow; drag opposing relative airflow; ground/fuel event roots; stage-separation centre-of-mass momentum; variable-mass coupled cases only after §6.6; time/tolerance convergence and independent trajectory comparison.

### 6.8 Atmosphere, aerodynamics and environment
**Accept only if:** source/edition, altitude/composition/range and interpolation are identified; pressure/density/temperature/sound speed/wind definitions and units are explicit; aero coefficients declare Mach/Reynolds/angle/geometry applicability as relevant; forces use relative flow and declared axes; extrapolation outside source validity is rejected or flagged.

**Mandatory tests:** published atmosphere values and layer boundaries; prescribed continuity behavior; drag/lift sign and magnitude; zero relative wind/dynamic pressure; coefficient interpolation edges; frame/wind-relative velocity; out-of-range/missing-data rejection.

### 6.9 Orbit and mission design
**Accept only if:** primary body, mu, origin, frame, epoch and units are explicit; analytic transfer tools state assumptions and do not claim propagated feasibility; singular orbital elements are explicitly undefined rather than fabricated; ephemerides/perturbation sources are versioned; phases/events/constraints/abort conditions are explicit.

**Mandatory tests:** supported circular/eccentric/inclined/parabolic/hyperbolic references; singular/radial boundaries; independent energy/angular-momentum/elements; analytic transfer limits; phase duration/event ordering/Float64 endpoint; replay and stale/tampered checkpoint rejection.

### 6.10 GNC, sensors and actuators
**Accept only if:** guidance/navigation/control messages have frame, timestamp, validity, quality and provenance; sensor noise/bias/drift/rate/latency/dropout are modelled or excluded; gains, controller assumptions, saturation and actuator dynamics are documented; stability/robustness claims are supported for the declared operating envelope. An ideal fixed-target moment controller is not a complete autonomous GNC system.

**Mandatory tests:** frame/time alignment; known attitude/rate error; closed-loop plant/controller; saturation/rate/deadband/delay; sensor fault cases where implemented; suitable stability/margin/robustness analysis; parameter sweeps when uncertainty matters; rejection of stale/invalid navigation.

### 6.11 Application, APIs and integration
**Accept only if:** every advertised action invokes a real operation with visible outcome; UI is not a second source of simulation truth; start/pause/resume/cancel/completion semantics are explicit; concurrent commands cannot corrupt sessions or duplicate results; API and persisted schemas are versioned with migration or fail-closed behavior; cross-module failures preserve last valid committed state.

**Mandatory tests:** production-path integration; create/load/validate/execute/pause/resume/cancel/complete; repeated/concurrent commands; partial failure/recovery; schema compatibility/invalid schema; runtime/telemetry/UI consistency; end-to-end happy and negative paths.

### 6.12 Persistence, telemetry and provenance
**Accept only if:** schemas and ownership are versioned; writes are atomic or weaker guarantees documented; concurrent writers use revision/CAS protection; missing/corrupt/permission/unsupported-version cases are distinct; timestamps/sequences/units/frames/source identities are validated; replay identifies required models/config/data. Checksums are described only for actual guarantees.

**Mandatory tests:** create/read/replace/revision conflicts; interrupted writes/recovery; checksum corruption/malformed data/unknown version; path/symlink/oversize input; concurrent writer/stale lock; telemetry monotonic time/sequence/finite/frame checks; export/import/replay round trip.

### 6.13 UI, UX and accessibility
**Accept only if:** every visible control works or is disabled with reason; loading/empty/error/offline/completed states are distinct; no fabricated telemetry; measurements show units and meaningful precision; recoverable errors do not destroy user input; core workflows are keyboard operable with visible focus and labels; target WCAG 2.2 AA with automated scans plus manual keyboard/accessibility review; supported viewport/zoom layouts are usable; destructive actions have confirmation and recovery semantics.

**Mandatory tests:** component state/validation; browser tests of real workflows and critical controls; keyboard-only navigation/focus order; automated accessibility scan plus manual review; loading/error/empty/offline; supported breakpoints/zoom; no console errors or unhandled promise rejections in browser tests.

### 6.14 3D rendering and visualization
**Accept only if:** renderer consumes typed/versioned scene data and never computes authoritative physics; unit scale, world origin, handedness, axes, frame and transform direction are explicit; attitude follows quaternion contract; displayed time matches telemetry; interpolation is labelled/bounded and never presented as accepted solver state; camera/visual scale cannot alter numeric results; missing/invalid data is visible.

**Mandatory tests:** known transform/quaternion fixtures; handedness/orientation goldens; position/scale round trips; telemetry-time alignment; interpolation gaps/boundaries; deterministic projection from archive; visual snapshots plus data assertions; large-scene/resource and renderer-failure tests.

### 6.15 Universal domain/plugin expansion
A new domain (aircraft, ship, car, solid mechanics, fluids, materials or other) MUST NOT inherit rocket-specific assumptions by copy/paste.

Each domain supplies requirements/intended use, governing equations and authoritative sources, domain units/frames/state, model card/validity envelope, independent analytical references, empirical validation and uncertainty plan, shared-runtime integration contract, domain UI semantics, regression suite and exclusions. Demonstrate use of shared infrastructure without introducing domain-specific dependencies into the generic core.

## 7. Quantitative acceptance and uncertainty

There is no universal tolerance valid for all outputs and operating regimes. For each reported quantity document:
- absolute/relative tolerance and why it is appropriate;
- method and expected order;
- reference/measurement uncertainty;
- parameter/input uncertainty;
- truncation, interpolation and round-off where material;
- sensitivity and intended-use error budget.

Choose thresholds before the final comparison whenever practical. Do not relax a failed tolerance without technical justification and independent review. Distinguish solver local error, numerical convergence, measurement uncertainty, parameter/model-form uncertainty and total predictive uncertainty. A plausible animation is not an accuracy metric.

## 8. Review and release gates

| Gate | Review | Exit evidence |
|---|---|---|
| R0 Requirements | Scope, intended use, measurable criteria, risk | Requirement IDs and risk |
| R1 Design | Architecture, equations, interfaces, assumptions | Reviewed design/model card |
| R2 Software verification | Typecheck, build, unit/contract/integration tests | Exact CI SHA/results |
| R3 Independent technical verification | Independent math, invariants, convergence | Reproducible reference evidence |
| R4 Model validation | Independent empirical/operational data | Validation report, uncertainty and applicability |
| R5 Intended-use acceptance | Product, domain, security, usability and risk | Recorded approval and limitations |

Only applicable gates are required for low-risk/documentation changes. All gates applicable to the risk and claimed use MUST pass. VALIDATED and ACCEPTED_FOR_USE require R4/R5 evidence.

Release blockers:
- unresolved P0;
- unresolved P1 affecting release scope;
- failed required CI;
- missing mandatory acceptance record;
- unexplained critical test skips/flakiness;
- unreviewed material equation/model/data/schema change;
- unsupported accuracy, validation, safety or certification claim.

A release may explicitly exclude an unaccepted subsystem if it is not exposed as supported functionality and its exclusion is documented.

## 9. Required PR and acceptance records

Every PR MUST complete .github/PULL_REQUEST_TEMPLATE.md. Every new or materially changed physical model, numerical method, critical workflow or persisted contract MUST create/update an acceptance record using ACCEPTANCE-RECORD-TEMPLATE.md. Link the record from the PR. “Not applicable” requires a reason. An empty evidence field is a failed gate, not a pass.

## 10. Repository enforcement and limits

The command npm run check:quality-policy checks that this standard, its acceptance-record template and PR checklist remain present and structurally complete. npm run verify runs the policy check before typecheck and tests.

This structural check protects governance files only. It does NOT assess the scientific correctness of every feature or prove that a reviewer completed the PR checklist.

GitHub branch protection and required status checks are separate repository settings. Maintainers SHOULD require CI and independent review before merging to master where plan and permissions allow. Until GitHub demonstrably reports those protections as enabled, a green workflow is evidence of a passing run, not an enforced merge prohibition. Never claim required checks are enforced unless confirmed in GitHub settings.

## 11. References

- NASA, NASA-STD-7009B, Version B, Change 1, 2024-03-05: https://standards.nasa.gov/standard/nasa/nasa-std-7009
- NASA, NASA-HDBK-7009B, Version B, 2026-02-03: https://standards.nasa.gov/standard/nasa/nasa-hdbk-7009
- NASA, NASA-STD-8739.8B, Version B, 2022-09-08: https://standards.nasa.gov/standard/nasa/nasa-std-87398
- W3C, WCAG 2.2: https://www.w3.org/TR/WCAG22/

These references inform Symulator's own project acceptance criteria; they do not imply formal certification or compliance.
