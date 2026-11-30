# Engineering Acceptance Record

Copy this file for each new or materially changed physical model, numerical method, critical workflow or persisted contract.

**Record ID:**  
**Capability/model:**  
**Domain:**  
**Owner:**  
**Independent reviewer:**  
**Issue / PR:**  
**Candidate commit SHA:**  
**Model/API/schema version:**  
**Date:**  
**Evidence state:** DRAFT / IMPLEMENTED / SOFTWARE_VERIFIED / MATHEMATICALLY_VERIFIED / VALIDATED / ACCEPTED_FOR_USE

## 1. Intended use and scope
- Intended user and decision/workflow:
- Operating envelope:
- Explicit exclusions/unsupported use:
- Risk classification P0–P3 and rationale:

## 2. Requirements traceability

| Requirement ID | Verifiable requirement | Implementation | Test/evidence ID | Result |
|---|---|---|---|---|
| | | | | |

## 3. Model or contract
- Governing equations/contract:
- Derivation and authoritative sources:
- Assumptions and omitted physics:
- Inputs/outputs with SI dimensions:
- Frame, axes, handedness and origin:
- Epoch and time scale:
- Parameter values, source, version and uncertainty:
- Validity envelope and extrapolation policy:
- Error/failure semantics:

## 4. Verification and validation plan

| Evidence type | Test/dataset/method | Expected result and tolerance rationale | Actual result | Link/artifact |
|---|---|---|---|---|
| Unit/boundary | | | | |
| Contract/interface | | | | |
| Independent analytical/reference | | | | |
| Invariant/conservation | | | | |
| Numerical convergence | | | | |
| Integration/end-to-end | | | | |
| Regression/fault injection | | | | |
| Empirical validation | | | | |
| Sensitivity/uncertainty | | | | |

Explain non-applicable evidence. If suitable empirical data are unavailable, state NOT VALIDATED.

## 5. Quantitative error budget

| Output | Absolute tolerance | Relative tolerance | Reference uncertainty | Numerical/model contributions | Threshold rationale |
|---|---:|---:|---:|---|---|
| | | | | | |

Do not invent precision. State how tolerances were derived and for which conditions they apply.

## 6. Execution record

| Command/workflow | Candidate SHA | Environment | Result | Failed/skipped tests |
|---|---|---|---|---|
| | | | | |

Separate local, CI and not-run checks. Link exact workflow runs.

## 7. Independent review
- Reviewer and relevant expertise:
- Independent derivation/reference:
- Findings and severity:
- Resolved issues:
- Unresolved risks:
- Evidence reviewer did not merely repeat the implementation formula:

## 8. Limitations and residual risk
- Numerical limitations:
- Model-form limitations:
- Data limitations:
- Unsupported conditions:
- Risk owner and review date:

## 9. Acceptance decision
- [ ] Requirements and traceability complete.
- [ ] Design and assumptions reviewed.
- [ ] Software verification passed.
- [ ] Independent mathematical verification passed where applicable.
- [ ] Empirical validation passed for claimed use, or state remains NOT VALIDATED.
- [ ] Error budget and uncertainty documented.
- [ ] No unresolved P0/P1 affecting claimed scope.
- [ ] Documentation and reproducibility complete.
- [ ] Independent domain reviewer approved.
- [ ] Product/release reviewer approved.

**Decision:** REJECTED / MORE_EVIDENCE_REQUIRED / ACCEPTED_WITH_SCOPE_LIMITS / ACCEPTED_FOR_NAMED_USE

**Exact accepted commit, configuration and data versions:**  
**Approved use:**  
**Unsupported/prohibited use:**  
**Approver(s) and date:**
