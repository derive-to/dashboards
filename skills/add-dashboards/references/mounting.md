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

## Next.js Pages Router

`pages/api/dashboards/[...all].ts`, with `export const config = { api: { bodyParser: false } }`
and the Node conversion above.

## The client

`createDashboardsClient<typeof dashboards>()` (import the server's type only, never its code)
calls `/api/dashboards` on the page's origin. When the app keeps the current customer in the
URL, send it: `createDashboardsClient({ headers: () => ({ "x-tenant": orgId }) })`.
