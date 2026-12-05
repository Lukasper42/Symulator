## Change summary

<!-- Describe the behavior change and why it is needed. -->

## Scope and traceability
- Requirement/issue IDs:
- Affected domain(s):
- Intended use and operating envelope:
- Risk: P0 / P1 / P2 / P3
- Acceptance record: link/path (required for material models, numerical methods, critical workflows or persisted contracts)

## Applicable engineering gates
- [ ] Requirements and measurable acceptance criteria documented.
- [ ] Module boundaries, architecture and public contracts respected.
- [ ] SI units, frames, epochs/time scales, signs, versions and provenance explicit where applicable.
- [ ] Inputs, invalid states, failure modes and error semantics validated.
- [ ] No placeholder, fake output, silent fallback, swallowed error or unjustified assertion.
- [ ] Documentation and limitations updated.

## Verification evidence
- [ ] Unit and boundary tests added/updated.
- [ ] Contract/API tests added/updated.
- [ ] Independent analytical/reference tests added where applicable.
- [ ] Invariant/conservation tests added where applicable.
- [ ] Numerical convergence/tolerance tests added where applicable.
- [ ] Integration/end-to-end tests added where applicable.
- [ ] Regression and failure-path tests added.
- [ ] Performance/resource tests added where relevant.
- [ ] No unexplained skipped/flaky critical tests.
- [ ] CI is green on this exact candidate SHA.

**Commands actually run:**  
**Exact CI links and candidate SHA:**  
**Checks not run and why:**

## Physics, numerical and data evidence
- Governing equations and independent sources:
- Assumptions and excluded effects:
- Validity domain and out-of-range behavior:
- Reference dataset/version/provenance:
- Tolerances and derivation:
- Uncertainty/sensitivity assessment:
- Software verification result:
- Mathematical verification result:
- Empirical validation result (write NOT VALIDATED if no suitable data exist):

## UI and visualization evidence
- [ ] Every visible control performs its advertised action or is disabled with reason.
- [ ] Loading, empty, error, offline and completed states handled.
- [ ] Measurements include units and valid timestamps/frames.
- [ ] No fabricated telemetry or misleading interpolation.
- [ ] Keyboard and focus behavior reviewed.
- [ ] Accessibility scan and manual review completed.
- [ ] Supported viewport sizes and zoom tested.
- [ ] Data-level visualization tests and visual regression tests updated.

Screenshots/test artifacts:

## Persistence, security and integration
- [ ] Schema compatibility/migration or fail-closed behavior tested.
- [ ] Atomicity, revision conflict and corruption behavior tested where applicable.
- [ ] Untrusted input, path, size and permission boundaries considered.
- [ ] Pause/resume/cancel/retry and concurrent command behavior tested where applicable.
- [ ] No secrets or credentials added.
- [ ] Cross-module integration uses public contracts.

## Review and residual risk
**Independent reviewer(s):**  
**Findings and dispositions:**  
**Known limitations/follow-up issues and owners:**  
**Evidence state claimed:** DRAFT / IMPLEMENTED / SOFTWARE_VERIFIED / MATHEMATICALLY_VERIFIED / VALIDATED / ACCEPTED_FOR_USE

> Never claim a higher evidence state than attached records support. Green CI does not establish physical validation or operational suitability.

## Merge/release gate
- [ ] No unresolved P0.
- [ ] No unresolved P1 affecting this change or accepted product scope.
- [ ] Applicable gates complete, or capability remains explicitly unaccepted.
- [ ] Required reviews complete.
- [ ] Target branch/current head checked; no unrelated work overwritten.
- [ ] No unauthorized merge or master change.
