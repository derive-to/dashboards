---
"derive-dashboards": minor
---

One package: `npm install derive-dashboards`. The server is `derive-dashboards`, and the rest are its subpaths: `derive-dashboards/core` (with `/core/engine`, `/core/schema`, `/core/oracle`, `/core/conformance`), `derive-dashboards/react` (and `/react/theme.css`), `derive-dashboards/recharts` and `derive-dashboards/cli`, with the `derive-dashboards` command. `react` and `recharts` are optional peer dependencies, needed only for those parts; a browser bundle of the React UI holds no server code.
