---
"derive-dashboards": minor
---

An agent can add dashboards to an app end to end. The CLI gains `scan` (the app's framework, auth library, ORM and database, and how its data splits into tenants, then the steps left), `init --tenant auto` (takes the tenant only when one table clearly is, else lists the candidates), `add dashboards` (up to three starter dashboards from the model, every tile run once first) and `verify` (reads the app's data as two real tenants and one with no rows and compares every source with a count written by hand; read-only). The server gains `sessionViewer` and `betterAuthViewer`, which refuse a person with no tenant picked, and `toNodeHandler` for Express, Fastify and `node:http`. The agent skill now runs the whole job to a PR, with references for auth libraries, frameworks, connections, the model and the PR.
