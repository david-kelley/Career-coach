# Search Migration

Goal: move product search from the legacy self-hosted Solr cluster to the managed
OpenSearch index.

Status (2026-06-12): shadow reads live since 6/9; cutover approved for 6/15.

Key numbers so far:
- p95 latency: 210ms → 130ms (shadow sample)
- relevance CTR: +8% (shadow sample)
- est. infra cost: −$3.1k/month after Solr decommission

Open risks:
- 6h index rebuild time constrains same-day roll-forward
- cost comparison doc owed to PM
