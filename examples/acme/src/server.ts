// The Acme Tasks web app: the dashboards handler under /api/dashboards, a pretend sign-in that
// lets you be one of three people, and the built React page.
//
//   pnpm --filter example-acme build:web && pnpm --filter example-acme serve
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createTables } from "derive-dashboards";
import { dashOptionsSchema } from "derive-dashboards/core/schema";
import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { acmeDashboards, acmeStore, PEOPLE, viewerOf } from "./app.ts";
import { openDatabase, SEED_DAY } from "./db.ts";
import { PROPOSAL_VIEWER } from "./suggestion-contract.ts";
import { sampleSuggestions, suggestionEndpoint } from "./suggestions.ts";

function readRendererKinds() {
	const file = new URL("../dist/client/renderer-kinds.json", import.meta.url);
	if (!existsSync(file)) return;
	let kinds: readonly string[] | undefined;
	try {
		const input: unknown = JSON.parse(readFileSync(file, "utf8"));
		kinds = dashOptionsSchema.shape.rendererKinds.parse(input);
	} catch {
		console.warn("Acme could not read renderer-kinds.json. Chart support is unknown.");
	}
	return kinds;
}

const db = await openDatabase();
await createTables(acmeStore(db));
// The clock stands on the day the fake data was made, so every run shows the same numbers.
const dashboards = acmeDashboards(db, () => new Date(SEED_DAY), readRendererKinds());

const app = new Hono();
if (process.env["ACME_SUGGESTIONS"] === "1") {
	const suggest = suggestionEndpoint(dashboards, sampleSuggestions);
	app.get("/api/acme/suggest", (c) => {
		const viewer = viewerOf(c.req.raw);
		return viewer !== null && viewer.agent === undefined ? c.body(null, 204) : c.body(null, 403);
	});
	app.post("/api/acme/suggest", (c) => suggest(c.req.raw));
}
app.all("/api/dashboards/*", (c) => {
	const viewer = c.req.header(PROPOSAL_VIEWER);
	if (viewer !== undefined && viewer !== viewerOf(c.req.raw)?.id)
		return c.json(
			{
				error: {
					code: "DRAFT_CONFLICT",
					message: "The active account changed. Open a new suggestion.",
				},
			},
			409,
		);
	return dashboards.handler(c.req.raw);
});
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
app.use(
	"/*",
	serveStatic({
		root: join(import.meta.dirname, "..", "dist", "client"),
		onFound: (path, context) => {
			// A new build replaces its hashed chunks. Reloads need the HTML from that build.
			if (path.endsWith(".html")) context.header("Cache-Control", "no-store");
		},
	}),
);

const port = Number(process.env["PORT"] ?? 4317);
serve({ fetch: app.fetch, port }, (info) => {
	console.log(`Acme Tasks on http://localhost:${info.port}`);
});
