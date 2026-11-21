import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Drill, markedRows, type Selection, type WireQuery } from "../src/index";
import { evaluate } from "../src/oracle/index";
import {
	breakdownQuery,
	countQuery,
	keptPath,
	population,
	rowSelection,
} from "../src/query/drill/internal";
import {
	answer,
	calendarOf,
	dataOf,
	model,
	NOW,
	num,
	principal,
	rowArb,
	tileArb,
} from "./drill-semantics-arbs";
import { checkLines, drawnOf, setOf } from "./drill-semantics-checks";

describe("each kind of number lists the rows behind it", () => {
	it("for averages, percentiles, a line's own filter, distinct counts, a ci flag, the period before, and a DST zone", {
		timeout: 30_000,
	}, () => {
		let seen = 0;
		fc.assert(
			fc.property(fc.array(rowArb, { maxLength: 16 }), tileArb, (drawn, { tile, zone }) => {
				const data = dataOf(drawn);
				const evaluated = evaluate({
					model,
					data,
					query: tile,
					principal,
					now: NOW,
					calendar: calendarOf(zone),
				});
				if (evaluated === undefined) return;
				for (const row of markedRows(tile, evaluated)) {
					checkLines(data, tile, row, { zone });
					seen += 1;
				}
				const previous = evaluated.compare;
				if (previous === undefined) return;
				const before = {
					...tile,
					time: {
						dimension: "item.at",
						range: previous.range,
						...(tile.time?.grain === undefined ? {} : { grain: tile.time.grain }),
					},
				};
				for (const row of markedRows(before, { rows: previous.rows }))
					checkLines(data, before, row, { zone, range: previous.range });
			}),
			{ numRuns: 150 },
		);
		expect(seen).toBeGreaterThan(200);
	});
});

describe("a searched Breakdown's Other", () => {
	it("lists the rows that match the search and are in none of the groups kept", () => {
		fc.assert(
			fc.property(
				fc.array(rowArb, { minLength: 4, maxLength: 20 }),
				fc.constantFrom("b", "a", "c"),
				(drawn, text) => {
					const data = dataOf(drawn);
					const tile: WireQuery = {
						kind: "aggregate",
						source: "item",
						measures: [{ id: "m1", measure: "item.count" }],
					};
					const drill: Drill = { steps: [] };
					const query = {
						...breakdownQuery(population(model, tile, drill), "item.s", drill, { search: text }),
						limit: 1,
					};
					const rows = answer(data, query, "UTC") ?? [];
					const other = rows.find((r) => JSON.stringify(r[0]) === '{"mark":"other"}');
					if (other === undefined) return;
					const picked = rowSelection(
						{ ...drawnOf(query, rows, "UTC"), limited: true, search: { member: "item.s", text } },
						other,
					);
					if ("refused" in picked) throw new Error(picked.refused);
					const { set } = setOf(tile, picked.selection.steps, "m1", { zone: "UTC" });
					expect(num(answer(data, countQuery(set), "UTC")?.[0]?.[0])).toBe(num(other[1]));
				},
			),
			{ numRuns: 200 },
		);
	});
});

describe("a path", () => {
	const field = fc.constantFrom("item.s", "item.c", "item.at");
	const step = fc.record({ member: field, other: fc.boolean() }).map(
		(r): Selection => ({
			steps: [
				r.member === "item.at"
					? { bucket: { member: r.member, from: "2026-11-02", to: "2026-11-03" } }
					: r.other
						? { other: { members: [r.member], kept: [["x"]] } }
						: { group: [{ member: r.member, value: "x" }] },
			],
		}),
	);

	it("never fixes one field twice, and always keeps its last step", () => {
		fc.assert(
			fc.property(fc.array(step, { minLength: 1, maxLength: 8 }), (path) => {
				const kept = keptPath(path);
				expect(kept.at(-1)).toBe(path.length - 1);
				const fixed = kept.flatMap((i) =>
					(path[i]?.steps ?? []).flatMap((s) =>
						"group" in s ? s.group.map((g) => g.member) : "bucket" in s ? [s.bucket.member] : [],
					),
				);
				expect(new Set(fixed).size).toBe(fixed.length);
			}),
		);
	});
});
