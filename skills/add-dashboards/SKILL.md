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
customers safely.

Work in this order. Each phase ends with something written down; keep those notes in
`DASHBOARDS-NOTES.md` at the repo root as you go, and put them in the PR at the end.

## 1. Understand the product

Read the README, the route tree, the navigation and two or three of the main pages. Then write
two lines: what the product does, and who its customers are (a company, a team, a person). If the app is a starter or template with no
product yet (its tables are placeholders no screen reads), stop here and ask the human what the
dashboards should be about; do not build on placeholder data. Those
two lines decide everything after, so be concrete: "A scheduling app: people and teams take
bookings; customers are organizations with teams inside them."

## 2. Find out who may see what

This is the part that matters most. Get it from the app's own code, never from table names.

- **Where the signed-in person comes from**: the session helper the app's own API routes call
  (`getSession`, `auth()`, `getServerSession`, a middleware that sets `req.user`).
- **Where the current customer comes from**: the session (`activeOrganizationId`), the URL
  (`/o/[orgUrl]/...`, `/teams/[id]`), or a switcher stored in a cookie.
- **How the app scopes its own data**: open the queries behind its list pages and find the
  filter (`where: { organisationId }`, `teamId: { in: myTeams }`). Find the membership check
  that guards them, and its roles.
- **The levels**: customer, then teams or workspaces inside it, then rows a person owns. Note
  which pages show which level, and which roles see everything.

Write an access map: each rule in one line, citing `file:line`. If the app scopes some data one
way and some another, write both. If you cannot find a rule for something customers would see,
that is a question for the human (step 9), not a guess.

`references/access-patterns.md` has the shapes you will meet and how each maps to the model.

## 3. Look at the data

Connect to the development database (the app's `DATABASE_URL`) and look, with plain SQL:

- Which tables are big and growing, and which are lookups or settings.
- Which have a time column worth a trend, and which fields have a handful of values worth a
  breakdown (`SELECT status, count(*) ... GROUP BY 1`).
- What is empty, and what is personal or secret (tokens, hashes, emails, message bodies).

Then write a shortlist: the two or three tables the product is about (bookings, documents,
responses), and one sentence each on what a customer would want to know from them. Leave out
the sign-in library's own tables, internal logs, jobs and webhooks; a customer never asks about
them.

If the database has one customer or none, seed a second the app's own way (its seed script, or
its sign-up and create flows) before going on: everything after needs two. If the app has no
seed and you cannot use its flows, write a small seed script through the app's own data layer
(its ORM models, not raw SQL), with realistic rows for two customers and the times written the
way the app writes them, and keep it with the PR.

## 4. Write the model

Write `dashboards.model.ts` by hand, with `defineModel`, from your shortlist and access map.
`references/modelling.md` says how each access rule becomes a `tenant` and a `policy`, and what
to leave out. Every policy must point back to a line of the access map.

Add a `derive-dashboards.config.ts` (see the `derive-dashboards` skill) and run
`npx derive-dashboards check` until it says the model matches the database. Read its errors:
each names the field and the fix.

## 5. Design the dashboards

Two or three dashboards, each answering a question a customer of this product has, in the
product's words: "Which event types are booked, and who
no-shows?", "Which pages bring visitors?". If the app already shows numbers somewhere (a stats card, an admin page), start
from what it shows. `references/dashboards.md` covers choosing tiles and the document format.

Write them as code dashboards in `dashboards.documents.ts` next to the model. Run every tile once against
the development database as a real person of each customer (the server API's `queryRun` and
`tile` take a `viewer`) and look at the numbers: a tile that is always zero, or one huge bar, is
a tile to rethink.

## 6. Build it the app's way

- **Server**: one module that calls `deriveDashboards({ model, viewer, access, connections,
  database, dashboards, secret })`. Write `viewer(request)` by calling the app's own session
  and membership functions, the same ones its API routes call (`getUser()`, `auth()`). Never
  re-implement cookie parsing or token checks: a second copy drifts from the first. In Next.js,
  helpers that read `cookies()` or `headers()` work inside the route handler. Write `access.can` from the
  app's roles: who may view, who may edit, who may manage.
- **Secret**: read `DASHBOARDS_SECRET` from the environment the way the app reads its other
  secrets, and fail at startup in production when it is missing, as the app does for its own.
- **Route**: mount `dashboards.handler` at `/api/dashboards/*` where the app's other API
  routes live (`references/mounting.md`).
- **Store tables**: `npx derive-dashboards generate` writes them for the app's migration tool;
  add the migration the way the app adds migrations. In a Prisma app, write the SQL
  (`generate --orm sql`) into a new folder under `prisma/migrations/`; the `dd_` tables stay out
  of `schema.prisma`, and the PR says so, since `prisma migrate dev` would otherwise see drift.
- **Page**: a page behind the app's sign-in and an entry in its navigation. Copy the shape of a
  neighbouring page: its layout, its guard, its data loading. Pass the current customer to the
  client when the app keeps it in the URL (`references/access-patterns.md`). The dashboard
  takes the page's full width; switch between dashboards with the app's own tabs or segmented
  control in the page header, never a second sidebar or column beside the app's navigation
  (`references/dashboards.md`, The page).
- Install `derive-dashboards` (and `recharts` if the app lacks it) the way the app installs
  packages, adding only those: leave the app's existing dependencies, React included, at their
  versions. Do not change the repo's package-manager settings (release-age guards, overrides)
  to make it install; if one blocks it, say so in the PR.
- Never skip the app's commit hooks (`--no-verify`, `LEFTHOOK=0`, `HUSKY=0`). If a hook fails
  on code you did not touch, say so in the PR instead.
- Run the app's own lint and type check on the files you touched.
- `npx derive-dashboards doctor` checks the setup; act on the lines about what you built (the
  config, the model, the store tables, `DASHBOARDS_SECRET`). Lines about parts you did not use
  (the copied filter bar, shadcn) do not apply.

## 7. Prove it

Follow `references/proof.md`. In short: pick a real person in each of two customers, compare
what the dashboards show each of them with what the app's own scoped queries return, sign in as
each in a browser and screenshot the page, and try as one to read the other's customer. The
proof is not done until all four agree.

## 8. Open the PR

What it adds and where; the access map and how the model follows it; what was left out and why;
the proof (the comparison output and the screenshots); and the questions below. Keep it short
enough to review.

## 9. When to ask the human

Ask, with the options and your recommendation, when:

- the code shows more than one way customers are scoped and you cannot tell which the
  dashboards should follow;
- something customers would see has no access rule you can find;
- a role's reach is unclear (can a "viewer" member see billing numbers?);
- the data needs a decision the code does not make (which zone a naive timestamp is in);
- the app's front end is not React: rendering the dashboards means adding React as a React
  island (`references/mounting.md`), which is the maintainer's call;
- a column's meaning decides who sees a row and the code does not say it (is `owner_id` a
  person or an organization?): never assume it.

Do not ask about things the code answers. Put questions you could not get answered in the PR.
