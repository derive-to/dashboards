# Example: Formbricks

From a cold agent's install during the November 2026 eval. Shown for how it reasoned about
access; its dashboards and page are app-specific.

**Product.** Surveys and feedback. Customers are organizations; inside one, workspaces and
teams; members have roles (owner, manager, member, billing, dashboard_viewer).

**Where the customer comes from.** The URL: pages live under
`/organizations/[organizationId]/...`, and each loader checks the person's membership before
querying. So the page sends the organization as a header, and the viewer checks membership
(adapted to a plain function):

```ts
export const dashboardsViewer = async (request: Request) => {
	const session = await getSession();
	const organizationId = request.headers.get("x-organization");
	if (!session?.user || !organizationId) return null;
	const membership = await getMembershipByUserIdOrganizationId(session.user.id, organizationId);
	// Roles the app keeps out of data pages get no viewer.
	if (!membership?.accepted || membership.role === "dashboard_viewer" || membership.role === "billing") return null;
	return { id: session.user.id, tenant: { organization: organizationId }, roles: [membership.role] };
};
```

`getSession` and `getMembershipByUserIdOrganizationId` are the app's own helpers, the same
ones its API routes use.

**Who edits.** `can` lets owners and managers edit and manage; members edit only dashboards they
made, as the app lets members change only their own surveys.

**What it left for the human.** Members see organization-wide counts, while the app limits
some members to their workspaces. The agent named this in the PR as the open decision instead
of guessing a workspace policy.
