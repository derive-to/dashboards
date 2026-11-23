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

These hand you Node's request, not a fetch `Request`. Use `nodeHandler` from
`derive-dashboards/node`: it builds the `Request` (the full URL, every header, the body whether
it is still a stream or `express.json()` already read it onto `req.body`), streams the answer
back a tile at a time, and stops the queries when the client goes away. Do not convert by hand.

```ts
import { nodeHandler } from "derive-dashboards/node";

app.use("/api/dashboards", nodeHandler(dashboards)); // Express
createServer(nodeHandler(dashboards)); // node:http
```

Behind a proxy you run that sets `x-forwarded-proto` and `x-forwarded-host`, pass
`{ trustProxy: true }`; without it those headers are ignored, since any client can send them
and the handler compares the URL's origin with the browser's. Where the app's own middleware
has already signed the user in (`req.user`, `req.session`), `viewer(request)` reads it off the
Node request with `nodeRequest(request)` from the same entry, instead of checking the session
again. `nodeHandler` has been run on Express 4 and 5 and on `node:http`. On Fastify, which
parses the body onto its own request and not Node's, use the adapter the app already has for
another fetch handler, or build the `Request` in the route from the method, the full URL, the
headers and `request.body`, and stream the `Response` back with every `Set-Cookie` header.

## NestJS

A controller with one catch-all route for every method, which hands Express's request and
response to `nodeHandler(dashboards)` from `derive-dashboards/node` (`@Req() req, @Res() res`;
it builds the fetch `Request` and streams the answer back with its status and every header).
Guard it with the same guard the app's other controllers use. The guard leaves the signed-in
user on Express's request (`req.user`), and `viewer(request)` reads it there with
`nodeRequest(request)?.user` (`nodeRequest` is exported beside `nodeHandler`); or call
`dashboards.api` with `viewer` directly. (`examples/hoppscotch.md` predates `nodeHandler`: its
controller builds the fetch `Request` by hand and keeps the user in a `WeakMap` keyed by it.) The package is ESM; a CommonJS Nest app imports it as usual on Node 22.

## Next.js Pages Router

`pages/api/dashboards/[...all].ts`, exporting `nodeHandler(dashboards)` from
`derive-dashboards/node` as the route's default. The body parser may stay on (the handler reads
`req.body`) or be turned off with `export const config = { api: { bodyParser: false } }`.

## A front end that is not React

A Vue 3 app uses `derive-dashboards/vue` (`docs/vue.md`): `DashboardsProvider`, `Dashboard` and
`DashboardList` as Vue components, with the React components' props in kebab case and callbacks
as listeners (`@view-change`, `@open`). They draw the React dashboards in an element of the Vue
page and load React when the first is shown, so `react` and `react-dom` are installed but not in
the page's first load. Do not write an island by hand. Give the provider `navigate`
(`(href) => router.push(href)`) so links go through vue-router, keep the view in a `shallowRef`
set whole from `@view-change`, and put one provider around the page that holds the list and the
dashboard. Tabs, header and navigation stay the app's own components.

Svelte or Angular apps render the dashboards as a React island: a component of the app's own
framework that lazily imports React and `derive-dashboards/react`, mounts
`<DashboardsProvider><Dashboard /></DashboardsProvider>` into its element, and unmounts it when
the component goes. Pass the current customer and the app's colour mode in as props. Keep the
island to the dashboards themselves.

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
client does, or every tile answers UNAUTHORIZED. To send a viewer whose session ended to the
app's sign-in page, pass `onSignedOut`: `createDashboardsClient({ onSignedOut: () =>
location.assign("/sign-in") })`. It is called once when a request finds the viewer signed out
(the handler's own 401, or a sign-in layer's redirect in front of it).
