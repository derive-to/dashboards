// The Acme Tasks web app: the dashboards handler under /api/dashboards, a pretend sign-in that
// lets you be one of three people, and the built React page.
//
//   pnpm --filter example-acme build:web && pnpm --filter example-acme serve
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createTables } from "derive-dashboards";
import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { acmeDashboards, acmeStore, PEOPLE } from "./app.ts";
import { openDatabase, SEED_DAY } from "./db.ts";

const db = await openDatabase();
await createTables(acmeStore(db));
// The clock stands on the day the fake data was made, so every run shows the same numbers.
const kindsFile = new URL("../dist/client/renderer-kinds.json", import.meta.url);
const kinds: unknown = existsSync(kindsFile)
	? JSON.parse(readFileSync(kindsFile, "utf8"))
	: undefined;
const rendererKinds =
	Array.isArray(kinds) && kinds.every((kind): kind is string => typeof kind === "string")
		? kinds
		: undefined;
const dashboards = acmeDashboards(db, () => new Date(SEED_DAY), rendererKinds);

const app = new Hono();
app.all("/api/dashboards/*", (c) => dashboards.handler(c.req.raw));
app.get("/api/session", (c) => {
	const who = getCookie(c, "acme_person");
	return c.json({
		person: who ?? null,
		people: Object.entries(PEOPLE).map(([id, p]) => ({
			id,
			name: p.name,
			about: p.about,
			viewerId: p.viewer.id,
		})),
	});
});
app.post("/api/session", async (c) => {
	const { person } = await c.req.json<{ person: string }>();
	if (PEOPLE[person] === undefined) return c.json({ error: "No such person." }, 400);
	setCookie(c, "acme_person", person, { path: "/", httpOnly: true, sameSite: "Lax" });
	return c.json({ person });
});
app.use("/*", serveStatic({ root: join(import.meta.dirname, "..", "dist", "client") }));

const port = Number(process.env["PORT"] ?? 4317);
serve({ fetch: app.fetch, port }, (info) => {
	console.log(`Acme Tasks on http://localhost:${info.port}`);
});
