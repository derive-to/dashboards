import type { Viewer } from "@derive-to/dashboards-core";
import { defineModel } from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";

/**
 * A page of rows is ordered by the source's own order (its `records.order`, else newest first
 * by its time field) and then by its key. So a row's place follows those fields' values, and a
 * viewer kept from one of them is refused the rows, though no column of the page shows it. The
 * law that nothing is learned from an order is `column-access.laws.test.ts`; these are the two
 * orders a model does not write down.
 */
const model = defineModel({
	version: 1,
	sources: {
		/** Ordered by its time field, which is sensitive. */
		visit: {
			table: "visit",
			in: "main",
			key: ["id"],
			time: "at",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				page: { kind: "string", column: "page", collation: "binary" },
				at: { kind: "time", column: "at", storage: "timestamptz", sensitive: true },
			},
		},
		/** Keyed by a column a sensitive field reads. */
		member: {
			table: "member",
			in: "main",
			key: ["email"],
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				tier: { kind: "string", column: "tier", collation: "binary" },
				email: { kind: "string", column: "email", collation: "binary", sensitive: true },
			},
		},
	},
});

const VIEWERS: Record<string, Viewer> = {
	allowed: { id: "u1", roles: ["finance"] },
	refused: { id: "u2", roles: ["success"] },
};

const db = new PGlite();
beforeAll(async () => {
	await db.exec(`CREATE TABLE visit (id text PRIMARY KEY, page text, at timestamptz);
		INSERT INTO visit VALUES ('v1', 'home', '2026-11-03T10:00:00Z'), ('v2', 'pricing', '2026-11-01T10:00:00Z'), ('v3', 'docs', '2026-11-02T10:00:00Z');
		CREATE TABLE member (email text PRIMARY KEY, tier text);
		INSERT INTO member VALUES ('zoe@guests.test', 'gold'), ('abe@guests.test', 'plain');`);
});
afterAll(() => db.close());

const dash = deriveDashboards({
	model,
	viewer: (request: Request) => VIEWERS[request.headers.get("x-viewer") ?? ""] ?? null,
	access: {
		can: () => true,
		sensitive: (viewer: Viewer) => viewer.roles?.includes("finance") === true,
	},
	connections: {
		main: postgresConnection({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		}),
	},
});

type Page = { rows?: unknown[][]; columns?: { member: string }[]; error?: { message: string } };

async function rowsOf(source: string, viewer: string): Promise<{ status: number; body: Page }> {
	const query = {
		kind: "aggregate",
		source,
		measures: [{ id: "m1", measure: `${source}.count` }],
	};
	const response = await dash.handler(
		new Request("http://app.test/api/dashboards/query/records", {
			method: "POST",
			headers: { "x-viewer": viewer },
			body: JSON.stringify({ query }),
		}),
	);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the endpoint's answer, read field by field
	return { status: response.status, body: (await response.json()) as Page };
}

describe("rows ordered by a field their viewer is kept from", () => {
	it.each([
		["newest first by a sensitive time field", "visit", '"visit.at" is sensitive.'],
		["by a key a sensitive field reads", "member", '"member.email" is sensitive.'],
	])("are refused, though no column shows it: %s", async (_what, source, message) => {
		const refused = await rowsOf(source, "refused");
		expect(refused.status).toBe(403);
		expect(refused.body.error?.message).toBe(message);
	});

	it("are listed to a viewer the host allows the field, in that order, without it as a column", async () => {
		const visits = await rowsOf("visit", "allowed");
		expect(visits.body.columns?.map((column) => column.member)).toEqual(["visit.page"]);
		expect(visits.body.rows).toEqual([["home"], ["docs"], ["pricing"]]);
		const members = await rowsOf("member", "allowed");
		expect(members.body.columns?.map((column) => column.member)).toEqual(["member.tier"]);
		expect(members.body.rows).toEqual([["plain"], ["gold"]]);
	});
});
