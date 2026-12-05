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


## 2026-11-28 — aggregate vehicle mass-property rates

### Repository inventory and selected work
- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, the vehicle mass-property aggregator, cylindrical tank geometry/state/rate model, mathematical tensor/vector contracts, and their tests.
- Inventory head: `34c1d6f75e20ce03c2ffd730e02637e817b44302`; `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`. PR #1 was open, unmerged and targeted `master`; the branch was 147 commits ahead and zero behind.
- The intervening branch work included mission-plan validation, the analytical circular Hohmann reference calculator, and local mission-result persistence. No concurrent aggregate mass-property-rate implementation was present.
- The preceding cylindrical-tank API supplied only propellant-component `massRate`, `centerOfMassRateBody` and intrinsic `inertiaTensorRateBody`. The static aggregator supplied aggregate mass, centre and inertia, but no derivatives. The six-DOF solver still uses constant inertia during each burn.
- Selected one vertical step: derive aggregate centre velocity and inertia-tensor derivative from rigid-component states/rates, without changing flight propagation.

### Implemented
- Added public `evaluateAggregateMassPropertyRates(components, bodyFrame, at)`, model version `aggregate-mass-property-rates-v1`, plus `MassPropertyRateComponent` and `AggregateMassPropertyRates`.
- Each component supplies a signed mass rate (kg/s), centre velocity (m/s), and symmetric intrinsic inertia derivative (kg·m²/s), in addition to the existing positive mass, body-frame centre and intrinsic inertia.
- The API requires a non-empty `ReferenceFrameId` and valid explicit `TimeInstant`. The caller must ensure every component state/rate is simultaneous at that instant and expressed in the same fixed body axes and origin.
- Differentiated the mass-weighted centre definition:
  `RDot = [sum(mDot_i r_i + m_i rDot_i) - MDot R] / M`.
- Differentiated the parallel-axis aggregation about the instantaneous aggregate centre:
  `IDot = sum(JDot_i + mDot_i P(d_i) + m_i PDot(d_i))`,
  where `P(d) = |d|² 1 - d dᵀ`, `PDot(d) = 2(d·dDot)1 - dDot dᵀ - d dDotᵀ`, and `dDot_i = rDot_i - RDot`.
- Preserved deterministic component-ID ordering and compensated Float64 summation. Existing static inertia physical-realizability checks remain in force; derivative tensors are required to be finite and symmetric, not positive semidefinite.
- Moved the generic `InertiaTensorRate` type into the vehicle contracts and retained its existing tank-state export path.
- Added five tests covering a closed-form two-component mass-loss/moving-centre case, exact zero rates, signed mass loading, input-order and common-translation invariance, malformed inputs, the first-moment derivative invariant, and finite-difference comparison against recomputed aggregate properties.
- Updated `ARCHITECTURE.md`, `DEVELOPMENT.md` and the cross-phase vehicle mass-property statement in `ROADMAP.md`. `README.md` was left unchanged because variable-mass six-DOF inertia remains unimplemented.

### Commits
- Initial implementation commit: `5178ee912c70797c01d457a35af2263b45f97816`.
- That commit's CI exposed a test-fixture error: the helper's default zero position-rate was an object although the fixture constructor indexed it as a three-element array. Four tests failed at fixture construction; the production typecheck/build stages completed. No result from that commit is treated as passing.
- Corrected test-fixture commit and final code/documentation head: `a84dbe657739b8738bd05f00269c3d8fb8b4e80d`. The correction changes only the test fixture default.

