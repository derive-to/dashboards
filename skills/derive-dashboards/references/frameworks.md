# Mounting the handler

`dashboards.handler` is a fetch handler, `(request: Request) => Promise<Response>`, for every
path under `/api/dashboards` (change it with `basePath`). Mount it once, for every method, behind
nothing that rewrites the body. Tiles stream as NDJSON: no response buffering or compression
middleware on this route.

## Next.js (App Router)

`app/api/dashboards/[...all]/route.ts`:

```ts
import { dashboards } from "@/server/dashboards";

export const GET = (request: Request) => dashboards.handler(request);
export const POST = (request: Request) => dashboards.handler(request);
export const runtime = "nodejs"; // the pg pool needs Node
```

Pages Router: `pages/api/dashboards/[...all].ts` with `export default toNodeHandler(dashboards.handler)`
and `export const config = { api: { bodyParser: false } }`.

## Hono

```ts
app.on(["GET", "POST"], "/api/dashboards/*", (c) => dashboards.handler(c.req.raw));
```

## Express

```ts
import { toNodeHandler } from "derive-dashboards";

app.all("/api/dashboards/*splat", toNodeHandler(dashboards.handler)); // Express 5
app.all("/api/dashboards/*", toNodeHandler(dashboards.handler)); // Express 4
```

Mount it before or after `express.json()`: `toNodeHandler` reads a parsed body when there is one.

## Fastify

```ts
import { toNodeHandler } from "derive-dashboards";

const handle = toNodeHandler(dashboards.handler);
app.all("/api/dashboards/*", async (req, reply) => {
	reply.hijack();
	await handle(Object.assign(req.raw, { body: req.body }), reply.raw);
});
```

## TanStack Start

`src/routes/api/dashboards/$.ts`:

```ts
import { createFileRoute } from "@tanstack/react-router";
import { dashboards } from "@/server/dashboards";

export const Route = createFileRoute("/api/dashboards/$")({
	server: { handlers: { GET: ({ request }) => dashboards.handler(request), POST: ({ request }) => dashboards.handler(request) } },
});
```

## React Router 7 / Remix

`app/routes/api.dashboards.$.ts`:

```ts
export const loader = ({ request }: { request: Request }) => dashboards.handler(request);
export const action = ({ request }: { request: Request }) => dashboards.handler(request);
```

## SvelteKit, Nuxt, Elysia, Bun, Deno, Workers

Each hands you a `Request`: pass it to `dashboards.handler` and return the `Response`
(SvelteKit `+server.ts` `GET`/`POST`; Nuxt `toWebRequest(event)`; Bun/Deno `fetch`).

## The client

`createDashboardsClient<typeof dashboards>()` calls `/api/dashboards` on the page's own origin.
To send the tenant picked in the page, `headers: () => ({ "x-tenant": teamId })`
(`references/auth.md`). Another origin or base path: `createDashboardsClient({ baseURL: "https://api.example.com/api/dashboards" })`
and add that origin to the server's `trustedOrigins`.
