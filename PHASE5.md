# Phase 5 — Mission sequencing and orbital analysis

The first increment already provides immutable in-memory telemetry archives, validation, restore/replay, trajectory summaries and sampled trajectory comparison. This increment builds on those public APIs without replacing them.

## Mission phases

A mission plan contains an explicit runtime run request, versioned mission identity, solver settings, data-source provenance and ordered phases. Supported phase kinds describe prelaunch, powered flight, coast, stage separation, payload, recovery and custom workflow intervals. Each phase has a positive elapsed SI-second duration and may declare events to be scheduled at its end boundary. Phase durations must cover the full run interval; the final duration is normalized only within a strict Float64 summation tolerance.

Boundary events are scheduled before the corresponding advance. The deterministic runtime dispatches registered handlers at the exact time in dependency order. The runner captures the initial snapshot and every successfully committed phase snapshot. A failed handler/advance identifies the phase and event and retains the last committed state.

Phase names do not implement flight physics. They do not automatically alter propellant, perform engine cutoff, stage mass transitions, contact/separation dynamics, GNC, payload deployment or recovery. Those behaviors must be supplied as separately verified domain models and registered event handlers.

## Replay provenance

A replay manifest binds mission/version, scenario/run identity, end instant, phase/event schedule, solver settings, deterministic kernel version, model execution order/versions, and external dataset IDs, versions, URIs and optional checksums.

Canonical JSON removes object-key-order differences while preserving array order. FNV-1a 64-bit is a stable non-cryptographic fingerprint for change detection only; it is not a digital signature, authentication mechanism or collision-resistant digest. Replay evidence records each committed snapshot's fingerprint plus an aggregate output fingerprint. Comparing repeated runs therefore tests equality for the included manifest and snapshot values, not scientific correctness or purity of model code.

## Osculating two-body elements

The orbital-mechanics module derives instantaneous two-body elements from Cartesian state relative to a named primary and a matching gravitational parameter. It returns specific energy/angular momentum, eccentricity, semi-latus rectum, semimajor axis, periapsis/apoapsis, inclination and applicable classical angles. Elliptic, parabolic and hyperbolic states are distinguished. Circular/equatorial undefined angles are null; radial/near-radial inputs are rejected because no stable orbital plane exists.

This is not orbit propagation. The input must already use a suitable inertial frame; the calculation does not transform frames, include perturbations, perform orbit transfer design or propagate covariance.

## Remaining work

Durable telemetry storage, verified dense-output resampling, higher-fidelity perturbation models, covariance/sensitivity analysis and cross-tool validation against authoritative data remain future work. The existing recorder is in-memory and trajectory comparison is piecewise-linear diagnostic interpolation.
