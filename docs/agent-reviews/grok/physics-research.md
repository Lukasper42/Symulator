# Physics Research Report — Automation G1

**Date:** 2026-12-05  
**Branch:** `feat/phase-1-deterministic-kernel`  
**HEAD SHA:** `6be8b0f8efd6c75f00eccfddbeff9a1340900ce4`  
**PR #1:** open, unmerged (base `master` at `12893ca8eef75056cf63b2ccb81a82dfe534f231`)  
**Investigator:** Grok (independent physics derivation; production code used only for comparison)

## Investigated Question

The most difficult open physical issue remains the **consistent open-system angular-momentum balance for a variable-mass rocket** and its coupling into six-DOF propagation. Specifically:

- time-dependent inertia tensor about a moving centre of mass,
- angular-momentum flux carried by the exhaust stream (point-stream approximation),
- internal angular momentum of propellant relative to rigid-body co-rotation,
- transport terms arising from body rotation and a moving centre,
- consistent coupling of these terms into the translational + rotational six-DOF equations.

The existing six-DOF model (`src/flight-dynamics/six-dof-rocket-flight.ts`) still treats the body inertia tensor as constant during a burn and uses the classical rigid-body Euler equation. Separate, uncoupled primitives for aggregate mass-property rates, cylindrical liquid-column propellant, point-stream exhaust angular-momentum flux and an open-system balance evaluator already exist in `src/vehicle-models/`. The gap is the independent verification of the governing equations and the conditions under which those primitives may later be coupled. The latest commit on this branch records a coupling-prerequisite blocker; no production coupling has occurred.

## Independent Derivation (Open-System Angular Momentum)

Consider a control volume coinciding at each instant with the instantaneous rocket (solid structure + contained propellant). Let \(C^*\) be the instantaneous centre of mass of the material currently inside the control volume. Let \(\mathbf{I}_C^B\) be the inertia tensor about \(C^*\) expressed in body axes fixed to the vehicle structure, \(\boldsymbol{\omega}^B\) the body angular velocity relative to an inertial frame, and \(\mathbf{H}_\text{int}^B\) the angular momentum of internal relative motions (propellant flow, slosh, etc.) measured with respect to rigid-body co-rotation, also in body axes.

The total angular momentum about \(C^*\) expressed in body axes is

\[
\mathbf{H}_C^B = \mathbf{I}_C^B \boldsymbol{\omega}^B + \mathbf{H}_\text{int}^B.
\]

Differentiating with respect to time in the body frame and transforming the inertial derivative yields the balance

\[
\mathbf{M}_C^B = \mathbf{I}_C^B \boldsymbol{\alpha}^B + \dot{\mathbf{I}}_C^B \boldsymbol{\omega}^B + \dot{\mathbf{H}}_\text{int}^B + \boldsymbol{\omega}^B \times \mathbf{H}_C^B + \boldsymbol{\Phi}_{H,\text{out}}^B,
\]

where

- \(\mathbf{M}_C^B\) is the resultant external moment about \(C^*\) (aerodynamic, control, gravity gradient if retained, nozzle pressure traction not already absorbed into the exhaust model, …),
- \(\boldsymbol{\alpha}^B = \dot{\boldsymbol{\omega}}^B\) (body-component derivative),
- \(\boldsymbol{\Phi}_{H,\text{out}}^B\) is the outward angular-momentum flux through the nozzle exit surface.

For a single point-stream outlet the flux about the instantaneous centre is

\[
\boldsymbol{\Phi}_{H,\text{out}} = \dot{m}_\text{out}\,(\mathbf{r} \times \mathbf{v}_{\text{rel},C}),
\]

with

\[
\mathbf{r} = \mathbf{p}_\text{exit} - \mathbf{R}_C, \qquad
\mathbf{v}_{\text{rel},C} = \boldsymbol{\omega} \times \mathbf{r} + \dot{\mathbf{r}} + \mathbf{u}_\text{exit/nozzle}.
\]

