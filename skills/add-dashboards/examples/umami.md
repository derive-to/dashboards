# Example: Umami (owned by a person or a team)

From an agent's install on Umami (MIT) during the November 2026 eval, scored 76/100. Shown for
the access shape; the notes at the end say what the reviewer marked down.

**Customers and questions.** People and teams track their websites. "How many visitors and page
views this month?", "Which pages and referrers bring them?", "What events and revenue?"

**Access map.** There is no organization: a website belongs to a person or to a team.

| Rule | The app's code |
| --- | --- |
| A person reads websites they own or whose team they are in | `getAllUserWebsitesIncludingTeamAccess`, `src/queries/prisma/website.ts:134` |
| Every website route re-checks with the permission function | `canViewWebsite` / `canViewBatchWebsites`, `src/permissions/website.ts:16-129` |
| Admins read every website | `website.ts:16` |
| Deleted websites are hidden | `deletedAt: null` in the same queries |

So there is no tenant; every source has a row policy over the website ids the viewer may read,
built by the app's own permission function:

```ts
async function viewer(request: Request): Promise<Viewer | null> {
	const auth = await checkAuth(request); // the session check every Umami API route makes
	if (!auth?.user || auth.authType === "share" || auth.twoFactorSetupPending) return null;
	const { user } = auth;
	return {
		id: user.id,
		roles: [user.isAdmin ? "admin" : user.role],
		attributes: { websites: user.isAdmin ? [] : await viewableWebsiteIds(auth, user.id) },
	};
}
// viewableWebsiteIds: the candidates the website list reads, narrowed by canViewBatchWebsites.

// each source:
policy: { rules: [
	{ when: { roles: ["admin"] }, allow: "all" },
	{ allow: { column: "website_id", op: "in", viewer: "attributes.websites" } },
] },
```

Without a tenant, stored dashboards are one list, so `can` scopes them by owner: built-ins are
readable by everyone and changed by admins; a saved dashboard belongs to the person who made it.

**What the reviewer marked down, and how to do it better.**
- The model's own SQL lacked the app's `deleted_at` filter, so admins counted deleted sites:
  copy every always-on filter (`references/modelling.md`).
- "Sales" counted every currency while "Revenue" summed only USD: never mix units across
  sibling tiles.
- The stored-dashboard check used an id that did not exist: save a real dashboard as one person
  and try it as the other.
- Revenue was checked with hand-written SQL, and only the top 3 rows: call the app's function,
  compare every row.
- Dashboards were listed in a column beside the app's sidebar: use the app's tabs.
