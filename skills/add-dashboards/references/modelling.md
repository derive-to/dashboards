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

## Filters the app always applies

Copy the filters the app's own queries always add into the source's `where`: soft deletes
(`deleted_at IS NULL`), archived or draft rows, test data. A source with its own `sql` puts
them in the SQL. Otherwise the dashboards count rows the app hides, admins included.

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
  with `stored: "decimal"`. A float column is `numeric: "float"`. In a source's own `sql`, cast
  the column to a declared `numeric(p, s)` so the sum stays exact.
- Never add up amounts in different units. When rows carry a currency, filter each money
  measure to one (`where`) or break it down by currency, and keep sibling tiles consistent
  (a count of sales and a revenue figure over the same rows).
- A string dimension with `collation: "ci"` needs the library's fold function in the database
  (`foldFunctionSql()` from `derive-dashboards/core/engine`, added as a migration). Use
  `"binary"` unless people will filter text in mixed case.
- Time dimensions say their storage. Prisma's `DateTime` and most ORMs' timestamps are
  `timestamp` (no zone) written as UTC:
  `storage: { timestamp: { zone: "UTC", ambiguous: "earlier", nonexistent: "shift_forward" } }`.
  Ask only if the app writes local times itself. Check the database session's `TimeZone`
  matches what the app assumes (Prisma assumes UTC); a mismatch shifts every time.
- Say which way is better on measures people judge: `better: "higher"` on revenue, sign-ups or
  completed tasks, `better: "lower"` on churn, failures or overdue items. A change of it is then
  drawn green or red; leave it off where neither is plainly better.
- Leave out, or set `hidden: true` on, anything a customer should never chart or filter by:
  tokens, hashes, secrets, raw email bodies, internal ids. `hidden` only keeps a field out of
  lists; it is not access. Mark personal data `sensitive: true` and decide in
  `access.sensitive` who may see it: the mark follows the column, so every other field that
  shows it (an expression, a bucket, a min or a sum over it, a `ref` to it) is kept back with
  it. Mark the field on the source whose column it is: a mark never crosses to another source,
  so marking a field that is only *shown as* a person's name does not guard the name itself.
  It does not see through a source's own `sql`, nor to another source over the same table:
  mark the field on each.
- Where staff in different roles open the same dashboards, set `access.everyRead: true` so
  `can` is asked about each field for whoever reads a tile, not only for whoever built it, and
  write `can` as what each role may read.
- Give each source a default `time` when it has one: the trend tiles and date filter use it.

## Then

`npx derive-dashboards check` must say the model matches the database. Every error names the
path and why; fix the model, not the database.
