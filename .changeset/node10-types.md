---
"derive-dashboards": patch
---

Projects on TypeScript's older `moduleResolution: "node"` (NestJS and most CommonJS backends) resolve the types of every subpath (`derive-dashboards/core`, `/react`, `/mcp`, …) through `typesVersions`. The package check now holds that resolution, so it stays working.
