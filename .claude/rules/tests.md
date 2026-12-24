---
paths:
  - "tests/**"
---

# Working in `tests/`

- Suites are plain `tsx` scripts printing `PASS` / `FAIL`; there is no test framework. Copy the shape of a neighbouring suite.
- Which layer to use, what each needs running and how to target other ports: `docs/TESTING.md`.
- `npm run test:all` runs everything side by side. Unit suites named `*-unit.ts` are found by it; list a new network or browser suite in `tests/run-all.ts`.
- Assert against `BALANCE` and shared constants, not copied numbers.
- Suites run next to each other: wait for states (`support/harness.ts`), don't sleep and look. Usual causes of flaky checks are listed in `docs/TESTING.md`.
- Network suites reuse `support/netBot.ts`. It mirrors the client's prediction, so a new `MoveState` field must be added there too.
- Don't weaken or delete a check to get green unless the tested behaviour was meant to change.