(The relative velocity includes the body-rotation term, the rate of change of the nozzle position relative to the moving centre, and the exhaust velocity relative to the nozzle.) Positive \(\dot{m}_\text{out}\) denotes mass leaving the control volume.

Because the first mass moment about \(C^*\) vanishes by definition of the centre of mass, the acceleration of \(C^*\) itself does not appear in the moment balance. This is the standard result obtained from the Reynolds transport theorem applied to angular momentum for a translating and rotating control volume (see Eke, Nanjangud et al.).

### Boundary / Consistency Checks

1. Constant mass, no internal motion, no exhaust: \(\dot{\mathbf{I}}=0\), \(\mathbf{H}_\text{int}=0\), \(\boldsymbol{\Phi}=0\) recovers Euler’s equation \(\mathbf{I}\boldsymbol{\alpha} + \boldsymbol{\omega}\times(\mathbf{I}\boldsymbol{\omega}) = \mathbf{M}\).
2. Torque-free, no exhaust angular-momentum flux relative to the body, axisymmetric: the direction of \(\mathbf{H}\) is inertially fixed (partial conservation), consistent with Nanjangud & Eke (2016/2018).
3. Pure axial exhaust through the centre of mass with no swirl: \(\boldsymbol{\Phi}_{H,\text{out}}\) reduces to the classic jet-damping term proportional to \(\dot{m}\,r_\perp^2\boldsymbol{\omega}\).
4. Dimensions: every term on the right-hand side of the balance has units N·m; \(\boldsymbol{\Phi}\) has units kg·m²/s².

## Comparison with Existing Implementation

| Feature | Independent derivation | Current code (`six-dof-rocket-flight.ts` + vehicle-models) |
|---------|------------------------|----------------------------------------------------------|
| Inertia during burn | Time-varying about moving CoM | Constant body tensor declared in configuration |
| Rotational equation | Full open-system balance above | Classical Euler \(I\alpha = M - \omega\times(I\omega)\) only |
| Exhaust angular-momentum flux | Point-stream form derived | Implemented as isolated evaluator `evaluatePointStreamExhaustAngularMomentumFlux` |
| Aggregate mass-property rates | Required for \(\dot{I}\) and \(\dot{R}\) | Implemented (`evaluateAggregateMassPropertyRates`) but not coupled |
| Internal propellant angular momentum | Explicit \(\mathbf{H}_\text{int}\) | Interface present in open-system balance; no production model of tank flow/slosh |
| Coupling into 6-DOF ODE | Required for consistency | Not performed; mass only affects translational inertia and propellant depletion event |
| Reference frames | Body axes for tensor, moments and rates; inertial for translation | Consistent within each module; cross-module coupling missing |

The existing primitives already encode the same algebraic structure as the derivation (see comments and equations in `open-system-angular-momentum-balance.ts` and `exhaust-angular-momentum-flux.ts`). They are correctly dimensioned and use body-frame quantities. They are **not yet** used by the six-DOF integrator. The open-system evaluator solves for \(\boldsymbol{\alpha}\) exactly as derived above.

## Missing Terms and Unsupported Assumptions

- No automatic evaluation of \(\dot{\mathbf{I}}_C\) from the cylindrical-tank model inside the ODE right-hand side.
- No model of internal fluid angular momentum (slosh, feed-line flow, residual swirl).
- Point-stream approximation ignores finite nozzle-exit pressure distribution, non-uniform exhaust velocity profile and swirl.
- Six-DOF assumes the centre of mass is fixed in body axes for the purpose of moment arms (engine mount and aerodynamic centre of pressure are given relative to a fixed CoM).
- No transport of the body-frame inertia rate into the inertial angular-momentum derivative beyond the explicit \(\omega\times H\) term already present in the open-system evaluator.
- Stage separation is momentum-conserving for translation but does not yet account for angular-momentum partitioning when a spent stage leaves with its own inertia and residual propellant.

