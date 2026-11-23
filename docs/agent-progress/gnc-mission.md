# GNC & mission engineering progress

## 2026-11-23 — fixed-attitude quaternion PD regulator

**Base commit:** `320b435b48148081f056409cd943dec7c693e5bc`  
**Implementation commit:** `a02e5e13ec2e1dbe3bdbfcc7f81c935646c07130`

### Implemented
- Added the public `guidance-control` module and package export.
- Added `evaluateAttitudeRegulationController`, a pure fixed-attitude quaternion PD controller for a constant rigid-body inertia tensor.
- Relative attitude uses `conjugate(q_current) ⊗ q_desired`, with the scalar-last Hamilton convention and a deterministic shortest-arc sign choice. The rotation-vector error is expressed in current body axes.
- The computed-torque command is `I * (Kp * attitudeError - Kd * omega) + omega × (I * omega)`. Gains are diagonal angular-acceleration/rate gains (s⁻² and s⁻¹); the output is bounded independently on each body axis.
- The output retains unconstrained moment, commanded moment and saturation flags.
- Integrated the optional target/settings into `SixDofRocketFlightConfiguration`; the controller is evaluated from the current ODE state and its moment is added to the existing external body moment.
- Added unit tests for a 90-degree target, quaternion sign equivalence, gyroscopic cancellation, rate damping, per-axis saturation, invalid gains/inertia and six-DOF coupling.

### Reference basis
- Wie, B., Weiss, H. & Arapostathis, A. (1989), “Quaternion Feedback Regulator for Spacecraft Eigenaxis Rotations,” *Journal of Guidance, Control, and Dynamics*, 12(3), 375–380. DOI: https://doi.org/10.2514/3.20418. The paper describes quaternion error/body-rate feedback and gyroscopic decoupling.
- Sanner, R. M. (1995), “Stable Adaptive Neurocontrollers for Spacecraft and Space Robots,” NASA N95-27385, Section 2. https://ntrs.nasa.gov/api/citations/19950020964/downloads/19950020964.pdf. Provides rigid-body attitude dynamics, quaternion error definitions and conventional control-law context.

The implemented law is a deliberately narrower fixed-reference computed-torque PD baseline, not a reproduction of either paper's full controller or proof.

### Scope and limitations
- Fixed desired attitude; zero desired angular rate.
- Constant, symmetric positive-definite body inertia tensor.
- Ideal body moment is applied directly at ODE derivative evaluation points; this is not a sampled onboard controller.
- No guidance trajectory generation, navigation estimator, sensor errors, TVC/actuator dynamics, delays, rate limits, flexible modes, disturbance observer, fault management or complete closed-loop stability proof.
- Independent per-axis saturation can prevent exact gyroscopic cancellation. Gain values require vehicle-specific analysis; no flight-readiness claim is made.

### Verification
- Local typecheck/build/tests: not run in this GitHub-API-only execution environment.
- Push CI for implementation commit `a02e5e13ec2e1dbe3bdbfcc7f81c935646c07130`: [run 45195703317](https://github.com/Lukasper42/Symulator/actions/runs/45195703317) succeeded.
- Pull-request CI for the same commit: [run 45195715867](https://github.com/Lukasper42/Symulator/actions/runs/45195715867) succeeded.
- Both workflows ran `npm run verify`: strict TypeScript typecheck, production build and complete Node suite — **123 passed, 0 failed**.
- The first implementation attempt exposed one incorrect expected torque value in a new unit test (not a production-code failure); the expected value was corrected in commit `5282d24a75f2717512ec32f4dc81cd2944043798`. A separate six-DOF closed-loop coupling test was then added in the implementation commit above.
- The successful CI tests establish software-level contract/reference behavior only; they do not establish controller stability for arbitrary vehicles or operating envelopes.
