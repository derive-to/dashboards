---
name: add-dashboards
description: Add customer-facing dashboards to an existing app with Derive Dashboards, end to end, and open a PR with proof that no customer sees another's data. Use when asked to "add dashboards", "add analytics / insights / reporting for our customers", or "give users charts of their data" in an app that does not have Derive Dashboards yet.
---

# Add dashboards to an app

You are adding dashboards that the app's own customers will use. Nobody has decided anything for
you: what the app is, who may see which rows, which numbers matter. You find that out from the
app itself, decide, write down why, and ask the human only what the code cannot tell you.

The library is the `derive-dashboards` package. For its API (model fields, server options,
React components) read the `derive-dashboards` skill and the docs it points to. This skill is
about the job: understanding an unfamiliar app well enough to put its data in front of its
customers safely, the way its own developers would have built it.

Work in this order. Each phase ends with something written in `DASHBOARDS-NOTES.md` at the repo
root; the PR is built from those notes. A reviewer will grade the PR against
`references/review.md`: read it now, so you know what "done" means before you start.

## 1. The product and its customers' questions

Read the README, the route tree, the navigation and the main pages. Write:

- Two lines: what the product does, and who its customers are (a company, a team, a person).
- Three to five questions a customer of this product would want answered, in the product's
  words ("Are my documents getting signed?", "Which event types are booked, and who no-shows?").
  If the app already shows numbers somewhere (a stats card, an activity page, an admin page),
  start from what it shows.

If the app is a starter or template with no product yet (its tables are placeholders no screen
reads), stop and ask the human what the dashboards should be about.

## 2. Who may see what

This is the part that matters most. Get it from the app's own code, never from table names.

- **The signed-in person**: the session helper the app's own API routes call.
- **The current customer**: from the session (`activeOrganizationId`), the URL
  (`/o/[orgUrl]/...`), a switcher cookie, or the sign-in service (Clerk's `orgId`).
- **How the app scopes its data**: the filter in the queries behind its list pages
  (`where: { organisationId }`, `teamId: { in: myTeams }`), the membership check that guards
  them, and the roles, read from the column the code actually reads.
- **The levels**: customer, then teams or workspaces inside it, then rows a person owns; and
  the filters the app always adds (soft deletes, archived rows).

Write the access map: one line per rule, each citing `file:line`. `references/access-patterns.md`
has the shapes you will meet and how each becomes the viewer and the model. `examples/` has
worked installs on MIT apps, with what their reviewers marked down: `umami.md` (owned by a
person or a team, no tenant), `hoppscotch.md` (team picked in the page; NestJS and Vue),
`calcom.md` (the customer is one person), and `acme-proof.md` (the whole proof).

## 3. The data

Connect to the development database (the app's `DATABASE_URL`) and look with plain SQL: which
tables are big and growing, which have a time worth a trend, which fields have a handful of
values worth a breakdown, what is empty, what is personal or secret. Check each question from
phase 1 can be answered from the data; drop or reword the ones that cannot.

Write the shortlist: the two or three tables the questions read, and why. Leave out the
sign-in library's own tables, internal logs, jobs and webhooks.

You need two customers with realistic data for everything after. If there are fewer, seed them
the app's own way (its seed script or its flows); failing that, a small seed script through the
app's own data layer, with times written the way the app writes them.

## 4. The neighbour map

Before writing any code, find what you will copy. Write each with `file:line`:

| You will write | Copy from |
| --- | --- |
| the API route | the neighbouring API route: how it is declared, guarded, exported; the middleware that covers it |
| `viewer(request)` | the session helper and membership helper those routes call |
| `access.can` | the app's own role checks for viewing and changing things |
| the page | a neighbouring page of the same kind: layout, auth guard, data loading |
| the nav entry | the navigation component and how it names and translates entries |
| switching dashboards | the app's own tabs or segmented control |
| titles and labels | the app's translation helper, if it has one, and its locales |
| the store tables | how the app adds a migration |
| the secret | how the app reads and requires its other secrets |
| the proof | for each customer question, the app's own data function that answers it (the one behind its list or stats page), if one exists |

If a row has no neighbour (the app has no tabs, no API routes), say so and choose the simplest
thing that looks like the rest of the app (its own link or button styles). Every file you write
later, the model, the documents and the config included, gets a row; add rows as you go.

## 5. Ask, once, early

Now, before building, collect everything the code could not tell you into one message to the
human: each question with its options and your recommendation. Ask when:

- the code shows more than one way customers are scoped, or a role's reach is unclear;
- something customers would see has no access rule you can find;
- a column's meaning decides who sees a row and the code does not say it (is `owner_id` a
  person or an organization?);
- the data needs a decision the code does not make (which zone a naive timestamp is in,
  whether to add amounts in different currencies);
- the front end is not React (rendering means adding React to it: through `derive-dashboards/vue` in a Vue app, as an island elsewhere: `references/mounting.md`);
- the questions from phase 1 are a guess (no stats in the app to start from).

If the human answers, follow the answers. If nobody can answer, go on with your recommendation
and list each such choice at the top of the PR. Do not ask about things the code answers.

## 6. The model and the dashboards

Write `dashboards.model.ts` by hand with `defineModel`, following the access map
(`references/modelling.md`); every policy points back to a line of the map. Add a
`derive-dashboards.config.ts` and run `npx derive-dashboards check` until the model matches the
database.

Write two or three dashboards in `dashboards.documents.ts`, one per job, each tile one of your
questions (`references/dashboards.md`). Run every tile as a real person of each customer and
read the numbers: always zero, one huge bar, or a count where a rate was meant, gets rethought.

## 7. Build it the app's way

Follow the neighbour map row by row:

- **Server**: one module calling `deriveDashboards({ model, viewer, access, connections,
  database, dashboards, secret })`. `viewer(request)` calls the app's own session and membership
  helpers; never re-implement cookie parsing or token checks. Where they, or `access.can`, read the
  database, wrap that load in `perRequest`: a dashboard asks many questions in one request.
- **Test**: `openingSuite` from `derive-dashboards/testing`, in the app's own tests, on the app's own
  route (docs/quick-start.md, Keep it that way). It fails when more tiles ask more questions. If the
  app does not use vitest, say so in the PR.
- **Secret**: read `DASHBOARDS_SECRET` as the app reads its secrets; fail at startup in
  production without it.
- **Route**: `dashboards.handler` at `/api/dashboards/*`, beside the app's other API routes,
  covered by its middleware (`references/mounting.md`).
- **Store tables**: `npx derive-dashboards generate` for the app's migration tool. In a Prisma
  app, the SQL goes in a new folder under `prisma/migrations/`; the `dd_` tables stay out of
  `schema.prisma`, and the PR says so.
- **Page**: behind sign-in, in the navigation, in the app's own page container (the width its
  other pages use), dashboards switched with the app's own tabs; titles and labels through the
  app's translations; matching its light and dark modes (`references/dashboards.md`, The page).
