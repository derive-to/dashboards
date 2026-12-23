import { PGlite } from "@electric-sql/pglite";
import { serve } from "@hono/node-server";
import { createTables } from "derive-dashboards";
import { build } from "esbuild";
import { billingApp } from "./billing/app.ts";
import { goalApp } from "./goal/app.ts";
import { storeOf } from "./host.ts";
import { newsApp } from "./news/app.ts";
import { type Asked, storiesOf } from "./news/stories.ts";
import { wardApp } from "./ward/app.ts";

const db = new PGlite();
await createTables(storeOf(db));
const apps = new Map(
	Object.entries({
		ward: wardApp(db),
		goal: goalApp(db),
		news: newsApp(db),
		billing: billingApp(db),
	}),
);
const bundle = await build({
	entryPoints: ["page.tsx"],
	bundle: true,
	write: false,
	outdir: "out",
	jsx: "automatic",
	format: "esm",
	define: { "process.env.NODE_ENV": '"production"' },
});
const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Widgets of your own</title><link rel="stylesheet" href="/page.css">
<div id="root"></div><script type="module" src="/page.js"></script></html>`;
const TYPES = { css: "text/css", js: "text/javascript" };

serve({
	port: 47330,
	hostname: "127.0.0.1",
	fetch: (request) => {
		const { pathname, searchParams } = new URL(request.url);
		const app = pathname.startsWith("/api/") ? apps.get(pathname.split("/")[2] ?? "") : undefined;
		if (app !== undefined) return app.handler(request);
		if (pathname === "/news/stories")
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a local sample, asked only by its own page
			return Response.json(storiesOf(JSON.parse(searchParams.get("asked") ?? "{}") as Asked));
		const file = bundle.outputFiles.find((made) => made.path.endsWith(pathname));
		if (pathname === "/" || file === undefined)
			return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
		const type = pathname.endsWith(".css") ? TYPES.css : TYPES.js;
		return new Response(file.text, { headers: { "content-type": type } });
	},
});
