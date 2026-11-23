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

### Next logical work
- Define and independently validate a propellant-tank fill/mass-distribution model with explicit tank geometry and reference axes; do not connect it to 6-DOF until the open-system rotational equations and moving reference origin are established.
