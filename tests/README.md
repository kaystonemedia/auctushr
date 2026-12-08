# Tests

Run with `npm test` (Node's built-in test runner; Node 24 runs the TypeScript
files directly, no extra packages). Tests import modules by relative path, so
only modules without `@/` imports can be tested this way for now.
