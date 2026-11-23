# Flight physics & orbit engineering progress

## 2026-11-23 — deterministic rigid-component mass properties

**Base commit:** `11ae1e5d311eb82de00e822d7b6ae9c9dd9b96c1`  
**Implementation commit:** pending CI verification

### Implemented
- Added `computeAggregateMassProperties` to the public `vehicle-models` API.
- Aggregates positive-mass rigid components in one declared body frame.
- Computes the aggregate centre of mass relative to the vehicle reference origin.
- Computes the inertia tensor about the aggregate centre of mass with the parallel-axis theorem, preserving symmetric off-diagonal terms.
- Uses stable component-ID ordering and compensated Float64 summation.
- Rejects duplicate IDs, non-finite arithmetic, non-positive mass, asymmetric tensors, and tensors that fail the normalized positive-semidefinite checks.
- Added independent closed-form two-component checks, common-translation invariance, input-order invariance, point-mass degeneracy, and invalid-input tests.

### Scope and scientific limits
- The API expects component positions relative to one vehicle body-frame origin and intrinsic tensors about each component's own centre of mass, expressed in those same axes.
- The PSD boundary uses a dimensionless (10^{-12}) numerical tolerance; it is not a physical uncertainty estimate.
- This is a rigid-component aggregation primitive only. It does not model propellant fill geometry, slosh, flexible modes, moving-centre-of-mass equations, or exhaust angular-momentum flux.
- The 6-DOF integrator remains configured with constant inertia during a burn. No claim of variable-mass rotational dynamics is made.

### Verification
- Local typecheck/build/tests: not run in this GitHub-API-only execution environment.
- GitHub Actions: pending after commit creation.

### Next logical work
- Define and independently validate a propellant-tank fill/mass-distribution model with explicit tank geometry and reference axes; do not connect it to 6-DOF until the open-system rotational equations and moving reference origin are established.