## Sources

- Nanjangud, A. & Eke, F. O. (2016). *On the Angular Momentum of Rockets, Balloons, and Other Variable Mass Systems*. arXiv:1612.00884.
- Nanjangud, A. & Eke, F. O. (2018). *Angular momentum of free variable mass systems is partially conserved*. Aerospace Science and Technology 79, 1–4.
- Eke, F. O. and subsequent works on control-volume formulations for rocket-type variable-mass systems (summarised in the above papers and in *Dynamics of Variable Mass Systems*).
- Classical Reynolds transport theorem applied to linear and angular momentum for a moving, rotating control volume (standard continuum-mechanics result; consistent with the NASA/NTRS literature on variable-mass rockets).
- Independent confirmation via the algebraic form already present in the vehicle-model source files; no new sources invented.

## Independent Numerical Checks (performed conceptually)

- Recovery of Euler equation when \(\dot{m}=0\) and \(\mathbf{H}_\text{int}=0\).
- Dimensional homogeneity of every term.
- Sign convention: positive outward mass flow produces a flux that appears with a plus sign on the right-hand side when the balance is written as \(M = \ldots + \Phi_\text{out}\); the vehicle therefore experiences \(-\Phi_\text{out}\).
- Limit of vanishing nozzle offset and pure axial exhaust recovers pure jet damping.

## Errors / Open Questions

1. The six-DOF model is internally consistent under its stated constant-inertia assumption, but that assumption is physically incomplete for any burn in which propellant mass is an appreciable fraction of total mass or the propellant CoM moves.
2. The open-system evaluator is mathematically aligned with the independent derivation, yet it remains an uncoupled one-instant function. Coupling it into an adaptive Runge–Kutta integrator requires a consistent state-dependent evaluation of mass-property rates at every stage (including rejected steps).
3. No quantitative bound is yet available on the magnitude of the neglected internal-angular-momentum and finite-nozzle terms for a realistic vehicle.
4. The coupling-prerequisite blocker recorded in the current HEAD confirms that production integration remains blocked pending the acceptance criteria below.

## Implementation Prerequisites and Acceptance Criteria

Before the open-system balance may be coupled into production six-DOF propagation:

- Mass-property rates must be evaluable from the current propellant state at every derivative call, with identical body-frame identity and time instant.
- Moment arms (engine, aero) must be recomputed relative to the instantaneous aggregate CoM.
- Exhaust flux, internal angular momentum (even if zero) and external moments must be supplied by versioned models that share the same frame and instant.
- Regression tests must recover the classical Euler equation when mass rate and internal angular momentum are identically zero.
- A documented jet-damping test case (known \(\dot{m}\), nozzle radius, spin) must reproduce the analytic torque to within a stated relative tolerance.
- Energy / angular-momentum diagnostics (where external moments vanish) must be provided for verification; exact conservation is not expected.

## Priority

**High.** Variable-mass rotational dynamics are the largest remaining first-principles gap between the existing six-DOF baseline and a physically consistent open-system rocket model. All supporting algebraic primitives already exist and match the independent derivation; the missing work is rigorous coupling, verification against the limits derived above, and explicit documentation of remaining approximations.

## Next Recommended Step

Write an isolated, non-production reference test (or a pure-function coupling prototype under `src/testing/` or a temporary branch) that:

1. constructs a simple cylindrical-tank + dry-structure configuration,
2. evaluates aggregate mass-property rates and the open-system balance at a known spin and mass-flow rate,
3. compares the resulting \(\boldsymbol{\alpha}\) against the analytic jet-damping + \(\dot{I}\) prediction,
4. verifies exact recovery of the classical Euler equation when the mass rate is set to zero.

Only after that reference comparison passes should any change to the six-DOF integrator be considered. Master remains untouched; PR #1 stays open and unmerged.

---
*Report updated under the G1 physics-first-principles mandate. No production code was modified.*
