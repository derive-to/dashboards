# Mounting the handler

`dashboards.handler` is a fetch handler, `(request: Request) => Promise<Response>`, for every
path under `/api/dashboards` (change it with `basePath`). Mount it once, for GET and POST, where
the app's other API routes live. Tiles stream as NDJSON, so keep compression and response
buffering off this route.

Find a neighbouring API route and copy how it is declared, guarded and exported; the snippets
below are the bare shape.

Check the app's middleware covers the new route the way it covers its other API routes: an
auth middleware's matcher (Clerk's `clerkMiddleware` must run for `auth()` to work in the
handler), and that i18n or locale middleware does not rewrite `/api/dashboards`.

## Next.js App Router

`app/api/dashboards/[...all]/route.ts`:

```ts
import { dashboards } from "@/server/dashboards";
export const GET = (request: Request) => dashboards.handler(request);
export const POST = (request: Request) => dashboards.handler(request);
export const runtime = "nodejs";
```

## React Router 7 / Remix

A splat route (`api.dashboards.$.ts`) with `loader` and `action` both returning
`dashboards.handler(request)`. If the app serves its API from Hono inside the Remix server,
mount it there instead, like its other API routes.

## Hono

```ts
app.on(["GET", "POST"], "/api/dashboards/*", (c) => dashboards.handler(c.req.raw));
```

## Express, Fastify, plain Node

These hand you Node's request, not a fetch `Request`. Use the adapter the app already has for
another fetch handler (many apps mount better-auth with `toNodeHandler` from `better-auth/node`,
or use `@hono/node-server`'s `getRequestListener`). Without one, convert in the route: build a
`Request` from the method, the full URL and the headers, pass the body for POST, and stream the
`Response` body back. Keep every `Set-Cookie` header.

## NestJS

A controller with one catch-all route for every method, which turns Express's request into a
fetch `Request` (method, full URL, headers, the raw body for POST), awaits
`dashboards.handler`, and streams the `Response` back with its status and every header. Guard
it with the same guard the app's other controllers use, and put the signed-in user the guard
found where `viewer(request)` can read it (a header set by the controller, or `dashboards.api`
calls with `viewer`). The package is ESM; a CommonJS Nest app imports it as usual on Node 22.

## Next.js Pages Router

`pages/api/dashboards/[...all].ts`, with `export const config = { api: { bodyParser: false } }`
and the Node conversion above.

## A front end that is not React

Vue, Svelte or Angular apps render the dashboards as a React island: a component of the app's
own framework that lazily imports React and `derive-dashboards/react`, mounts
`<DashboardsProvider><Dashboard /></DashboardsProvider>` into its element, and unmounts it when
the component goes. Pass the current customer and the app's colour mode in as props. Keep the
island to the dashboards themselves; tabs, header and navigation stay the app's own components.

## Styles

`derive-dashboards/react/theme.css` sits in a cascade layer, so the app's own CSS wins. A
global reset or a broad selector (`button { ... }`, `* { ... }`) can then restyle the dashboards:
check the page against its screenshots, and narrow the app's rule or theme the dashboards
through the `--dd-*` variables (docs/filters.md). Match the app's colours and its dark mode
through those variables.

## The client

`createDashboardsClient<typeof dashboards>()` (import the server's type only, never its code)
calls `/api/dashboards` on the page's origin. When the app keeps the current customer in the
URL, send it: `createDashboardsClient({ headers: () => ({ "x-tenant": orgId }) })`.
