# Access patterns

The shapes real apps use to decide who sees what, how to spot each in the code, and how each
becomes the viewer and the model. Most apps combine two or three.

## Where the current customer comes from

**In the session.** The session carries the active customer (better-auth's organization plugin
sets `session.activeOrganizationId`; some apps store `currentTeamId` on the user). Spot it: the
app's queries read the id from the session, not from the URL. The viewer reads it the same way:

```ts
viewer: async (request) => {
	const session = await auth.api.getSession({ headers: request.headers });
	const org = session?.session.activeOrganizationId;
	if (!session || !org) return null; // signed out, or no organization picked yet
	return { id: session.user.id, tenant: { org }, roles: [await roleIn(org, session.user.id)] };
},
```

**In the URL or a switcher.** Pages live under `/o/[orgUrl]/...` or `/teams/[id]`, or a team
switcher writes a cookie. Spot it: the page loader takes the id from params and checks
membership before querying. The page sends the current customer with every dashboards request,
and the viewer checks membership itself, because anyone can send any header:

```ts
// page
const client = createDashboardsClient<typeof dashboards>({ headers: () => ({ "x-tenant": org.id }) });
// server
viewer: async (request) => {
	const session = await getSession(request);
	const org = request.headers.get("x-tenant");
	if (!session || !org) return null;
	const member = await findMembership({ userId: session.user.id, orgId: org }); // the app's own
	if (!member) return null; // a customer they do not belong to: no viewer at all
	return { id: session.user.id, tenant: { org }, roles: [member.role] };
},
```

Give the provider `viewerKey={`${user.id}:${org.id}`}`, so switching customers starts a fresh
cache.

**Membership kept by the sign-in service.** Clerk, WorkOS or Auth0 organizations: the service
puts the active organization and the person's role in the session, and has already checked the
person belongs to it. Read them from the service's own helper (`auth()` gives `orgId` and
`orgRole`); there is no membership table to query. A person with no active organization is no
viewer. This is the most common shape in multi-tenant apps.

**One customer per person.** Each person belongs to exactly one account (a personal app, or one
company per login). The tenant is the person or their account (`tenant: { keys: ["user"] }`,
each source tied by its user column or through a join to one that has it); read it from the
session. Check which rows the app shows a person: the ones they own, or also ones they take
part in (bookings where they are a guest), and say which the dashboards count. Times are each
person's own: set the dashboard's time zone to the one the app shows them, and say in the PR
that people in other zones see weeks in that zone (the library does not read a viewer's own
zone yet).

**One customer for the whole app.** An internal tool or a single-company deployment: no tenant
at all. Leave `tenant` out of the model; the viewer is just `{ id }`.

**Owned by a person or by a team, with no customer table.** Things (websites, projects) belong
to a user or to a team the user is in, and nothing groups them further. There is no tenant to
declare: give every source a row policy over the ids the viewer may read, built in the viewer
with the app's own permission function (`canViewBatch...`), passed as an attribute:

```ts
// viewer: attributes: { websites: await idsTheAppLetsThemView(user) }
policy: { rules: [
	{ when: { roles: ["admin"] }, allow: "all" },
	{ allow: { column: "website_id", op: "in", viewer: "attributes.websites" } },
] },
```

Without a tenant, stored dashboards are not split by customer: every saved dashboard is in one
list. Scope them in `access.can` by owner (`resource.owner?.id === viewer.id` for view, edit and
manage of stored ones), and prove it (`references/proof.md`, step 4).

## Levels inside a customer

**Teams or workspaces inside an organization.** Members see only the teams they belong to;
owners and admins see all. Spot it: list queries filter `teamId: { in: myTeamIds }` unless the
role is admin. The tenant stays the organization, and a row policy narrows within it, using
an attribute the viewer carries:

```ts
// viewer: attributes: { teams: memberships.map((m) => m.teamId) }
policy: { rules: [
	{ when: { roles: ["OWNER", "ADMIN"] }, allow: "all" },
	{ allow: { column: "teamId", op: "in", viewer: "attributes.teams" } },
] },
```

**Rows a person owns.** "My documents", "my bookings": the list filters `userId = me`.
`{ allow: { column: "userId", op: "equals", viewer: "id" } }`. Check whether admins see
everyone's, and say so with a `when: { roles: [...] }` rule first.

**Rows shared with a person.** Recipients, invitees, collaborators: visibility comes from a
join table. Model the shared table as its own source tied through the parent, or leave it out
of the dashboards; do not widen the parent's policy to cover it.

## Roles and what they may do

Follow the code path, not the schema. A role can live in two places (a `role` on the user and
another on the membership); find which one the app's own checks read (the `isOwner` or
`canInvite` that guards the page) and mirror that one. If the two disagree in the data, say so.

`access.can(viewer, verb, resource)` is separate from which rows are seen: it decides who views
a dashboard, who edits, who manages, and which fields a person may build widgets from. Copy the
app's role checks: if only admins change settings in the app, only admins edit dashboards.
Roles that the app keeps out of data pages (billing-only, guest, viewer-of-one-room) get no
viewer at all, or a `can` that refuses.

## Things that look like customers and are not

- The sign-in library's own tables: OAuth `Account` rows, `Session`, verification tokens.
- Billing objects (a plan or subscription table): many tables point at them, but they are how
  a customer pays, not who they are. Check which id the list pages filter by.
- A one-to-one settings or billing table keyed by the customer's id: it belongs to a
  customer; it is not one.
