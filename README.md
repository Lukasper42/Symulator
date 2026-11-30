# Symulator

Symulator is a modular foundation for a future civil-aerospace simulation platform. It is being developed as scientific engineering software: verified behavior and explicit limitations take priority over demonstrations or feature count.

The development branch contains an executable deterministic simulation kernel, numerical ODE integration, bounded physical vehicle/environment models, a coupled six-degree-of-freedom rigid-body rocket-flight baseline, time-tagged attitude Guidance/Navigation/Control handoff contracts, bounded fixed-attitude regulation and a standalone two-axis TVC actuator-rate model, a bounded point-stream exhaust angular-momentum flux evaluator and a single-outlet open-system angular-momentum balance evaluator, and Phase 5 mission/telemetry/trajectory-analysis workflows. Phase 6 now includes a headless Node.js mission runner, renderer-neutral telemetry pose projection, a read-only local browser mission-result viewer, a versioned local mission-result file store with validated reload, and in-process phase-boundary checkpoints for deterministic mission plans. The repository is not yet a complete interactive or flight-qualified mission simulator: interactive mission authoring/execution UI, a dedicated GPU/WebGL 3D engine, browser workflow automation/accessibility acceptance, interactive six-DOF mission pause/resume, general-purpose configuration storage, database/cloud persistence and schema migrations, trajectory guidance, navigation/sensor estimation, vehicle-coupled autopilot/TVC actuation, validated vehicle-specific databases, vehicle-coupled variable-mass inertia and open-system 6-DOF rotational dynamics, automated physical staging, higher-fidelity environment models, and independent real-vehicle flight validation remain future work.

## Current implementation

Included on the development branch:

- strict TypeScript configuration and curated public module boundaries;
- branded SI-unit domain types, physical constants, typed errors and immutable result contracts;
- deterministic in-memory simulation runtime with caller-supplied IDs, immutable snapshots, model dependency ordering, event scheduling and transactional failure handling;
- immutable Float64 vector, row-major 3×3 matrix and scalar-last Hamilton quaternion operations;
- precision-preserving elapsed-time arithmetic and versioned UTC/TAI/TT conversion with an IERS leap-second table; a bounded 50 μs geocentric TDB approximation is explicitly identified as such;
- WGS 84 geodetic ↔ ECEF and local ENU coordinate conversions;
- versioned IERS EOP C04 20u24 fixed-width/whitespace data ingestion, validity/uncertainty retention and interpolation;
- CIRS → ITRS Earth-orientation matrix using Earth Rotation Angle and polar motion;
- rigid and moving-frame coordinate transforms, including angular transport and source-origin velocity;
- adaptive Dormand–Prince 5(4) Float64 ODE integration with component tolerances, adaptive step rejection, event root detection and versioned restart checkpoints;
- COESA U.S. Standard Atmosphere 1976 seven-layer dry/static reference profile, bounded to 84.852 km geopotential altitude (approximately 86 km geometric);
- versioned Newtonian point-mass gravity with explicit primary body, gravitational parameter, reference frame and minimum-radius guard;
- fixed-nozzle ideal rocket-engine thrust including the exit-pressure/ambient-pressure area correction and throttle-dependent propellant flow;
- quadratic aerodynamic drag and signed coefficient lift, with forces expressed in the supplied frame and lift projected perpendicular to relative airflow;
- immutable serial-stage mass state, propellant consumption accounting, dry-mass jettison, and explicit spent-stage separation;
- one-dimensional radial and coupled six-degree-of-freedom rocket-flight models using Dormand–Prince 5(4), including 3D translation, body-to-inertial quaternion attitude, body angular rates, Euler rigid-body moments, Earth-spin air-relative velocity, thrust-vector rotation, lift/drag and root-located propellant-depletion/ground-impact stop events;
- time-tagged attitude Guidance/Navigation/Control handoff contracts with vehicle/frame/epoch/validity/quality checks and provenance-bearing ideal body-moment commands;
- bounded fixed-attitude quaternion PD regulation and a standalone continuous two-axis TVC actuator-rate law with explicit angle/rate/time-constant limits; these are not yet coupled into a vehicle's nozzle/thrust-vector dynamics;
- an ideal momentum-conserving stage-separation impulse calculation that maps a requested body-frame relative stage-separation velocity into inertial velocity increments for both bodies;
- a bounded point-stream exhaust angular-momentum flux evaluator using the instantaneous aggregate centre-of-mass rate, body rotation and explicit nozzle-centroid kinematics; it is not a distributed nozzle-flow model;
- a single-outlet rocket open-system angular-momentum balance evaluator combining aggregate inertia rates, source-tagged internal angular momentum, non-flux external moment, rotating-basis transport and point-stream exhaust flux; it does not propagate or modify six-DOF flight dynamics;
- append-only in-memory telemetry recording with schema-versioned archives, sequence/time validation, immutable snapshots, channel queries and sequential replay;
- renderer-neutral telemetry-to-pose projection that preserves each vehicle's declared frame, SI position, quaternion convention and exact simulation instant;
- frame-explicit trajectory analysis for altitude/speed/path metrics and time-aligned comparison of two sampled trajectories;
- deterministic mission phase orchestration with caller-registered event handlers at exact phase boundaries;
- in-process, phase-boundary mission checkpoints with manifest/model/run binding and stale-runtime rejection; the existing one-shot executor uses the same resumable state machine;
- replay manifests binding scenario, phase schedule, solver settings, kernel/model versions and external data-source references;
- snapshot-sequence replay evidence with a documented non-cryptographic FNV-1a 64-bit fingerprint;
- osculating two-body orbital elements for elliptic, parabolic and hyperbolic states, with singular classical angles represented explicitly;
- a versioned analytical Hohmann transfer calculator for two distinct coplanar circular orbits, with signed impulse requirements, total delta-v, transfer time and gravitational-parameter provenance;
- built-in Node.js reference/contract tests and GitHub Actions typecheck/build/test verification.

