# Flight physics & orbit engineering progress

## 2026-11-23 — deterministic rigid-component mass properties

**Base commit:** `11ae1e5d311eb82de00e822d7b6ae9c9dd9b96c1`  
**Implementation commit:** `bc7c40f407110d47633c81cda8c8df790da9e995`

### Implemented
- Added `computeAggregateMassProperties` to the public `vehicle-models` API.
- Aggregates positive-mass rigid components in one declared body frame.
- Computes the aggregate centre of mass relative to the vehicle reference origin.
- Computes the inertia tensor about the aggregate centre of mass with the parallel-axis theorem, preserving symmetric off-diagonal terms.
- Uses stable component-ID ordering and compensated Float64 summation.
- Rejects duplicate IDs, non-finite arithmetic, non-positive mass, asymmetric tensors, and tensors that fail normalized positive-semidefinite checks for both inertia and the associated second-moment matrix (principal-moment triangle inequalities).
- Added independent closed-form two-component checks, common-translation invariance, input-order invariance, point-mass degeneracy, and invalid-input tests.

### Scope and scientific limits
- The API expects component positions relative to one vehicle body-frame origin and intrinsic tensors about each component's own centre of mass, expressed in those same axes.
- The normalized inertia/second-moment PSD checks use a dimensionless (10^{-12}) Float64 tolerance and enforce principal-moment triangle inequalities; this is not a physical uncertainty estimate.
- This is a rigid-component aggregation primitive only. It does not model propellant fill geometry, slosh, flexible modes, moving-centre-of-mass equations, or exhaust angular-momentum flux.
- The 6-DOF integrator remains configured with constant inertia during a burn. No claim of variable-mass rotational dynamics is made.

