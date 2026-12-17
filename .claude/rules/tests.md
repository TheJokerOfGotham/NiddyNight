---
paths:
  - "tests/**"
---

# Working in `tests/`

- Suites are plain `tsx` scripts printing `PASS` / `FAIL`; there is no test framework. Copy the shape of a neighbouring suite.
- Which layer to use, what each needs running and how to target other ports: `docs/TESTING.md`.
- A new unit suite must be added to the `test` script in `package.json` or `npm test` skips it.
- Assert against `BALANCE` and shared constants, not copied numbers.
- Network suites reuse `support/netBot.ts`. It mirrors the client's prediction, so a new `MoveState` field must be added there too.
- Don't weaken or delete a check to get green unless the tested behaviour was meant to change.
