import type { Viewer } from "@derive-to/dashboards-core";
import { defineModel } from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";

/**
 * A page of rows is ordered by the source's own order (its `records.order`, else newest first
 * by its time field) and then by its key. So a row's place follows those fields' values. The
 * law that nothing is learned from an order is `column-access.laws.test.ts`; these are the
 * orders a model does not write down:
 *
 * - a source's time that is sensitive never orders its rows: they come in key order, for
 *   everyone, so the rows behind a tile that shows nothing sensitive stay open;
 * - a key is the order of last resort, so a viewer kept from a key column is refused the rows,
 *   however the column was marked: by a field on it, or by a measure that only counts it.
 */
const model = defineModel({
	version: 1,
	sources: {
		/** Its time field is sensitive, so its rows are not ordered by it. */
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
		/** Its time field is hidden, which is not access: its rows are ordered by it as they always were. */
		event: {
			table: "visit",
			in: "main",
			key: ["id"],
			time: "at",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				page: { kind: "string", column: "page", collation: "binary" },
				at: { kind: "time", column: "at", storage: "timestamptz", hidden: true },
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
		/** Keyed by a column only a measure marks: a count of its different values, which shows none. */
		invitee: {
			table: "member",
			in: "main",
			key: ["email"],
			measures: {
				count: { kind: "count", merge: "sum" },
				people: { kind: "count", distinct: "email", merge: "none", sensitive: true },
			},
			dimensions: { tier: { kind: "string", column: "tier", collation: "binary" } },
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

describe("rows of a source whose time is sensitive", () => {
	it("come in key order, for everyone alike, and are not refused", async () => {
		const read = await Promise.all(["refused", "allowed"].map((viewer) => rowsOf("visit", viewer)));
		for (const visits of read) {
			expect(visits.status).toBe(200);
			expect(visits.body.columns?.map((column) => column.member)).toEqual(["visit.page"]);
			// By id (v1, v2, v3), not newest first (home, docs, pricing).
			expect(visits.body.rows).toEqual([["home"], ["pricing"], ["docs"]]);
		}
	});

	it("are still newest first where the time is only hidden", async () => {
		const events = await rowsOf("event", "refused");
		expect(events.body.rows).toEqual([["home"], ["docs"], ["pricing"]]);
	});
});

describe("rows of a source whose key their viewer is kept from", () => {
	it.each([
		["a sensitive field reads the key", "member", '"member.email" is sensitive.'],
		["only a measure marks the key", "invitee", '"invitee.people" is sensitive.'],
	])("are refused, though no column shows it: %s", async (_what, source, message) => {
		const refused = await rowsOf(source, "refused");
		expect(refused.status).toBe(403);
		expect(refused.body.error?.message).toBe(message);
	});

	it.each(["member", "invitee"])(
		"are listed to a viewer the host allows it, in key order, without it as a column: %s",
		async (source) => {
			const members = await rowsOf(source, "allowed");
			expect(members.body.columns?.map((column) => column.member)).toEqual([`${source}.tier`]);
			expect(members.body.rows).toEqual([["plain"], ["gold"]]);
		},
	);
});