### Verification
- Local typecheck/build/tests: not run in this GitHub-API-only execution environment.
- GitHub Actions for implementation commit `bc7c40f407110d47633c81cda8c8df790da9e995`: push run [45139273323](https://github.com/Lukasper42/Symulator/actions/runs/45139273323) succeeded; pull-request run [45139281112](https://github.com/Lukasper42/Symulator/actions/runs/45139281112) succeeded.
- Both workflows ran strict TypeScript checking, production build, and the complete Node suite: **117 passed, 0 failed**.
- Two intermediate commits were rejected by CI (first an unresolved validator rename, then an incomplete source replacement); the implementation was corrected and the final implementation commit above passed both workflows.

## 2026-11-24 — cylindrical propellant mass distribution

**Base commit:** `8214132459dd3c2261221e049182870e0b9106ef`  
**Implementation commit:** `d61f162df567b10bc0175a5884e1ba1798444e37`  
**Validation correction commit:** `92adf2eb2348d82ddfeccf9f2c835ddee405cf22`

### Implemented
- Added `computeCylindricalPropellantMassComponent` to the public `vehicle-models` API, with explicit model version `cylindrical-liquid-column-v1`.
- Converts a caller-supplied dimensionless fill fraction, internal radius/length, uniform propellant density, bottom-centre position and body-frame tank-axis direction into a rigid propellant mass component.
- Normalizes the supplied non-zero axis direction; computes mass from `m = ρ π r² h`, with `h = fillFraction × internalLength`.
- Computes the liquid-column centre of mass and centroidal inertia using the closed-form uniform-cylinder moments `I_parallel = ½mr²` and `I_perpendicular = m(3r²+h²)/12`, then orients the tensor into the declared body axes.
- Returns an explicit zero-mass sample with `component: null` for an empty tank, so the positive-mass aggregation contract is preserved.
- Adds independent analytic cases for half/full fill and an oblique tank axis, empty-state behaviour, aggregation compatibility, immutability, invalid geometry/fill/density/axis and Float64 overflow/underflow.

### Scope and scientific limits
- Model v1 is a static, uniform-density cylindrical-column approximation with a planar free surface normal to the tank axis. It is not a validated liquid free-surface or slosh model.
- Fill fraction is caller-owned; the model does not evolve propellant consumption or infer fill from engine mass flow.
- No acceleration-dependent free-surface orientation, slosh, residual films, ullage, pressurization, baffles, tank deformation, propellant flow or exhaust angular-momentum flux is modeled.
- The returned component can be aggregated with dry structure, engines and payload, but it is not coupled to the six-DOF solver. The solver still uses constant inertia during a burn; no variable-mass rotational-dynamics claim is made.
- No vehicle-specific density or tank data are embedded. Density and geometry are explicit inputs. The analytical reference basis is the closed-form centroidal inertia of a uniform right circular cylinder; the test cases use independently evaluated expected values.

### Verification
- Local typecheck/build/tests: not run in this GitHub-API-only execution environment.
- First CI attempt for implementation commit `d61f162df567b10bc0175a5884e1ba1798444e37` failed in the invalid-input test fixture because it called the SI constructor with `NaN` before reaching the validator. The fixture was corrected to pass raw non-finite boundary values to the validation function.
- Final GitHub Actions CI for correction commit `92adf2eb2348d82ddfeccf9f2c835ddee405cf22`: [run 45347074503](https://github.com/Lukasper42/Symulator/actions/runs/45347074503) — succeeded.
- CI ran strict TypeScript typecheck, production build and the full Node suite: **153 passed, 0 failed**.

### Next logical work
- Define a versioned, deterministic tank fill-state evolution contract from engine mass flow and tank configuration, with explicit time/epoch and depletion behaviour.
- Before 6-DOF integration, derive the moving-centre-of-mass/open-system rotational equations, including exhaust angular-momentum flux and reference-origin transport, then validate them against independent momentum/angular-momentum cases.


## 2026-11-25 — deterministic propellant tank state transition

**Base commit:** `9e707cf474bf144e7f20e3130d6ac84c94df94df`  
**Implementation commit:** `2e5a9fdfd7e8827bdb42c38737a5b28a4e146dea`

### Implemented
- Added `createCylindricalPropellantTankState` and `advanceCylindricalPropellantTankState` to the public `vehicle-models` API.
- Captures immutable tank geometry, model versions, fill fraction, propellant mass and an explicit `TimeInstant`; later calls cannot silently substitute another tank definition.
- Applies the analytical constant-flow inventory law `m1 = m0 - mdot × Δt` for each caller-supplied interval.
- Stops at the analytic depletion instant `t0 + m0/mdot`, returns the empty state at that instant and reports the unconsumed interval to prevent burn propagation beyond depletion.
- Requires matching epoch/time-standard labels, non-negative finite mass flow, monotonic time and mass/fill consistency.
- Rejects Float64 intervals that cannot represent a positive mass decrement or depletion time instead of silently losing propellant.
- Added analytic mass-balance/depletion-time tests, exact-end depletion, zero-flow, empty-state, epoch mismatch, reversed-time, invalid-rate, forged-state and deterministic-repeat tests.

### Scope and scientific limits
- The state transition assumes mass flow is constant over each supplied interval; the caller must split intervals at throttle or engine operating-point changes.
- It consumes an externally evaluated engine mass-flow rate. It does not evaluate an engine map or integrate throttle/transient dynamics.
- Fill fraction is mapped through the existing static uniform-density cylindrical liquid-column model. No slosh, acceleration-dependent free surface, ullage, residual film, fluid flow, or tank deformation is modeled.
- This is mass-inventory bookkeeping only. It does not update the 6-DOF solver, vehicle centre of mass or inertia, and does not include exhaust linear/angular momentum flux or moving-reference-origin transport.
- The independent reference is the exact solution of the constant-flow mass conservation ODE over one interval; no vehicle-specific values or external physical data were introduced.

### Verification
- Local typecheck/build/tests: not run; this execution environment has GitHub API access but no checked-out package runtime.
- GitHub Actions verification on code-complete head `64df01e0e9db421d2109194b1d7505333978922f`:
  - Push CI: [run 45572392287](https://github.com/Lukasper42/Symulator/actions/runs/45572392287) — succeeded.
  - Pull-request CI: [run 45572398091](https://github.com/Lukasper42/Symulator/actions/runs/45572398091) — succeeded.
  - Both ran `npm run verify`: strict TypeScript typecheck, production build and full Node suite — **179 passed, 0 failed**.
- The final progress-record synchronization is documentation-only; no source or test code changed after the verified code-complete head.
- No browser, benchmark, fluid-dynamics, or integrated variable-mass flight validation was run.

### Next logical work
- Derive and independently validate the open-system rigid-body rotational equations for a moving centre of mass, including exhaust angular-momentum flux and reference-origin transport.
- Only after those reference cases pass should time-varying mass properties be considered for 6-DOF integration.


## 2026-11-26 — Serial-stage mass-state integrity validation

### Repository inventory
- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, the serial-stage mass-state implementation/tests, tank-state model, mass-property aggregation, six-DOF model and current PR metadata.
- Pre-change branch head: `57fd627754e2d7843518e05d274af1bf0dd08370`; pre-change `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`.
- PR #1 was open, unmerged and targeted `master`. The remote branch contained no additional commit after the inventory snapshot while the implementation was prepared. GitHub refs cannot expose a local working tree; no claim is made about uncommitted local files.
- The pre-change branch-head PR workflow `45692976938` completed successfully. The repository's current source still documents fixed inertia in 6-DOF; tank inventory and static tank geometry are not coupled to flight propagation.

### Finding and priority
- `validateMassState` checked stage index and individual propellant bounds, but did not enforce serial-stage ordering. A forged state could retain propellant in a jettisoned stage, consume propellant in a future stage, or report a discarded dry mass inconsistent with the configured stages.
- The total-mass query also used nullish zero defaults for missing stage/inventory entries, which could hide a malformed state rather than fail closed.
- Treated as a mass-accounting integrity defect (P0/P1 boundary) and fixed before attempting variable-mass 6-DOF integration.

### Implemented
- Enforced that all stages before `activeStageIndex` have zero propellant and contribute their configured dry mass to `discardedDryMass`.
- Enforced that stages after the active stage retain their configured initial propellant; only the active stage may be consumed.
- Checked `discardedDryMass` against the exact ordered sum of dry masses of previously separated stages.
- Hardened configuration/state boundary checks for null/malformed objects and numeric mass fields; rejected configured total-mass overflow.
- Removed silent zero defaults from attached-stage total-mass and active-stage inventory reads.
- Added five tests for forged prior/future stage inventories, inconsistent discarded mass, valid full two-stage burn/separation progression and malformed boundary objects.
- Updated the architecture and developer contracts. No physical equation or 6-DOF solver behaviour was changed.

### Commits
- Initial implementation commit `ab1fed0bf0c8f120989447d752ee4b76f3d6b5b2` exposed a TypeScript branded-unit accumulator error in CI (`TS2322`); this was corrected in the follow-up.
- Final code/test/documentation commit: `66b9de07c0ee841f27bde090bc4a739ee36d56e9`.
- This progress record is committed in the subsequent documentation-sync commit.

### Verification
- Initial push/PR runs for `ab1fed0` failed at strict typecheck before tests; the CI log identified `rocket-mass-state.ts` accumulator type inference. No test result was claimed for that commit.
- Final push CI: [run 45778745595](https://github.com/Lukasper42/Symulator/actions/runs/45778745595) — succeeded.
- Final pull-request CI: [run 45778754456](https://github.com/Lukasper42/Symulator/actions/runs/45778754456) — succeeded.
- Both final workflows ran `npm run verify`: strict TypeScript typecheck, production build and complete Node.js suite — **185 passed, 0 failed**.
- Local format/typecheck/build/test commands were not run. The package defines no formatter script. No benchmark, browser, flight-reference or 6-DOF variable-mass test was run.

### Sources and scientific scope
- No external physical reference data were needed or introduced: this change hardens the discrete serial-stage inventory contract and does not add a new physical model.
- Tests exercise API transition invariants and the exact configured stage inventory; they do not establish continuous propulsion dynamics or vehicle flight accuracy.
- The 6-DOF solver still uses constant inertia during a burn. No moving-centre-of-mass, exhaust angular-momentum-flux or variable-inertia rotational equation is claimed.

### Next open step
- Derive and independently validate open-system rigid-body rotational equations with moving centre of mass, reference-origin transport and exhaust angular-momentum flux. Only then consider a separately reviewed integration into 6-DOF propagation.


## 2026-11-27 — cylindrical propellant mass-property rates

### Repository inventory
- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, the cylindrical tank geometry/state modules and tests, aggregate mass-property code, six-DOF equations/tests, and current PR #1 metadata.
- Pre-change development-branch head: `b9a22c9233c9cb28a5831398023ea0927e9999d9`; `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`.
- PR #1 was open, unmerged and targeted `master`. The branch was 138 commits ahead and zero behind at inventory time. The most recent changes in other work areas were mission-phase validation and renderer-neutral telemetry projection; no concurrent cylindrical-tank or variable-mass 6-DOF implementation was present in the branch history.
- The current six-DOF solver still declares a constant body-frame inertia tensor for a burn and evaluates `I*omegaDot = M - omega x (I*omega)`. The tank state and static tank geometry were not connected to its rotational equations.
- Pre-change head CI run [45883668757](https://github.com/Lukasper42/Symulator/actions/runs/45883668757) succeeded.

### Implemented
- Added public `evaluateCylindricalPropellantMassPropertyRates(state, massFlowRate)` and the version constant `cylindrical-liquid-column-rate-v1` to `vehicle-models`.
- The API revalidates the captured tank state and evaluates the instantaneous propellant-component derivatives at its exact `TimeInstant` for a non-negative outward mass-flow rate.
- Uses the analytic uniform-cylinder relations `hDot = -mdot/(rho*pi*r^2)`, `fDot = hDot/L`, `rCOM = rBottom + h*axis/2`, `IparallelDot = -mdot*r^2/2`, and `IperpendicularDot = -mdot*(r^2+h^2)/4`; the fixed axis rotates the symmetric inertia derivative into vehicle body axes.
- Returns signed mass rate (negative for outflow), fill-fraction rate, liquid height rate, body-frame liquid-column centre rate, and the nine body-frame centroidal inertia-tensor derivative entries with explicit SI units in the API contract.
- Rejects negative/non-finite rates, positive outflow from an empty tank, inconsistent/forged tank states and derivative values below representable Float64 resolution. Zero flow returns exact zero derivatives.
- Added six tests for axial closed-form values, oblique-axis tensor orientation, zero/empty-tank behavior, invalid/forged inputs, a short finite-difference comparison against independently re-evaluated tank states, and Float64 underflow rejection.
- Updated `ARCHITECTURE.md` and `DEVELOPMENT.md`. The six-DOF solver and its constant-inertia contract were not changed.

### Commit
- Implementation, tests and API documentation: `8bcd7e569cd56bfae0c277b04ae5833c8ca6b212`.

### Verification
- Local typecheck/build/tests: not run; this execution environment accesses the repository through GitHub APIs and has no checked-out package runtime.
- Push CI: [run 45957102358](https://github.com/Lukasper42/Symulator/actions/runs/45957102358) — succeeded.
- Pull-request CI: [run 45957106524](https://github.com/Lukasper42/Symulator/actions/runs/45957106524) — succeeded.
- Both workflows ran `npm run verify`: strict TypeScript typecheck, production build and complete Node.js suite — **200 passed, 0 failed**.
- No separate formatter script is defined. No browser, benchmark, fluid-dynamics, flight-reference or variable-mass six-DOF test was run.

### Sources and scientific scope
- No vehicle-specific parameters or external reference data were introduced. The derivative follows analytically from the already-versioned uniform-density cylindrical liquid-column model and its closed-form centroidal inertia equations.
- The result is only the propellant component's instantaneous derivative under fixed tank geometry/axis, uniform density, planar free surface normal to the axis and locally supplied mass flow. It does not model slosh, acceleration-dependent free-surface motion, fluid flow, residual films, ullage or tank deformation.
- It is not the aggregate vehicle `dot(I)` or centre-of-mass rate and does not provide moving-reference-origin transport, exhaust angular-momentum flux, or a complete open-system Euler equation. The six-DOF solver remains constant-inertia; no variable-mass rotational propagation is claimed.

### Next open step
- Derive the aggregate vehicle mass-property rates from the dry structure plus moving propellant component, including total-centre transport and the derivative of inertia about the instantaneous vehicle centre of mass.
- Separately derive and validate the open-system angular-momentum balance, including the selected nozzle/exhaust control-surface convention and angular-momentum flux. Validate torque-free and controlled cases against independent momentum/angular-momentum balances before any six-DOF integration change.
