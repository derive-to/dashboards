import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { serve } from "@hono/node-server";
import {
	createTables,
	deriveDashboards,
	postgresConnection,
	postgresStore,
} from "derive-dashboards";
import { build } from "esbuild";
import { document, model, widgetKinds } from "./model.ts";

const db = new PGlite();
const database = postgresStore({
	run: async (text, params) => (await db.query<Record<string, unknown>>(text, [...params])).rows,
	transaction: (fn) =>
		db.transaction((tx) =>
			fn(async (text, params) => (await tx.query<Record<string, unknown>>(text, [...params])).rows),
		),
});
await createTables(database);
const main = postgresConnection({
	run: async (text, params) =>
		(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
	transaction: (fn) =>
		db.transaction((tx) =>
			fn(
				async (text, params) =>
					(await tx.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
			),
		),
});
const port = 47329;
const origin = `http://127.0.0.1:${port}`;
const dashboard = deriveDashboards({
	basePath: "/api",
	model,
	database,
	widgetKinds,
	connections: { main },
	dashboards: [{ key: "cutback", document }],
	secret: randomBytes(48).toString("hex"),
	time: { timezone: "America/New_York" },
	viewer: () => ({ id: "sample", roles: ["reader"], tenant: {} }),
	access: { can: (_viewer, verb) => verb === "view" },
	trustedOrigins: [origin],
});
const bundle = await build({
	entryPoints: ["screen.tsx"],
	bundle: true,
	write: false,
	outdir: "out",
	jsx: "automatic",
	format: "esm",
	define: { "process.env.NODE_ENV": '"production"' },
});
const html = `<!doctype html><html lang="en" data-theme="dark"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cutback · Daily vs Free Play</title><link rel="stylesheet" href="/screen.css">
<div id="root"></div><script type="module" src="/screen.js"></script></html>`;
serve({
	port,
	hostname: "127.0.0.1",
	fetch: (request) => {
		const { pathname } = new URL(request.url);
		if (pathname.startsWith("/api/")) return dashboard.handler(request);
		if (pathname === "/")
			return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
		const file = bundle.outputFiles.find((f) => f.path.endsWith(pathname));
		return file === undefined
			? new Response(null, { status: 404 })
			: new Response(file.text, {
					headers: { "content-type": pathname.endsWith(".css") ? "text/css" : "text/javascript" },
				});
	},
});
