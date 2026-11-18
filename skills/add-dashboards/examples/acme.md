# Example: Acme Tasks

The library's own sample app (`examples/acme`, MIT), worked through the phases. It is small on
purpose, so each decision is easy to see.

**1. Product.** A project tool. Customers are workspaces (`org_id`); inside a workspace, people
belong to a team, and projects belong to a team.

**2. Access map.** Acme is a made-up sample with no list pages of its own, so its rules come
from the comment at the top of its model. In a real app, each row cites the `file:line` of the
check or query that enforces it.

| Rule | In a real app you would find it in |
| --- | --- |
| A person sees only their own workspace | the filter every list query adds (`org_id = current workspace`) |
| Admins see every project in the workspace | the project list skipping its team filter for admins |
| Everyone else sees their own team's projects | the project list filtering by the person's team |
| A task is visible when its project is | tasks only ever listed inside a project |
| Invoices are for admins | an admin-only billing page |
| Everyone sees the people list | a people page with no filter beyond the workspace |

**3. Shortlist.** Tasks (thousands, a `created_at`, a status and a priority with a handful of
values each); invoices (amounts in cents, an issue date). Projects and people are for
breakdowns only.

**4. The model, rule by rule** (`examples/acme/src/model.ts`):

```ts
tenant: { keys: ["org"] },
policies: {
	teamProjects: { rules: [
		{ when: { roles: ["admin"] }, allow: "all" },                                // admins: every project
		{ allow: { column: "team", op: "equals", viewer: "attributes.team" } },      // others: their team's
	] },
	adminsOnly: { rules: [{ when: { roles: ["admin"] }, allow: "all" }] },       // invoices
},
// person:  tenant: { columns: { org: "org_id" } }, policy: "all"
// project: tenant: { columns: { org: "org_id" } }, policy: "teamProjects"
// task:    tenant: { via: "project" },              policy: { via: "project" }
// invoice: tenant: { columns: { org: "org_id" } }, policy: "adminsOnly"
```

**5. Dashboards.** One, "Team overview" (`examples/acme/src/dashboards.ts`): open tasks and hours
against the 30 days before, tasks created per week, tasks by status, hours by assignee, revenue
by month (empty for non-admins, by the invoice policy).

**6. Viewer.** The sample signs people in with a cookie; the viewer maps each person to
`{ id, tenant: { org }, roles, attributes: { team } }`, the values the access map uses
(`examples/acme/src/app.ts`).

**7. Proof.** `examples/acme/test/tenancy.test.ts` changes every row a person must not see in a
second database (another workspace's rows, and for a team member, other teams' projects) and
checks that every tile, the rows behind it and the filter values come out the same.
