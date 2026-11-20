import { afterAll, beforeAll, expect, it } from "vitest";
import { fixtureDatabase } from "../conformance/pglite";
import { evaluate } from "../src/oracle/index";
import {
	byStatus,
	calendar,
	model,
	NOW,
	principal,
	q,
	rows,
	statements,
} from "./fixtures/statements";

// The most common key is missing. The same people also appear under other keys.
const data = {
	line: [
		...rows,
		...["x", "y", "z", "w"].map((id, i) => ({
			id,
			org_id: "o1",
			team: i % 2 ? "Red" : "RED",
			status: null,
			amount: "1.20",
			score: i,
			person: i % 2 ? "u1" : "u2",
			at: null,
		})),
	],
};
let db: Awaited<ReturnType<typeof fixtureDatabase>>;
beforeAll(async () => {
	db = await fixtureDatabase(model, data);
});
afterAll(() => db.close());

it.each([
	[byStatus, 1, 2],
	[byStatus, 2, 2],
	[byStatus, 10, 2],
	[{ dimensions: [...byStatus.dimensions, { id: "d2", member: "line.team" }] }, 2, 4],
] as const)(
	"reads named groups, Other and an exact total for %o, limit %s",
	async (by, limit, scans) => {
		const query = q(["line.count", "line.people", "line.amount", "line.avgScore"], {
			dimensions: [...by.dimensions],
			limit,
			total: true,
			other: true,
		});
		const { answer, texts, reads } = await statements(db, query);
		const { columns: _columns, ...expected } = evaluate({
			model,
			data,
			query,
			principal,
			now: NOW,
			calendar,
		});
		expect(answer).toEqual(expected);
		expect(texts).toHaveLength(1);
		expect(texts[0]).toContain("GROUPING SETS");
		expect(reads).toEqual([scans]);
	},
);

it("returns an empty population and refuses decimal NaN in a discarded group", async () => {
	const query = q(["line.count", "line.people", "line.amount"], {
		...byStatus,
		order: [{ by: "d1", dir: "asc" }],
		limit: 1,
		total: true,
		other: true,
	});
	expect((await statements(db, query, "absent")).answer).toEqual({ rows: [], totals: [] });
	await expect(statements(db, query, "o2")).rejects.toMatchObject({ code: "NUMERIC_STORAGE" });
});
