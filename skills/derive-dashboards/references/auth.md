# The viewer, from the app's sign-in

`viewer(request)` says who a request is, or `null` when nobody is signed in. With tenant keys in
the model, the viewer carries one value per key. A person signed in **without** a tenant picked
(no active organization yet) is `null`, never a viewer without a tenant: both helpers below
return `null` for a missing or empty tenant value on their own.

Two helpers come with `derive-dashboards`:

- `betterAuthViewer(auth, options)` for better-auth.
- `sessionViewer(read, to)` for anything else: `read(request)` finds the session (null when
  signed out), `to(session)` returns `{ id, tenant?, roles?, attributes? }`. An error while
  reading the session is not turned into "signed out": it answers 500, so a broken session store
  is seen.

Roles feed `access.can`; attributes feed row policies (`viewer: "attributes.team"` in a rule).

## better-auth

```ts
import { betterAuthViewer } from "derive-dashboards";
import { auth } from "./auth"; // the app's betterAuth({...})

// With the organization plugin: the tenant is the session's active organization.
viewer: betterAuthViewer(auth, { tenant: "organization" }),

// The member's role in that organization, for `can`:
viewer: betterAuthViewer(auth, {
	tenant: "organization",
	roles: (s) => [String(s.session.activeOrganizationRole ?? "member")],
}),
```

Without the organization plugin and with tenant keys, pass `tenant: (s) => ({ team: s.user.teamId })`.
An app of one tenant leaves `tenant` out.

## Clerk

Next.js (App Router), in the route handler's module:

```ts
import { auth } from "@clerk/nextjs/server";
import { sessionViewer } from "derive-dashboards";

viewer: sessionViewer(
	() => auth(),
	(a) => ({ id: a.userId, tenant: { organization: a.orgId }, roles: a.orgRole ? [a.orgRole] : [] }),
),
```

`auth()` answers with `userId: null` when signed out; `sessionViewer` turns that into `null`.
Express: `getAuth(req)` needs Express's request, so read it in the route and pass the viewer to
`dashboards.api` calls, or use `@clerk/backend`'s `authenticateRequest({ request })` in `read`.

## Auth.js (NextAuth v5)

```ts
import { auth } from "@/auth"; // export const { auth } = NextAuth({...})
import { sessionViewer } from "derive-dashboards";

viewer: sessionViewer(
	() => auth(),
	(s) => ({ id: s.user?.id, tenant: { organization: s.user?.organizationId } }),
),
```

Auth.js keeps no organization of its own: the tenant comes from the app's session callback
(add it to the session there) or from a lookup in `to`, which may be async.

## Supabase

```ts
import { createServerClient, parseCookieHeader } from "@supabase/ssr";
import { sessionViewer } from "derive-dashboards";

const supabaseFor = (request: Request) =>
	createServerClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
		cookies: { getAll: () => parseCookieHeader(request.headers.get("cookie") ?? ""), setAll: () => {} },
	});

viewer: sessionViewer(
	async (request) => (await supabaseFor(request).auth.getUser()).data.user,
	(user) => ({ id: user.id, tenant: { organization: user.app_metadata["organization_id"] } }),
),
```

Use `getUser()` (checked with Supabase), not `getSession()` (read from the cookie alone).

## Anything else (Lucia, WorkOS, the app's own sessions)

Find where the app's API routes read the signed-in person (a `getCurrentUser`, a middleware
that sets `req.user`) and call the same thing in `read`. Never decode a cookie or JWT yourself
when the app has a function for it.

## Check it

`npx derive-dashboards verify` proves the model keeps tenants apart; it cannot see the viewer.
Sign in as two people of different tenants (or call `dashboards.api.meta({ request })` with each
one's cookie) and check each sees only their own numbers.
