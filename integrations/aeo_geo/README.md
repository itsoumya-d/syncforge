SyncForge + aeo_geo syncs crawled site markdown and regulatory watch digests from `aeo_geo`'s public `/api/crawl-site` & `watch/latest.json` contracts into local-first replicated CRDT collections.
It isolates upstream crawl/watch failures without corrupting synced replicas and lifts 10-query retrieval recall@3 and MRR@3 across peers.
Run end-to-end with `node integrations/aeo_geo/example.mjs` (or `node --test tests/aeo-geo-integration.test.mjs`).
