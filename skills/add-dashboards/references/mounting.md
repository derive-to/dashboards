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
found where `viewer(request)` can read it: the controller builds the fetch `Request`, so keep
the user in a `WeakMap` keyed by that `Request` and read it back in `viewer` (see
`examples/hoppscotch.md`), or call `dashboards.api` with `viewer` directly. The package is ESM; a CommonJS Nest app imports it as usual on Node 22.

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

`derive-dashboards/react/theme.css` sits in a cascade layer, so the app's own CSS wins. Find
out which kind of reset the app has before choosing the import:

- Tailwind 4, or a reset already in a layer: import `theme.css` and name the layer order once
  (`@layer theme, base, derive-dashboards, components, utilities;`, docs/filters.md).
- Tailwind 3 (its preflight is emitted outside any layer), or a bare `button { ... }`,
  `* { ... }` rule in the app's global styles: import `theme-unlayered.css` instead. With the
  layered file, those rules strip the chips' padding and borders and the filter bar reads as
  one run of words ("CreatedEach widget's own").

Then look at the filter bar and a card on screen, in light and dark: chips have borders, and
label and value are apart. Match the app's colours and dark mode through the `--dd-*` variables.
Map the variables under the same selectors the theme uses for dark (`:root[data-theme="dark"]`
and `:root.dark:not([data-theme="light"])`): a mapping on plain `:root` loses to them in dark.
An app's global `line-height` or font rules can also clip the large number on a number tile:
look at one on screen.
An app with no dark mode of its own keeps the dashboards light: set `data-theme="light"` on
`<html>`, or a stray `dark` class or OS setting turns only the dashboards dark.

## Another origin

When the page is served from a different origin than the handler (a separate front-end dev
server, a SPA on its own host), add the page's origin to `deriveDashboards({ trustedOrigins })`
and to the app's own CORS settings, with credentials if the session is a cookie. The handler
exposes its `dd-contract` header itself; if the app's CORS layer overwrites
`Access-Control-Expose-Headers`, keep `dd-contract` in its list, or the page shows "could not be
loaded". Proxying `/api/dashboards` through the page's own server avoids all of this.

## The client

`createDashboardsClient<typeof dashboards>()` (import the server's type only, never its code)
calls `/api/dashboards` on the page's origin. When the app keeps the current customer in the
URL, send it: `createDashboardsClient({ headers: () => ({ "x-tenant": orgId }) })`. The client
sends the browser's cookies and nothing else: when the app's own pages call its API with a
token instead (a bearer token kept in local storage, say), send that too, the way its own API
client does, or every tile answers UNAUTHORIZED.