Not implemented or not claimed:

- translational/trajectory guidance, navigation/state estimation, sensor models, autonomous mission control, vehicle-coupled closed-loop TVC, and automatic multi-stage mission sequencing. The attitude GNC boundary accepts externally supplied fixed guidance and valid navigation estimates but does not generate or estimate either. The 6-DOF model exposes terminal depletion/impact events; stage mass changes and the tested separation impulse are explicit caller-applied transitions;
- vehicle-coupled variable-mass six-DOF integration, a validated internal propellant angular-momentum provider, distributed/multiple-outlet exhaust angular-momentum integration, non-centre-of-mass origin corrections, propellant slosh, flexible-body modes, stage-separation contact mechanics, plume interaction, or detailed structural loads;
- weather assimilation, wind fields, humidity, atmospheric composition/chemistry, atmospheric propagation above the stated COESA envelope, or a time-varying planetary atmosphere;
- non-spherical/harmonic, multi-body, third-body, rotating-frame or ephemeris-based gravity;
- non-coplanar/plane-change transfers, launch-window or phase-angle analysis, finite-burn transfers, trajectory targeting and vehicle-specific mission optimization;
- chamber/nozzle performance maps, variable geometry, combustion transients, thermal behavior, combustion stability, flow separation or validated engine maps;
- vehicle-specific Mach/Reynolds-dependent aerodynamic databases, stability derivatives, control-surface models, heat transfer, ablation, plume interaction or aeroelastic effects. The present lift/drag coefficients are fixed scenario inputs;
- stiff, implicit or symplectic integration; high-order dense output or automatic physical event handlers;
- GCRS → CIRS IAU precession-nutation matrix Q (therefore no complete GCRS → ITRS transformation yet);
- a bundled/live-updating IERS EOP dataset, TDB high-precision ephemeris model, or automatic IERS leap-second refresh;
- named time-dependent ITRF realization/plate-motion conversion from the WGS 84 ensemble;
- geodetic survey validation, flight qualification, database/cloud persistence, general-purpose configuration repositories, telemetry transports, an interactive mission editor/execution UI, or a dedicated GPU/WebGL 3D engine. The read-only browser viewer is a Canvas 2D orthographic projection of recorded 3D state, not a general scene renderer.

