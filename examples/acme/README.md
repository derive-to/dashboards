# Acme Tasks: a sample host

A made-up project tool with fake data, for trying Derive Dashboards before wiring it into a
real app. It keeps a Postgres database (PGlite) in `.data/`, filled with two workspaces of
people, projects, tasks and invoices (the same data every run), and serves the full app:

```bash
pnpm -r build && pnpm --filter example-acme build:web && pnpm --filter example-acme serve
```

Open http://localhost:4317 and sign in as one of four:

- Ada, an admin at Acme, sees all of Acme and edits: drafts, undo and redo, review before
  publish, history, links.
- Grace, on Acme's design team, sees only her team's projects and their tasks, and no
  invoices; she views, never edits.
- The Research agent acts for Ada: it edits and publishes as itself, and history says so.
- Hal, an admin at Globex, sees only Globex.

`pnpm --filter example-acme db:reset` starts the data over. `pnpm --filter example-acme start`
prints one dashboard's tiles as three viewers, in the terminal, with no browser.

The model is in `src/model.ts`, the dashboard's queries in `src/dashboard.ts`, the host's
own tables and fake rows in `src/seed.ts`. Nothing here is specific to dashboards except
the model: the tables are what any app would have.
