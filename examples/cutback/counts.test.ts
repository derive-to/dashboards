import assert from "node:assert/strict";
import { test } from "node:test";
import { integer, population, splitOf } from "./counts.ts";

await test("counts the overlap exactly when adding two safe counts exceeds the safe range", () => {
	const players = integer({ t: "int", v: "9007199254740991" });
	const free = integer(2);
	assert.ok(players !== undefined);
	assert.ok(free !== undefined);
	assert.deepEqual(
		splitOf(players, free, players).map(([, , value]) => value),
		[9007199254740989n, 2n, 0n],
	);
	assert.equal(integer({ t: "int", v: "9007199254740993" }), 9007199254740993n);
	assert.equal(integer(2 ** 53), undefined);
});

await test("an edit can change which browsers a count includes without changing its label", () => {
	const all = { filter: { all: [] }, coverage: { applied: [], dropped: [] } } as const;
	const query = {
		kind: "aggregate",
		source: "plays",
		measures: [{ id: "n", measure: "plays.players" }],
	} as const;
	const filter = { member: "plays.slot", op: "notEquals", values: ["Dec 22 · 10 AM"] } as const;
	const edited = { ...query, filters: { id: "slot", ...filter } };
	const group = population(query, all);
	assert.notEqual(group, undefined);
	assert.notEqual(population(edited, all), group);
	assert.notEqual(population(query, { ...all, filter }), group);
	assert.equal(
		population(edited, { ...all, filter }),
		population({ ...edited, filters: { ...filter, id: "other" } }, { ...all, filter }),
	);
	assert.notEqual(
		population(query, {
			...all,
			range: { from: "2026-12-21T05:00:00Z", to: "2026-12-22T05:00:00Z" },
		}),
		group,
	);
	assert.notEqual(
		population(query, { ...all, coverage: { applied: ["device"], dropped: [] } }),
		group,
	);
	assert.equal(
		population(
			{ ...query, measures: [{ id: "n", measure: "plays.players", filter: edited.filters }] },
			all,
		),
		undefined,
	);
});