Phases 1–4 are implemented and CI-verified for their documented supported scopes. Phase 5 now includes mission phase/event orchestration, replay provenance/evidence, instantaneous two-body orbital elements and an ideal coplanar circular Hohmann transfer reference calculator in addition to the earlier telemetry/archive and trajectory-analysis increment. The Hohmann calculation is not a propagated trajectory or vehicle-feasibility assessment. Durable storage, higher-fidelity orbital propagation, uncertainty analysis and vehicle-specific mission physics remain future work. Phase 4 includes a 6-DOF reference flight model, analytical point-mass orbit comparison, rigid-body attitude reference cases, and momentum-conserving stage-separation kinematics. See ROADMAP.md for the exact completed scope and limitations.

## Headless mission execution

After creating a schema-version-1 mission JSON document with explicit SI values, epochs, frames, model versions and source references, run:

    npm run simulate -- ./mission.json ./mission-result.json
    npm run inspect-result -- ./mission-result.json

The mission input is limited to 1 MiB. The result is a version-1 `symulator-mission-result` envelope containing the original mission document, integration summary and validated telemetry archive. A canonical-JSON SHA-256 digest detects accidental payload changes; it is not a digital signature, authenticity proof or protection against a party that can rewrite the file and recompute the digest. The file is created through a same-directory temporary file, file synchronization and an atomic hard-link publication that refuses to replace an existing destination; permissions are restricted to the creating user where the filesystem honors POSIX modes. Result files are limited to 256 MiB. `npm run inspect-result` verifies the digest, revalidates the mission configuration and restores the telemetry archive, including simulation/scenario identity, epoch, start/final instants and accepted-step count. Unknown schema versions fail closed; no automatic migration is currently registered. The mission use case records the actual initial state and every accepted Dormand–Prince step endpoint; rejected trials are omitted, and an event-root state replaces the overshooting trial endpoint. Samples are non-uniform and are not dense output or interpolated trajectory points. The mission schema is Earth-only and single-burn. Model source URLs are provenance metadata and are not fetched or authenticated by the runner.

Mission execution remains headless: the browser viewer described below is read-only and does not create, edit, execute, pause or resume a mission. It uses a Canvas 2D orthographic projection of recorded 3D positions and quaternion body axes, not a dedicated GPU/WebGL scene engine. The separate deterministic mission-plan runner supports only in-process phase-boundary pause/resume; the asynchronous six-DOF single-burn application use case still has no pause/resume host or durable solver checkpoint. The file adapter is create-only and local-filesystem oriented; it does not provide updates, database/cloud storage, backups, cross-version migrations or guarantees for filesystems that do not support same-directory hard links and directory synchronization. Use vehicle, engine, gravity and aerodynamic parameters only when their sources and validity are independently established.

## Quick start

Prerequisite: Node.js 22 or newer and npm.

    npm ci
    npm run verify

npm run verify runs strict TypeScript checking, compiles the production package, and executes the complete built-in Node.js suite, including physical-model reference cases. npm test builds the package and runs the tests independently.


## Renderer-neutral visualization data

The `visualization-3d` module exports `projectTelemetryArchive`. It validates/restores a telemetry archive and creates one immutable visualization frame per recorded telemetry frame, with one entity per vehicle snapshot. Positions remain in metres and in their declared reference frame; attitude must be explicitly present and unit-normalized. Simulation time is copied from the source snapshot, and the original telemetry frame is retained for inspection.

The adapter performs no coordinate transform, axis remapping, interpolation or wall-clock animation. It is suitable as a data boundary for a future renderer, but it does not itself render a scene or provide a camera, UI, GPU integration or continuous/dense trajectory output. The accepted solver endpoints remain adaptive, non-uniform samples.