- **Styles**: import `theme.css` (layered) unless the app's reset sits outside any layer
  (Tailwind 3's preflight, a bare `button {}` or `* {}` rule); then import
  `theme-unlayered.css`, or the filter bar's chips lose their padding and borders
  (`references/mounting.md`, Styles). Look at the bar on screen either way.
- **Dependencies**: add `derive-dashboards` and the driver or chart dependencies this integration needs. Leave
  existing versions and package-manager settings alone. For DuckDB on Node, reuse the host's `@duckdb/node-api` instance or install the driver and open the analytics file (docs/duckdb.md). Pass `duckdbConnection(instance)` for reads. Configure a separate dashboard store for edits. For Postgres, use the client
  the app already has: `nodePostgres(pool)` for `pg`, or `postgresConnection` and
  `postgresStore` with `run` and `transaction` over postgres.js, Prisma's driver adapter or
  Kysely (docs/quick-start.md). Prisma's own client cannot serve the query connection (it
  returns rows as objects and converts their types); a Prisma app on `@prisma/adapter-pg`
  already has `pg` underneath, so add `pg` at the version the adapter uses and pass a `Pool` to
  `nodePostgres`. Otherwise add `pg` only when the app has no Postgres client the library can
  use. Either way, say why in the PR.
- **Hooks and checks**: never skip the app's commit hooks. If your environment forbids a check a
  hook runs (a memory cap on type checks, say), skip only that check and name it in the PR as not
  run. Run the app's lint and type check on the files you touched. `npx derive-dashboards
  doctor`: act on the lines about what you built.
- **The lockfile**: after installing, read the lockfile's diff. Only the packages you added and
  their own dependencies may appear; undo any bump of something else, and leave the app's
  scripts, workspace files and version style (`^` or exact) as they were.

## 8. Prove it

Follow `references/proof.md`; `examples/acme-proof.md` shows the whole proof on the library's
sample app. Four parts, all required: the dashboards agree with the app's own data functions,
tile by tile, over each tile's own window; screenshots of every dashboard as a person of each
customer, light and dark; a person with nothing sees nothing; and attempts to cross customers fail,
stored dashboards included. A proof part you could not do is the first line of the PR, with why.

## 9. Check, then open the PR

Write the PR last, after the proof, so it shows what is true now (screenshots included); update
it if anything changes after.

Grade yourself against `references/review.md`, line by line, and fix what is missing before you
write the PR. Then write it with `references/pr.md`: what it adds, the access map, the
neighbour map, the proof with its evidence, what was left out, and the choices made without an
answer.
