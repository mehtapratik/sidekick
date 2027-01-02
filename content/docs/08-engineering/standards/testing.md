---
publish: true
id: harness.standards.testing
title: Testing
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - guidance
   - testing
   - vitest
---

**D29** `rule` #testing: Test at four layers and prove a behaviour at the cheapest layer that can observe it; integration tests through the guarded API are the main seam. Mock only at boundaries. [[03-system-design/non-functional/testing/testing-layers|Why?]] derived-from [[D60]]

A test earns its place by failing for a mistake no other test catches. Check it: plant the mistake (remove `ON CONFLICT`, drop a `?? null`, force a comparison to `true`) and watch which tests fail. A test that no mutation needs is a candidate to delete.

Place unit tests beside their source as `<file>.test.ts`. Put integration tests in `tests/integration/`. Exercise routes through the guard. Repeat each mutation to test idempotency. Disable the relevant module to test access denial.

See [[08-engineering/workflows/running-tests|Running tests]] for commands and package filters.