## Local browser mission-result viewer

Build and start the read-only local viewer:

    npm run visualize

Open the printed http://127.0.0.1:4173/ address, then select a result created by npm run simulate. Set PORT to another local port if required. The server binds only to loopback, serves an explicit allow-list of application assets and compiled JavaScript modules, accepts only GET/HEAD, and has no upload or write endpoint.

The browser enforces the 256 MiB result bound and strict UTF-8 decoding, verifies the version-1 canonical-JSON SHA-256 digest with Web Crypto, then calls the same mission/telemetry restoration and pose-projection boundaries used by the package. A failed load leaves the previously displayed result unchanged. The digest detects accidental changes; it is not authentication.

Select a vehicle and an actual archived sample. The Canvas 2D view provides an orthographic projection of the recorded 3D trajectory and body axes derived from the recorded body-to-reference-frame quaternion. For legibility, plotted coordinates are Δr = r(t) − r(t₀) relative to the first recorded sample; axis directions remain aligned with the declared reference frame and positions remain in metres. Missing samples break the polyline. Frame changes are rejected rather than combined. The time slider selects stored samples only: there is no interpolation, extrapolation, physical calculation or wall-clock animation. The telemetry table shows the source frame's recorded SI-labelled channels.

This is a read-only inspection host, not a mission editor, execution controller, general-purpose 3D engine or flight-data validation tool. Automated browser, screenshot, keyboard-only and accessibility-scan acceptance has not yet been established; Phase 6 remains open.


## Local mission configuration storage

A versioned local repository can retain validated mission JSON and support safe compare-and-swap edits without changing the simulation core:

    mkdir -p missions
    npm run mission-config -- create ./missions ./mission.json
    npm run mission-config -- show ./missions mission-application-01
    npm run mission-config -- export ./missions mission-application-01 > ./mission-export.json
    npm run simulate -- ./mission-export.json ./mission-result.json

After editing the exported document, replace it using the current revision printed by show:

    npm run mission-config -- replace ./missions ./mission-edited.json EXPECTED_REVISION

The repository validates mission schema v1, stores the original document in a separate versioned envelope, verifies a canonical-JSON SHA-256 checksum, and publishes create/replace operations atomically. Stale revisions and active/stale writer locks fail closed instead of silently overwriting another edit. A stale lock requires operator inspection before manual removal. Unknown envelope versions are rejected; no migration is implied. Files are limited to 2 MiB and require a host supporting no-follow file opens, hard links, atomic same-directory rename and directory synchronization. SHA-256 detects accidental changes but does not authenticate a writer. This is local mission-configuration storage, not backup, cloud/database storage or an interactive mission editor.


## In-process mission execution sessions

The application API `createMissionExecutionSession` supports explicit simulation-time slices for the asynchronous six-DOF single-burn use case. A host calls `advanceUntil` to commit a slice and pauses between calls by withholding the next request. Resumption continues from the accepted Dormand–Prince checkpoint and appends only new telemetry endpoints. Concurrent advancement is rejected. The session is in-process, single-owner and not interruptible during an active solver slice; it is not a durable process-restart checkpoint or a wall-clock real-time scheduler. The existing `executeMissionConfiguration` remains the one-shot API and uses the same session implementation.

## Engineering acceptance and release gates

All production changes are subject to the [Engineering Acceptance Standard](docs/quality/ENGINEERING-ACCEPTANCE-STANDARD.md). New or materially changed models and critical workflows require an [Engineering Acceptance Record](docs/quality/ACCEPTANCE-RECORD-TEMPLATE.md); every pull request must complete the [PR acceptance checklist](.github/PULL_REQUEST_TEMPLATE.md).

The command \`npm run check:quality-policy\` verifies that the standard, acceptance record template and PR checklist remain present and structurally complete. This structural check does not prove feature correctness or reviewer completion. See the standard for domain-specific tests, evidence states, severity rules and release gates.
