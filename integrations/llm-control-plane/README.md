SyncForge stores offline-queued AI prompts in CRDT collections while `llm-control-plane` handles audited provider routing and cost attribution over its public CLI. Together, multiple peers dispatch prompts safely and replicate converged trace/cost audit logs without duplicating gateway code.

Run end-to-end integration tests: `node --test tests/llm-control-plane-integration.test.mjs` (or run `node integrations/llm-control-plane/example.mjs --control-plane-dir ../llm-control-plane`).