### Verification
- Initial push CI: [run 46120705959](https://github.com/Lukasper42/Symulator/actions/runs/46120705959) — failed in four new tests due to the fixture default described above.
- Initial pull-request CI: [run 46120710263](https://github.com/Lukasper42/Symulator/actions/runs/46120710263) — same fixture failure.
- Final push CI: [run 46120820107](https://github.com/Lukasper42/Symulator/actions/runs/46120820107) — succeeded.
- Final pull-request CI: [run 46120823182](https://github.com/Lukasper42/Symulator/actions/runs/46120823182) — succeeded.
- Both final workflows executed `npm run verify`: strict TypeScript typecheck, production build and complete Node.js suite — **219 passed, 0 failed**.
- Local typecheck/build/tests were not run; this execution used GitHub repository/Actions APIs and had no checked-out package runtime. No formatter script is defined. No browser, benchmark, fluid-dynamics, flight-reference or integrated variable-mass 6-DOF test was run.

### Sources and scientific scope
- No external vehicle data, fitted coefficients, empirical accuracy claims or physical reference values were introduced.
- The equations are direct time derivatives of the centre-of-mass definition and parallel-axis theorem. The tests include an independently evaluated two-component closed-form case, common-translation/input-order invariants, the differentiated first-moment identity, and a finite-difference recomputation.
- The API computes derivatives in fixed body axes only. It cannot verify that caller-supplied component samples share the supplied instant/frame, and it does not transform derivatives into inertial axes.
- It does not provide exhaust linear/angular momentum flux, moving-origin open-system momentum transport, propellant slosh, a complete Euler equation or six-DOF integration. No variable-mass flight-dynamics claim is made.

### Next open step
- Derive the open-system angular-momentum balance for a clearly defined vehicle control volume and nozzle/exhaust control surface, including exhaust angular-momentum flux and the chosen reference-origin transport convention.
- Validate torque-free and controlled cases against independent angular-momentum balances before considering any six-DOF integration. Keep the current constant-inertia solver contract unchanged until those derivations and tests are complete.


## 2026-11-29 — point-stream exhaust angular-momentum flux

**Base commit:** `5172c00d2bce0de7033f3f6e2f5b8350b330c0ee`  
**Final code commit:** `e0f7c981f1c3aaf4834884803fe4e6b8601c3782`

### Repository inventory and priority
- Re-read ROADMAP.md, ARCHITECTURE.md, DEVELOPMENT.md, README.md, the aggregate mass-property rate implementation/tests, the cylindrical tank rate model, the rocket-engine contract, the six-DOF rotational equations, and PR #1 metadata.
- Pre-change branch head was `5172c00d2bce0de7033f3f6e2f5b8350b330c0ee`; PR #1 was open, unmerged, and targeted master. Master remained `12893ca8eef75056cf63b2ccb81a82dfe534f231`.
- The current six-DOF model still uses a constant body-frame inertia tensor per burn. Aggregate mass-property rates existed but were not coupled to flight propagation and did not calculate exhaust angular-momentum flux.
- The branch tree had no existing point-stream exhaust-flux module or equivalent public API. The next bounded dependency was therefore a single-outlet flux evaluator, not an open-system Euler equation or a six-DOF change.
- GitHub repository/Actions APIs were used; no local checkout or local working-tree status was available. No claim is made about uncommitted local files.

### Implemented
- Added `evaluatePointStreamExhaustAngularMomentumFlux` to the public `vehicle-models` API, model version `point-stream-exhaust-angular-momentum-flux-v1`.
- The request requires `AggregateMassPropertyRates`, the exact matching body-frame ID and TimeInstant, body angular velocity, nozzle-exit centroid position/rate relative to the same fixed body datum, exhaust-centroid velocity relative to the nozzle, and a non-negative outward mass-flow rate.
- With `r = p_exit - R` and `rDot = pDot_exit - RDot`, the exhaust-centroid velocity relative to the instantaneous vehicle centre is `v_rel,O = omega x r + rDot + u_exit/nozzle`. The one-dimensional outlet flux is `Phi_H,out = mdot_out * (r x v_rel,O)`.
- The explicit `rDot` term preserves the motion of the aggregate centre relative to the structural body datum; the `omega x r` term accounts for body rotation. A fixed nozzle must explicitly supply zero nozzle-centroid rate; a moving/gimballed exit must supply its actual rate.
- The API returns the outward flux vector in N·m, the nozzle position relative to the aggregate centre, and the resulting exhaust-centroid velocity relative to that centre. It does not label the flux as an external torque.
- Added six tests for a closed-form off-axis outlet, body rotation plus moving-centre transport, zero-flow and radial zero-flux cases, common-datum translation invariance, frame/time/input rejection, and cross-product/mass-flow overflow.
- Updated ARCHITECTURE.md and DEVELOPMENT.md with equations and integration boundaries. Updated README.md to list the bounded evaluator and distinguish it from the still-unimplemented distributed flow and six-DOF coupling. ROADMAP.md was not changed; the documented Phase 4 constant-inertia solver scope remains accurate.

### Commits and CI corrections
- Initial implementation commit: `9ee06526bfd56983eacd7280f89815480330875f`. Its CI exposed that the shared cross-product API returns a Result; the first implementation treated it as a vector. Both workflows failed at strict TypeScript checking.
- Error propagation was corrected in `213bb19ef9556685a8d1af612d78da7c63718bff`. CI then reached tests and exposed signed-zero expectations and an overflow fixture that overflowed the cross product earlier than intended.
- Test corrections were committed in `8d1104dd1e63f6c57295aac40dab0c15043d3c29` and `e0f7c981f1c3aaf4834884803fe4e6b8601c3782`.
- Final push CI: [run 46240371732](https://github.com/Lukasper42/Symulator/actions/runs/46240371732) — succeeded.
- Final pull-request CI: [run 46240375074](https://github.com/Lukasper42/Symulator/actions/runs/46240375074) — succeeded.
- Both final workflows executed `npm run verify`: strict TypeScript typecheck, production build and complete Node.js suite — **242 passed, 0 failed**.
- Local typecheck/build/tests were not run; this execution used GitHub APIs and did not have a checked-out package runtime. No formatter script is defined. No browser, benchmark, CFD/nozzle-profile, flight-reference, or integrated variable-mass 6-DOF test was run.

### Sources and scientific scope
- Frank M. White, *Fluid Mechanics*, 4th ed., Section 3.5, Eqs. 3.51–3.56, pp. 158–159: angular momentum per unit mass is `r x V`; the one-dimensional control-surface flux is the outlet sum `(r x V)_out mdot_out` minus corresponding inlet terms. Source copy consulted: https://hydraulics.unibs.it/hydraulics/wp-content/uploads/2013/09/White_-_Fluid_mechanics%2C_4th_edition.pdf
- The implementation is a single point stream at the mass-flow centroid. It does not integrate a finite exit-plane velocity/density profile, swirl, pressure moments, inlet streams, internal propellant/nozzle angular momentum, or the acceleration and transport terms for a translating/rotating control volume.
- The evaluator returns only the flux. It is not a complete open-system Euler equation, physical external torque, jet-damping model, or six-DOF rotational derivative. No vehicle-specific exhaust-flow accuracy is claimed.
- The six-DOF solver remains unchanged and continues to use constant inertia during each burn.

### Next open step
- Derive the complete angular-momentum balance for the chosen translating/rotating vehicle control volume, including origin-acceleration/transport terms and angular momentum stored in moving propellant and nozzle flow.
- Extend from the point-stream approximation only when a defensible exit-plane distribution is available; then validate torque-free and known-moment cases against independent angular-momentum conservation references.
- Keep the current six-DOF constant-inertia contract unchanged until those derivations and tests pass.


## 2026-11-30 — single-outlet rocket open-system angular-momentum balance

**Base commit:** `5ba38ceaa4e1437a159de5716fbb4dd8840b2db1`  
**Implementation commit:** `8433f358d492b8d4f1a03668fe70d9c5b82ce491`

### Repository inventory and selected work
- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, the aggregate mass-property/rate implementation, cylindrical tank state/rate model, point-stream exhaust-flux implementation, six-DOF rotational equations, public exports and the related tests.
- The remote branch head before this change was `5ba38ceaa4e1437a159de5716fbb4dd8840b2db1`; `master` remained `12893ca8eef75056cf63b2ccb81a82dfe534f231`. PR #1 was open, unmerged and targeted `master`.
- Comparing the 11 commits since the prior point-stream-flux implementation found mission/application, documentation and session-restart work, but no open-system angular-momentum balance implementation. The remote branch search returned only `feat/phase-1-deterministic-kernel`; no competing implementation branch was found.
- The current six-DOF solver still uses a constant body-frame inertia tensor per burn. The tank model supplies mass-property rates but no internal relative angular momentum or its derivative. No safe direct coupling was available.
- The GitHub API exposes repository state but not an uncommitted local working tree; no claim is made about local uncommitted files. The work remained on the existing PR branch; `master` was not modified.
- Selected one vertical step: implement a bounded, instantaneous, one-outlet open-system angular-momentum balance about the instantaneous centre of mass, without changing six-DOF propagation.

### Implemented
- Added public `evaluateRocketOpenSystemAngularMomentumBalance`, model version `rocket-open-system-angular-momentum-balance-v1`, exported from `vehicle-models`.
- The request composes the existing `PointStreamExhaustAngularMomentumFluxRequest` with a time-tagged/versioned `InternalAngularMomentumSample`, a time-tagged/versioned `BodyMomentSample`, and an explicit dimensionless relative determinant tolerance.
- The stored angular momentum is `H_C = I_C omega + H_internal`, where `H_internal` is angular momentum relative to rigid-body co-rotation. Its supplied rate is the derivative of its body-axis components.
- The implemented balance is `M_C = I_C alpha + dot(I_C) omega + dot(H_internal) + omega x H_C + Phi_H,out`. The evaluator solves for body-axis angular acceleration and returns the angular-momentum, gyroscopic, inertia-rate, internal-rate, exhaust-flux and effective-moment terms separately.
- The origin is fixed by contract at the instantaneous centre of mass. The translating-origin acceleration term cancels because the first mass moment about that centre is zero. Moving-centre outlet kinematics are carried by the existing `rDot = pDot_exit - RDot` term; rotating-basis transport is `omega x H_C`.
- Public inputs are checked for exact frame/epoch/time-standard/instant agreement, source identity/version, finite vectors, symmetric positive-definite inertia, symmetric finite inertia rate, and an explicit inversion threshold. Added SI brands for angular momentum (kg·m²/s) and angular acceleration (rad/s²).
- Added six tests for spherical-inertia response, torque-free asymmetric-body angular-momentum conservation, a combined variable-inertia/internal-momentum/point-outlet case, frame/time mismatches, invalid inertia/tolerance and deterministic immutable output.
- Updated `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md` and `ROADMAP.md` to define the supported balance and preserve the explicit no-six-DOF-coupling limitation. The existing six-DOF solver was not changed.

### Verification
- Local typecheck/build/tests: not run; this execution used GitHub repository and Actions APIs and had no checked-out package runtime. The local working tree and local formatter/browser tooling were therefore not inspected or executed. No formatter script is defined in `package.json`.
- Push CI for implementation commit `8433f358d492b8d4f1a03668fe70d9c5b82ce491`: [run 46390759003](https://github.com/Lukasper42/Symulator/actions/runs/46390759003) — succeeded.
- Pull-request CI for the same commit: [run 46390770570](https://github.com/Lukasper42/Symulator/actions/runs/46390770570) — succeeded.
- Both workflows executed `npm run verify`: strict TypeScript typecheck, production build and complete Node.js suite — **262 passed, 0 failed**. The push job steps show checkout, Node setup, locked dependency installation and the verification command all completed successfully.
- No browser, benchmark, CFD/nozzle-profile, flight-reference-data, or integrated variable-mass six-DOF test was run.

### Sources and scientific scope
- Frank M. White, *Fluid Mechanics*, 4th ed., §3.5, Eqs. 3.55–3.60: angular momentum and the control-volume transport/flux relation. Source copy: https://hydraulics.unibs.it/hydraulics/wp-content/uploads/2013/09/White_-_Fluid_mechanics%2C_4th_edition.pdf
- Penn State ME 320, *Angular Momentum Control Volume Analysis*, Eq. 6-47: moving control-surface relative velocity and angular-momentum flux. https://www.me.psu.edu/cimbala/me320web_Fall_2012/pdf/Angular_momentum_CV_analysis.pdf
- Aykut C. Satici, *Kinematics and Machine Dynamics*, Fall 2020, Chapter 10, §10.2, pp. 65–67: angular momentum about the mass centre and rotating-basis transport derivative. https://symplectomorphism.github.io/teaching/ug_courses/kinematics/chapter10.html
- No vehicle-specific parameters, empirical coefficients or fitted flow data were introduced. The independent checks are analytical rigid-body and explicitly constructed point-stream balance cases; they verify the equation implementation, not a physical vehicle.
- The API supports one outgoing point stream and a centre-of-mass origin. It does not provide inlet/multiple-outlet terms, finite exit-plane integration, swirl, pressure moments, slosh, a non-CM origin correction or an internal propellant angular-momentum model. The cylindrical tank model does not yet provide `H_internal` or `dot(H_internal)`.
- The external moment and internal angular momentum are caller-supplied model outputs. The determinant tolerance is a singularity guard, not an uncertainty or condition-number guarantee. The result is not vehicle-specific validation, a flight model qualification or a six-DOF integration.

### Next open step
- Define and validate a source model for the internal angular momentum and its body-axis rate for moving propellant in the selected tank model. Do not substitute zero for this term unless rigid co-rotation is justified by the model.
- Then validate a coupled torque-free and known-moment variable-mass case against independent angular-momentum conservation, including the chosen outlet/control-surface convention, before any six-DOF integration change.
- Extend to distributed or multiple outlet streams only with defensible exit-plane distributions and explicit inlet/outlet provenance.


## 2026-12-01 — internal propellant angular momentum source: model-entry blocker

**Base commit:** `1cb97f63802fad2e5f94627fa42daf8851fe6d11`  
**Branch:** `feat/phase-1-deterministic-kernel`  
**PR:** #1 remains open, unmerged, and targeted at `master`.  
**Scope:** one vertical step — determine whether the existing cylindrical-tank model can produce the `InternalAngularMomentumSample` required by the single-outlet open-system balance without inventing fluid kinematics.

### Repository inventory and priority

- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `src/vehicle-models/cylindrical-propellant-tank.ts`, `cylindrical-propellant-tank-state.ts`, `mass-properties.ts`, `exhaust-angular-momentum-flux.ts`, `open-system-angular-momentum-balance.ts`, `src/physics-models/rocket-engine.ts`, `src/flight-dynamics/six-dof-rocket-flight.ts`, and the corresponding tank/rate/open-system tests.
- Remote branch head at inventory: `1cb97f63802fad2e5f94627fa42daf8851fe6d11`; `master` remained `12893ca8eef75056cf63b2ccb81a82dfe534f231`. PR #1 was open and unmerged. The PR metadata reported 182 commits ahead and zero behind at this inventory point.
- Branch search returned only `feat/phase-1-deterministic-kernel`. Recent commits after the open-system balance added quality policy and a read-only mission-result viewer; no competing internal-propellant angular-momentum provider or tank-flow state was present in the branch tree.
- The latest pre-change push and pull-request CI runs were both successful: [push run 46501598208](https://github.com/Lukasper42/Symulator/actions/runs/46501598208) and [PR run 46501615021](https://github.com/Lukasper42/Symulator/actions/runs/46501615021). Both executed `npm run verify`: quality-policy check, strict TypeScript typecheck, production build and Node suite (**279 passed, 0 failed**).
- Repository/Actions APIs were used. A local checkout and uncommitted local working-tree changes were not observable; no claim is made about them.

### Finding

- `cylindrical-liquid-column-v1` is a static, uniform-density liquid-column geometry model. It defines mass, centroid and centroidal inertia for a planar free surface normal to the tank axis. Its source documentation explicitly excludes flow, slosh and acceleration-dependent free-surface motion.
- `cylindrical-propellant-tank-state-v1` advances only fill fraction and mass under an externally supplied piecewise-constant mass-flow rate. Its derivative API supplies `massRate`, `centerOfMassRateBody` and `inertiaTensorRateBody`; it has no fluid velocity field, relative-flow state or angular-momentum state. The tank state also does not retain a `ReferenceFrameId`.
- `evaluateRocketEngine` is a one-dimensional ideal fixed-nozzle operating-point model. It returns thrust and mass flow from fixed exhaust velocity, exit area and exit pressure. It has no feed-line, chamber or nozzle internal fluid inventory/velocity state.
- `evaluatePointStreamExhaustAngularMomentumFlux` places the single outgoing stream at the nozzle exit. The open-system balance requires a separately supplied, time-tagged `InternalAngularMomentumSample`; the balance correctly does not infer that sample from mass-property rates.
- `simulateSixDofRocketFlight` still declares a constant body-frame inertia tensor during a burn and evaluates `I * omegaDot = M - omega x (I * omega)`. Propellant mass flow changes the scalar mass state but is not coupled to variable inertia or the open-system balance.

### Blocker — no physically justified internal-flow state

The required source quantity is angular momentum relative to rigid-body co-rotation, not the propellant's rigid-body contribution already represented by the aggregate inertia:

`H_internal^B = integral_V rho * (r x u_rel) dV`

and the source must provide its body-component time derivative at the same explicit instant, epoch, time standard and body frame.

A zero sample would assert `u_rel = 0` throughout the retained propellant/control volume (rigid co-rotation with no internal circulation or slosh). That is not established by the current geometric tank model during non-zero outflow, and it does not resolve the missing fluid storage/transport between the tank and the existing nozzle-exit control surface. A non-zero sample cannot be calculated from mass, centroid, inertia and their first derivatives alone: those quantities do not determine the internal velocity field.

Therefore no provider, zero-default, six-DOF coupling or variable-inertia rotational change was implemented. Doing so now would silently select a control-volume boundary and fluid-motion model that the public contracts do not define.

### Exact prerequisites for the next implementation

1. **Control-volume boundary:** explicitly choose whether the vehicle control volume ends at the tank outlet or at the nozzle exit. If it ends at the nozzle exit, account for retained/feed-line/chamber/nozzle fluid and all relevant inlet/outlet boundary terms. If it ends at the tank outlet, make the outlet kinematics and the excluded engine/nozzle reaction convention consistent with that boundary.
2. **Internal-flow model:** supply a validated distributed velocity/density field or a declared reduced-order state for retained liquid and any included feed/chamber/nozzle volume. State the no-slosh/free-surface and flow assumptions; do not infer them from the static cylinder geometry.
3. **Kinematic contract:** bind the source to an explicit `ReferenceFrameId` and exact `TimeInstant`; derive both `H_internal` and its body-axis derivative under the selected moving-centre and rotating-body convention.
4. **Independent verification:** test zero-flow co-rotation only as a declared limiting case, then compare non-zero-flow torque-free and known-moment cases against independent angular-momentum conservation/control-volume balances before any six-DOF integration change.

### Verification and scientific scope

- No production code or test was changed because the missing input is a physical state/model, not a numerical implementation detail.
- Local format, typecheck, build and test commands were not run; no local checkout/runtime was available. `package.json` defines no formatter script.
- The successful CI evidence above is for the pre-change head, not this blocker-documentation commit. This documentation-only change does not claim a new physical-model verification result.
- No vehicle-specific parameters, empirical coefficients or reference values were introduced. Existing control-volume references retained from the preceding balance work are Frank M. White, *Fluid Mechanics*, 4th ed., §3.5, Eqs. 3.55–3.60 (https://hydraulics.unibs.it/hydraulics/wp-content/uploads/2013/09/White_-_Fluid_mechanics%2C_4th_edition.pdf) and Penn State ME 320, *Angular Momentum Control Volume Analysis*, Eq. 6-47 (https://www.me.psu.edu/cimbala/me320web_Fall_2012/pdf/Angular_momentum_CV_analysis.pdf). They support the control-volume accounting form, not a tank/nozzle velocity field for this vehicle.

### Next open step

Resolve the control-volume boundary and obtain the corresponding internal-flow state/assumptions. Only then implement a versioned tank/feed/nozzle internal-angular-momentum provider and independently validate its value and body-axis derivative. Keep the existing constant-inertia six-DOF solver unchanged until those entry criteria are met.


## 2026-12-02 — axisymmetric tank / axial-outlet angular-momentum reference

**Base commit:** e7d9d38ea4bd1f582f90270421916464c4928d29  
**Branch:** feat/phase-1-deterministic-kernel  
**PR:** #1 remains open and unmerged, based on master at 12893ca8eef75056cf63b2ccb81a82dfe534f231.  
**Scope:** one vertical step — independently verify the open-system balance in an explicitly bounded axisymmetric cylindrical-tank / axial-point-outlet limit. This is a verification improvement, not a production flow model.

### Repository inventory and priority

- Re-read ROADMAP.md, ARCHITECTURE.md, DEVELOPMENT.md, README.md, the latest docs/agent-reviews/grok research report, src/vehicle-models/cylindrical-propellant-tank.ts, cylindrical-propellant-tank-state.ts, mass-properties.ts, exhaust-angular-momentum-flux.ts, open-system-angular-momentum-balance.ts, and the corresponding public-contract tests.
- The live branch head at inventory was e7d9d38ea4bd1f582f90270421916464c4928d29; the branch search returned only feat/phase-1-deterministic-kernel. The new G1 report commit e7d9d38 is a documentation-only research input; its report header records c5ea046 as the head at the time of that investigation. The live head was re-read independently.
- PR #1 was open and unmerged. The latest pre-change push and PR Actions runs were both successful: https://github.com/Lukasper42/Symulator/actions/runs/46832769010 and https://github.com/Lukasper42/Symulator/actions/runs/46832775662. The push job reported successful acceptance-policy, strict TypeScript, production build, Node tests and real Chromium browser acceptance steps. This evidence is for the pre-change head only.
- The target reference test and this progress file had no competing changes at the inventory head. A local checkout or local uncommitted working tree was not observable.

### Technical design and independent derivation

- The reference configuration uses a uniform cylindrical liquid column aligned with body +z, with its outlet on the tank axis at the bottom face. A spherical dry component is placed on the same axis so the aggregate centre and its instantaneous rate are both zero at the reference instant.
- The internal-flow sample is explicitly a test-only axisymmetric, no-swirl limit. Nanjangud & Eke (2018), Eqs. 1–12 and discussion around Eqs. 24–26, derive the angular-momentum control-volume form and explain the axisymmetric internal-flow reduction. This supports the zero relative-flow angular-momentum sample only for this declared limiting case; it does not supply a general tank/feed/nozzle flow field.
- For r = -h e_z, omega = omega_x e_x, and axial outflow parallel to e_z, the direct r x u term vanishes while the body-rotation term gives Phi_H,out,x = mdot_out h^2 omega_x. The expected angular acceleration is evaluated independently as alpha_x = -(I_dot_xx omega_x + Phi_H,out,x) / I_xx for zero non-flux external moment and zero internal relative-flow momentum.
- The scalar I_xx oracle includes liquid centroidal inertia and both dry/liquid parallel-axis terms. Its derivative is independently expanded into intrinsic-inertia, changing-mass-offset and moving-offset contributions. A short forward state advance plus a fresh aggregate-mass-property recomputation provides an additional finite-difference check of I_dot_xx.
- Existing reference tests already cover recovery of the torque-free asymmetric rigid-body Euler limit when mass flow and internal angular momentum are zero. The new case targets the missing non-zero-flow jet-damping plus I_dot limit.

### Changes

- Added one executable reference case to tests/verification/rocket-open-system-angular-momentum-balance-reference.test.mjs.
- No production API, six-DOF equation, tank-flow model or roadmap completion state was changed. The test supplies its limiting internal-angular-momentum sample explicitly and does not infer it from tank mass-property rates.

### Verification

- Local format, typecheck, build and test commands were not run; no local checkout/runtime was available. package.json has no dedicated formatter script.
- Pre-change CI evidence is listed above. CI for the commit containing this reference test must be checked after the branch update; no post-change result is claimed in this entry at authoring time.
- Not run: a physical vehicle comparison, feed/chamber/nozzle flow validation, six-DOF coupling, performance benchmark or flight/qualification assessment.

### Sources and limits

- A. Nanjangud and F. O. Eke, “Angular momentum of free variable mass systems is partially conserved,” Aerospace Science and Technology (2018), DOI 10.1016/j.ast.2018.03.003; accepted manuscript: https://qmro.qmul.ac.uk/xmlui/bitstream/123456789/64182/2/Nanjangud%20Angular%20momentum%20of%20free%202018%20Accepted.pdf. Equations 1–12 provide the moving-control-volume angular-momentum derivation; the discussion around equations 24–26 states the axisymmetric internal-flow simplification.
- The point-outlet flux and aggregate mass-property derivative remain the existing versioned production functions; this test independently checks their combined scalar limit, not the physical validity of an arbitrary exhaust profile.
- The reference excludes engine thrust reaction, nozzle pressure traction, finite exit profiles, feed-line/chamber/nozzle fluid inventory, swirl, slosh, off-axis flow and misalignment. It does not close the general internal-flow blocker and must not be interpreted as a six-DOF variable-mass validation.

### Next open step

Define and independently validate a versioned internal-flow source for the selected control-volume boundary, including the retained fluid velocity field and any included feed/chamber/nozzle inventory. Keep the existing constant-inertia six-DOF solver unchanged until that source, moving-CoM moment arms and coupled regression cases are verified.


## 2026-12-02 — current-head audit and open-system coupling gate

**Inventory head:** `e39c4eeb564861e2def8890538e29596067ad0c1`  
**Branch:** `feat/phase-1-deterministic-kernel`  
**PR:** [#1](https://github.com/Lukasper42/Symulator/pull/1) remains open and unmerged, targeting `master`.  
**Scope:** decide whether the variable-mass rotational-dynamics gap can advance from the bounded reference case to production six-DOF coupling.

### Live repository state

- Re-fetched the branch ref and PR metadata for this run. The branch head is `e39c4eeb564861e2def8890538e29596067ad0c1`; PR #1 points to the same head and remains open/unmerged.
- The latest commit adds an executable axisymmetric cylindrical-tank / axial-point-outlet jet-damping reference to `tests/verification/rocket-open-system-angular-momentum-balance-reference.test.mjs`, together with this progress history. It does not change production equations or add an internal-flow provider.
- The remote branch listing contains only `master` and `feat/phase-1-deterministic-kernel`; the open-PR search returns only PR #1. No separate remote branch or open PR for this model work is visible. Other agents' local, unpushed work cannot be inspected from GitHub.
- The current `SixDofRocketFlightConfiguration` still declares a constant body-frame inertia tensor for each burn. Its 14-state vector contains propellant mass but no internal-flow state. Engine and aerodynamic application points are currently specified relative to the centre of mass.
- The public `vehicle-models` APIs can evaluate cylindrical-liquid-column mass-property rates, aggregate (M, R, I) and their first derivatives, point-stream outlet flux, and a one-instant open-system balance. The balance explicitly requires a separately supplied, versioned `InternalAngularMomentumSample` and `ExternalMomentSample` at the same body frame and exact instant. Tank fill/mass geometry does not provide the retained-fluid velocity field.

### Priority decision and technical blocker

The latest axisymmetric test is a useful independent limiting-case check: for the declared symmetric, no-swirl internal-flow assumption it supplies zero relative-flow internal angular momentum and verifies the non-zero point-outlet jet-damping flux together with the changing aggregate inertia. It is intentionally test-only. It does not validate a general tank/feed/nozzle flow model.

A production six-DOF coupling is therefore still blocked. A non-zero internal angular momentum and its body-axis derivative cannot be derived from total mass, centre of mass, inertia tensor, and their first derivatives alone; those moments do not uniquely determine the internal velocity field. Promoting the test's zero sample to a default production source would silently impose the no-swirl/no-relative-flow assumption on configurations for which it has not been established.

Exact entry criteria before coupling:

1. Select the control-volume boundary (tank outlet or nozzle exit) and define which feed-line, chamber and nozzle fluid inventory is retained. Make outlet kinematics, pressure traction and engine reaction accounting consistent with that boundary to avoid omitted or double-counted momentum transfer.
2. Supply a validated distributed density/velocity field or a declared reduced-order internal-flow state for the retained fluid. State the free-surface, slosh, swirl, feed-flow and symmetry assumptions and their validity range.
3. Provide a versioned source that returns both (H_\\text{int}^B) and its body-component derivative at the same explicit `ReferenceFrameId` and `TimeInstant`, including the selected moving-centre and rotating-body convention.
4. Supply fixed-body-datum locations for engine and aerodynamic force application points so their moment arms can be recomputed relative to the instantaneous aggregate centre of mass; the present configuration stores only CoM-relative offsets.
5. Independently verify non-zero-flow torque-free and known-moment cases, zero-flow recovery of the rigid-body Euler limit, and the coupled translational/rotational momentum balance before enabling the model in the adaptive ODE system.

No production code was changed because these are missing physical state and boundary definitions, not numerical implementation details. The existing constant-inertia six-DOF baseline remains unchanged under its explicitly documented scope.

### Verification evidence for the current head

- Push CI: [run 46834471191](https://github.com/Lukasper42/Symulator/actions/runs/46834471191) — completed successfully on `e39c4eeb564861e2def8890538e29596067ad0c1`.
- Pull-request CI: [run 46834479796](https://github.com/Lukasper42/Symulator/actions/runs/46834479796) — completed successfully on `e39c4eeb564861e2def8890538e29596067ad0c1`.
- In both runs, the acceptance-policy / strict TypeScript / production build / Node test step and the real Chromium browser acceptance step completed successfully. This records workflow status only; no test count or physical-model validity is inferred from the step summary.
- Local checkout and commands were not available. A read-only clone attempt failed because the execution environment could not resolve `github.com`; local `npm ci`, typecheck, build, Node tests and browser tests were not run.
- `package.json` defines no dedicated formatter script. No physical vehicle comparison, feed/chamber/nozzle flow validation, variable-mass six-DOF integration, benchmark or flight/qualification assessment was run.

### Sources and limitations

- A. Nanjangud and F. O. Eke, “Angular momentum of free variable mass systems is partially conserved,” *Aerospace Science and Technology* (2018), DOI [10.1016/j.ast.2018.03.003](https://doi.org/10.1016/j.ast.2018.03.003); accepted manuscript: [QMRO](https://qmro.qmul.ac.uk/xmlui/bitstream/123456789/64182/2/Nanjangud%20Angular%20momentum%20of%20free%202018%20Accepted.pdf). Used for the control-volume angular-momentum form and the narrowly declared axisymmetric limiting case, not as a vehicle-specific internal-flow field.
- Frank M. White, *Fluid Mechanics*, 4th ed., §3.5, Eqs. 3.55–3.60, and Penn State ME 320, *Angular Momentum Control Volume Analysis*, Eq. 6-47, support the general control-volume accounting form. They do not determine the flow distribution or boundary conditions for this vehicle.
- The reference case excludes feed-line/chamber/nozzle inventory, finite exit profiles, swirl, slosh, off-axis flow, pressure-traction modelling and vehicle-specific engine reaction. Its passing software test is not a physical validation of those omitted effects.

### Next open step

Resolve the control-volume boundary and obtain an independently defensible internal-flow state/model with its validity assumptions. Then implement and verify the versioned internal-angular-momentum source. Keep six-DOF coupling blocked until the source, moving-CoM moment arms and coupled conservation regressions satisfy the entry criteria above.


## 2026-12-05 — G1 prerequisite audit; production coupling remains blocked

**Inventory head:** `47604126b3e66161fb605de4007cc49dc309aec5`  
**PR:** #1 is open, unmerged, and targets `master` at `12893ca8eef75056cf63b2ccb81a82dfe534f231`.  
**Scope:** one vertical step — verify whether the G1 acceptance artefact required by the G2 physics audit exists in the current repository, and decide whether production 6-DOF coupling is admissible.

### Repository and CI evidence

- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, this progress file, the G2 audit, the open-system balance, point-stream exhaust-flux evaluator, and the independent axisymmetric reference test at the inventory head.
- The branch ref and PR #1 both resolve to `47604126b3e66161fb605de4007cc49dc309aec5`. The most recent two GitHub Actions runs for this exact SHA are push run [47410346523](https://github.com/Lukasper42/Symulator/actions/runs/47410346523) and PR run [47410356577](https://github.com/Lukasper42/Symulator/actions/runs/47410356577); both completed successfully. These are repository CI results, not local execution.
- A recursive tree inspection found the G2 report at `docs/agent-reviews/grok/adversarial-audit.md` and the existing open-system reference tests, but no tracked G1 report/specification or separately named G1 acceptance artefact.
- The G2 report explicitly says not to integrate the open-system equation into the production 6-DOF solver before the G1 acceptance criteria are met. The existing axisymmetric reference test is an executable narrow limiting case, not a substitute for that missing acceptance specification.

### Decision and exact blocker

No production code or tests were changed. The required G1 acceptance specification and its independent jet-damping reference artefact are still absent from the inspected repository tree. The G2 report's prose description and the current test do not define a complete, reviewable acceptance contract for a production coupling.

Before proceeding, the missing artefact must state, at minimum: the selected control-volume boundary and retained fluid inventory; outlet and pressure-traction/reaction accounting; the internal-flow state and validity assumptions; frame/time and derivative conventions; fixed body-datum force application points; and independent expected results plus tolerances for zero-flow, non-zero-flow, and known-moment cases.

Promoting the test's explicit zero-relative-flow internal-angular-momentum sample to a production default would impose an unvalidated flow assumption. Coupling now would therefore violate the repository's own G2 entry gate and the scientific constraints in this mission.

### Verification

- GitHub CI: exact current head `47604126b3e66161fb605de4007cc49dc309aec5`, push and PR workflows succeeded (links above).
- Local format, typecheck, build, Node tests and browser tests: not run; this run had repository API access but no local checkout/runtime.
- No physical vehicle validation, quantitative error bound for the constant-inertia approximation, or six-DOF variable-mass coupling was performed.

### Next step

Add/recover the authoritative G1 acceptance specification and independent jet-damping reference artefact in the repository. Review it against the current public contracts before implementing an isolated coupling evaluator. Keep the production 6-DOF solver's constant-inertia baseline unchanged until those entry criteria are independently satisfied.
