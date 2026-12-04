import type { PGlite } from "@electric-sql/pglite";
import { deriveDashboards, postgresConnection, postgresStore } from "derive-dashboards";
import { defineContext, type StandardSchemaV1, type ViewerFor } from "derive-dashboards/core";
import { parse } from "hono/utils/cookie";
import { DASHBOARDS } from "./dashboards.ts";
import { acmeModel } from "./model.ts";

/** The plans an invoice is on: what Acme's own plan picker offers. */
const PLANS = ["starter", "team", "business"] as const;

/** Acme's context: the plan its header's picker chose, or none. */
type AcmeContext = { plan?: (typeof PLANS)[number] };

/**
 * Acme's context checked as any Standard Schema library would (zod, valibot, arktype): an object
 * with an optional plan from the list, or nothing.
 */
const acmeContextSchema: StandardSchemaV1<AcmeContext, AcmeContext> = {
	"~standard": {
		version: 1,
		vendor: "acme",
		validate: (value) => {
			if (value === undefined) return { value: {} };
			const plan: unknown =
				typeof value === "object" && value !== null ? Reflect.get(value, "plan") : null;
			if (plan === undefined) return { value: {} };
			const known = PLANS.find((p) => p === plan);
			return known === undefined
				? { issues: [{ message: "Not a plan Acme offers.", path: ["plan"] }] }
				: { value: { plan: known } };
		},
	},
};

/** Pretend accounts. A real host builds the viewer from its own session. */
/** A viewer of Acme's model: its tenant key `org` is required, so a person without one does not compile. */
type AcmeViewer = ViewerFor<typeof acmeModel>;

export const PEOPLE: Record<string, { name: string; about: string; viewer: AcmeViewer }> = {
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
	agent: {
		name: "Research agent",
		about: "An agent acting for Ada",
		viewer: {
			id: "acme-agent",
			tenant: { org: "acme" },
			roles: ["admin"],
			agent: { for: "acme-u0" },
		},
	},
	hal: {
		name: "Hal",
		about: "Admin at Globex",
		viewer: { id: "globex-u0", tenant: { org: "globex" }, roles: ["admin"] },
	},
};

/** Who a request is: the pretend sign-in cookie, read with Hono's cookie parser. */
export function viewerOf(request: Request): AcmeViewer | null {
	const person = parse(request.headers.get("cookie") ?? "", "acme_person")["acme_person"];
	return PEOPLE[person ?? ""]?.viewer ?? null;
}

/** Acme's tables, read by the engine: one snapshot per request through a PGlite transaction. */
export function acmeConnection(db: PGlite) {
	return postgresConnection({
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
}

/** Where Acme keeps stored dashboards: the library's own dd_ tables, in the same database. */
export function acmeStore(db: PGlite) {
	return postgresStore({
		run: async (text, params) => (await db.query<Record<string, unknown>>(text, [...params])).rows,
		transaction: (fn) =>
			db.transaction((tx) =>
				fn(
					async (text, params) => (await tx.query<Record<string, unknown>>(text, [...params])).rows,
				),
			),
	});
}

/** The dashboards handler for Acme over one database. `now` is pinned in tests. */
export function acmeDashboards(db: PGlite, now?: () => Date, rendererKinds?: readonly string[]) {
	return deriveDashboards({
		model: acmeModel,
		viewer: viewerOf,
		// Everyone views and reads the model's fields; admins edit and manage dashboards.
		access: {
			can: (viewer, verb, resource) =>
				verb === "view" || resource.kind === "source" || resource.kind === "member"
					? verb === "view"
					: viewer.roles?.includes("admin") === true,
		},
		connections: { main: acmeConnection(db) },
		// Acme's own plan picker, built on the context: every invoice tile reads the plan picked.
		context: defineContext({ schema: acmeContextSchema }),
		compose: {
			required: ({ context }) =>
				context.plan === undefined
					? []
					: [
							{
								on: "invoice",
								filter: { member: "invoice.plan", op: "in", values: [context.plan] },
							},
						],
		},
		database: acmeStore(db),
		queryLog: true,
		dashboards: DASHBOARDS,
		...(rendererKinds === undefined ? {} : { rendererKinds }),
		// Seals drill links and records cursors, so a link still opens after a restart and on
		// another instance. A real app reads its own from the environment; this one is a sample's.
		secret: process.env["ACME_SECRET"] ?? "acme-sample-secret-not-for-production",
		time: { timezone: "America/New_York" },
		// Pages served from elsewhere (another port in development) that may call this handler.
		trustedOrigins: (process.env["ACME_TRUSTED_ORIGINS"] ?? "").split(",").filter(Boolean),
		...(now === undefined ? {} : { now }),
	});
}
