# From the access map to the model

The model's fields are in the library's `docs/concepts.md` (The model, Tenancy and row
policies). This page is about choosing them.

## Which tables become sources

Only the shortlist from step 3, plus what they need to join to for a breakdown ("by event
type", "by team"). A model of six good sources beats one of sixty: every source is something
people can build widgets over, and a review has to read it. You can add more later.

## Tenant

- The model declares the keys: `tenant: { keys: ["org"] }`.
- A source with the customer's id in its own column: `tenant: { columns: { org: "organisationId" } }`.
- The customer's own table (Organisation, Team): tied by its key, `tenant: { columns: { org: "id" } }`.
- A source that reaches the customer through a parent: `tenant: { via: "<join>" }`, with the join
  declared on the source. Prefer a join over a NOT NULL column: rows with no parent belong to no
  customer and are never shown.
- When a table has its own customer column **and** a parent that has one, use the column the
  app's own queries filter by. If they disagree in the data, tell the human; do not pick quietly.

## Policy

Every source says who inside the customer may read its rows, and each choice cites the access
map:

- `policy: "all"`: everyone in the customer reads every row. Only when the app does show these
  rows to every member.
- A rule list, for teams, owners and roles (`references/access-patterns.md`).
- `policy: { via: "<join>" }`: visible exactly when its parent row is. The right default for
  children (recipients of a document, items of an order).
- `acknowledgeOpenPolicy: true` is required on an `"all"` source that joins a narrower one. It
  is a statement that the wider reach is intended; set it only when the access map says so.

## Members

- Measures in the product's words with `label`: `"Documents sent"`, not `"Count"`.
- Money: `numeric: { scale: 2, stored: "minor_units" }` for cents; a Postgres `numeric(p, s)`
  with `stored: "decimal"`. A float column is `numeric: "float"`.
- Time dimensions say their storage. Prisma's `DateTime` and most ORMs' timestamps are
  `timestamp` (no zone) written as UTC:
  `storage: { timestamp: { zone: "UTC", ambiguous: "earlier", nonexistent: "shift_forward" } }`.
  Ask only if the app writes local times itself.
- Leave out, or set `hidden: true` on, anything a customer should never chart or filter by:
  tokens, hashes, secrets, raw email bodies, internal ids. Mark personal data `sensitive: true`
  and decide in `access.sensitive` who may see it.
- Give each source a default `time` when it has one: the trend tiles and date filter use it.

## Then

`npx derive-dashboards check` must say the model matches the database. Every error names the
path and why; fix the model, not the database.
