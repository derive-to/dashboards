---
"derive-dashboards": patch
---

Every refusal from `api.<name>` (and `call`) is an `HttpError` with the status and code the handler answers over HTTP. Before, an engine refusal came out as an `EngineError` with no status: `api.tile` and `api.records` with an unknown widget or query (`TILE_UNKNOWN`) or a pick its control does not take (`PICK_INVALID`). Both ways now pass one boundary, so they cannot differ; a law checks every endpoint, viewer and a world of wrong bodies both ways. `HttpError.code` is typed as the runtime codes and the engine's.
