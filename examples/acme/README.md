# Acme Tasks: a sample host

A made-up project tool with fake data, for trying Derive Dashboards before wiring it into a
real app. It keeps a Postgres database (PGlite) in `.data/`, filled with two workspaces of
people, projects, tasks and invoices (the same data every run), and serves the full app:

```bash
pnpm build && pnpm --filter example-acme build:web && pnpm --filter example-acme serve
```

Restart the server after a web rebuild so it reads the renderer kinds from that build.

Open http://localhost:4317 (the page in React), or http://localhost:4317/vue/ for the same
page written in Vue (`web/vue/App.vue`, on `derive-dashboards/vue`). The app's clock stands on the day the
data was made (11 November 2026), so every run shows the same numbers. Five dashboards are built
in: Overview (work in and out, what is open, revenue), Delivery (throughput, time to close, how
far tasks get), Workload (who has what, week by week), Projects and people (tables, with every
task filter) and Charts (every chart kind on the same tasks: what open work is made of and where
it went, how long work takes and how it spreads, and figures read against a goal). Sign in as
one of four:

- Ada, an admin at Acme, sees all of Acme and edits: drafts, undo and redo, review before
  publish, history, links.
- Grace, on Acme's design team, sees only her team's projects and their tasks, and no
  invoices; she views, never edits.
- The Research agent acts for Ada: it edits and publishes as itself, and history says so.
- Hal, an admin at Globex, sees only Globex.

`pnpm --filter example-acme db:reset` starts the data over; run it once after an update that
changes the tables (the Charts dashboard reads columns older data does not have). `pnpm --filter example-acme start`
prints one dashboard's tiles as three viewers, in the terminal, with no browser.

The model is in `src/model.ts`, the dashboards in `src/dashboards/`, the host's
own tables and fake rows in `src/seed.ts`. A few columns are there for the Charts dashboard: a
task's status a week before the data was made (where last week's work went), the hours it was
estimated at with a best and a worst case (estimates against hours logged, and open work against
capacity), and a picture of each person (a scatter of people drawn as their faces). Nothing here is specific to dashboards except
the model: the tables are what any app would have.

### Optional dashboard suggestions

Start the server with `ACME_SUGGESTIONS=1` and open the React example with `?suggest=1`.
Sign in as Ada. For a new dashboard, **Suggest widgets** shows a proposal before it creates a
draft. For an existing dashboard, **Open my draft** starts or resumes a private draft.
Dismissing a proposal adds no widgets.
The sample reads “priority” or “status” and returns a fixture suggestion. A host can pass
its own suggestion function to `suggestionEndpoint`. It receives the viewer’s model metadata,
registered chart kinds, and an abort signal.

Accept the proposal to add the widgets to your own draft. The ordinary visual builder
handles editing and publishing. The standard React and Vue examples support manual
authoring without the optional suggestion panel or a model.
