# The model: tenants, rows and access

`init` writes `dashboards.model.ts` from the database. It is a first draft the app then owns.
Each `confirm:` line it prints is a decision for the user, not a warning to ignore.

## The tenant

The tenant is what keeps one customer's rows from another's: an organization, team, workspace
or account. `init --tenant auto` picks it when one table clearly is; when it stops, it lists
candidates as `--tenant key=column (table; ties N of M tables)`. Ask the user, naming the top two,
and say what each would mean ("each team sees only its own" vs "each workspace").

- A table tied **by its own column** (`project.organization_id`) gets `policy: "all"`: everyone in
  the tenant reads all of it. Ask whether that is true in the product. Often a sub-group (a team,
  a private project) should see less: that is a row policy.
- A table tied **through a join** (`task → project`) follows its parent's tenant and policy.
- A table with **no way to the tenant** is left out. Fine for auth tables (`session`,
  `account`, `verification`). For a real product table, it usually means a missing foreign key:
  say which, and leave it out until the app has one.
- A shared lookup (currencies, plans) can be added as `tenant: { shared: true }`.

## Row policies

When people in a tenant should not all see the same rows, give the source a rule over the
viewer instead of `"all"`:

```ts
policy: {
	rules: [
		{ when: { roles: ["admin"] }, allow: "all" }, // the first matching rule wins
		{ allow: { column: "owner_id", op: "equals", viewer: "id" } },
	],
}
// or by an attribute the viewer carries:
policy: { rules: [{ allow: { column: "team_id", op: "in", viewer: "attributes.teams" } }] }
```

The viewer's attributes come from `viewer(request)` (`references/auth.md`).

## Fields to keep back

Remove dimensions no dashboard should offer: emails, tokens, password hashes, free-text notes
(set `hidden: true` or delete them). Mark fields only some may see `sensitive: true` and answer
them in `access.sensitive`. Rename members in the product's words with `label`.

## Timestamps without a zone

A `timestamp` (no time zone) column is read as UTC. Ask what zone the app writes it in: most
ORMs write UTC, then the default is right.

## Access

`access.can(viewer, verb, resource)` answers every action; there is no default. A start that
matches most apps, to adjust to the app's roles:

```ts
const can: CanFn = (viewer, verb, resource) => {
	if (resource.kind === "member" || resource.kind === "source" || resource.kind === "records") return verb === "view";
	if (verb === "view") return true;
	const admin = viewer.roles?.some((r) => r === "owner" || r === "admin") === true;
	if (verb === "edit") return admin || resource.kind === "tenant" || (resource.kind === "dashboard" && resource.owner?.id === viewer.id);
	return admin; // manage
};
```

Everyone signed in views; anyone may make a dashboard and edit their own; admins edit all and
lock. Ask the user whether that fits.

## Then

`npx derive-dashboards check` proves the model against the database; `verify` proves the tenancy.
