import { afterAll, expect, it } from "vitest";
import { CASES, type ConformanceCase, OWNER } from "../../core/conformance/cases";
import { ZONE_CASES } from "../../core/conformance/cases-zones";
import { DERIVE_ROWS } from "../../core/conformance/derive-rows";
import { settled } from "../../core/src/conformance/check";
import { deriveModel } from "../../core/test/fixtures/derive-model";
import { readAnswer, world } from "./duckdb-world";

const worlds = new Map<object, ReturnType<typeof world>>();
afterAll(async () => {
	for (const w of await Promise.all(worlds.values())) w.db.closeSync();
});
async function run(c: ConformanceCase) {
	const model = c.fixture?.model ?? deriveModel;
	const data = c.fixture?.data ?? DERIVE_ROWS;
	const w = worlds.get(data) ?? world(model, data);
	worlds.set(data, w);
	const { connection } = await w;
	return settled(() =>
		readAnswer(connection, {
			model,
			query: c.query,
			principal: c.principal ?? OWNER,
			...(c.locks === undefined ? {} : { locks: c.locks }),
			now: new Date(c.now ?? "2026-11-11T00:00:00Z"),
			calendar: c.calendar ?? { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
		}),
	);
}
it.each([...CASES, ...ZONE_CASES].map((c) => [c.name, c] as const))("%s", async (_name, c) => {
	expect(await run(c)).toEqual(c.expect);
});
