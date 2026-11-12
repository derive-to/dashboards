# Acme Tasks: a sample host

A made-up project tool with fake data, for trying Derive Dashboards before wiring it into a
real app. It builds a Postgres database in memory (PGlite), fills it with two workspaces of
people, projects, tasks and invoices (the same data every run), and answers one dashboard's
tiles as three viewers:

- Ada, an admin at Acme, sees all of Acme.
- Grace, on Acme's design team, sees only her team's projects and their tasks, and no invoices.
- Hal, an admin at Globex, sees only Globex.

```bash
pnpm build
pnpm --filter example-acme start
```

The model is in `src/model.ts`, the dashboard's queries in `src/dashboard.ts`, the host's
own tables and fake rows in `src/seed.ts`. Nothing here is specific to dashboards except
the model: the tables are what any app would have.
