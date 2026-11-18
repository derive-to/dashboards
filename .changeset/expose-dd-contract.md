---
"derive-dashboards": patch
---

Expose the `dd-contract` header to cross-origin pages (`Access-Control-Expose-Headers`), so a page served from another origin no longer fails with "could not be loaded" when the app's CORS allows it.
