# Test Boundary

This directory is reserved for executable tests added alongside real implementations.

The foundation deliberately contains no behavior to test. Future tests must exercise public module contracts, use SI-valued fixtures, declare the reference frame and epoch for every state vector, and avoid importing another module's internal files.

Suggested future layout:

- `tests/unit/` for deterministic pure-model tests.
- `tests/contract/` for adapter and provider conformance tests.
- `tests/integration/` for composed simulation scenarios.
- `tests/regression/` for approved reference trajectories and datasets.
