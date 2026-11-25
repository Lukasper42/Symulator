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
