// The Acme Tasks web app: the dashboards handler under /api/dashboards, a pretend sign-in that
// lets you be one of three people, and the built React page.
//
//   pnpm --filter example-acme build:web && pnpm --filter example-acme serve
import { join } from "node:path";
import type { Viewer } from "@derive-dashboards/core";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { deriveDashboards, postgresSource } from "derive-dashboards";
import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { OVERVIEW } from "./dashboards.ts";
import { openDatabase } from "./db.ts";
import { acmeModel } from "./model.ts";

/** Pretend accounts. A real host builds the viewer from its own session. */
export const PEOPLE: Record<string, { name: string; about: string; viewer: Viewer }> = {
	ada: {
		name: "Ada",
		about: "Admin at Acme",
		viewer: { id: "acme-u0", tenant: { org: "acme" }, roles: ["admin"] },
	},
	grace: {
		name: "Grace",
		about: "Design team at Acme",
		viewer: { id: "acme-u3", tenant: { org: "acme" }, roles: [], attributes: { team: "design" } },
	},
	hal: {
		name: "Hal",
		about: "Admin at Globex",
		viewer: { id: "globex-u0", tenant: { org: "globex" }, roles: ["admin"] },
	},
};

const db = await openDatabase();

const dashboards = deriveDashboards({
	model: acmeModel,
	viewer: (request) => {
		const who = /acme_person=(\w+)/u.exec(request.headers.get("cookie") ?? "")?.[1];
		return who === undefined ? null : (PEOPLE[who]?.viewer ?? null);
	},
	access: { can: () => true },
	sources: {
		main: postgresSource({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
			transaction: (fn) =>
				db.transaction((tx) =>
					fn(
						async (text, params) =>
							(await tx.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
					),
				),
		}),
	},
	dashboards: [OVERVIEW],
	time: { timezone: "America/New_York" },
});

const app = new Hono();
app.all("/api/dashboards/*", (c) => dashboards.handler(c.req.raw));
app.get("/api/session", (c) => {
	const who = getCookie(c, "acme_person");
	return c.json({
		person: who ?? null,
		people: Object.entries(PEOPLE).map(([id, p]) => ({ id, name: p.name, about: p.about })),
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
