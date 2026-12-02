import { describe, expect, it } from "vitest";
import { post, ref } from "./drill-fixture";

/**
 * A whole row (`time.whole`) opens the rows its row in the answer without the grain opens: its
 * group over the whole range, under the execution the answer was drawn in. A row of the
 * comparison's whole opens its group over the comparison's range. In tenant a: open on the 1st
 * and 2nd of November, done on the 3rd, blocked on the 3rd.
 */

const RANGE = { from: "2026-11-02T00:00:00Z", to: "2026-11-04T00:00:00Z" };
const byStatus = (time: object) => ({
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	dimensions: [{ id: "d1", member: "task.status" }],
	time: { dimension: "task.createdAt", range: RANGE, ...time },
});

type Sealed = { answer: string; closed?: { row: number }[] };
type Drawn = {
	rows?: unknown[][];
	whole?: { rows: unknown[][] };
	compare?: { whole?: { rows: unknown[][] } };
	drill?: {
		execution: string;
		series?: Sealed & { first: number[] };
		whole?: Sealed;
		previousWhole?: Sealed;
	} & Sealed;
};

const placeOf = (rows: unknown[][] | undefined, first: string) =>
	(rows ?? []).findIndex((r) => r[0] === first);

/** The keys of the items a row opens, by the row's place in a sealed answer. */
async function items(query: object, execution: string | undefined, path: string | undefined) {
	const state = {
		origin: { kind: "query", query },
		execution,
		path: [path],
		view: { by: "items" },
	};
	const { status, body } = await post("/query/drill", "a", { state });
	expect(status).toBe(200);
	return body.view?.items?.map((i) => i.key?.id);
}

const seriesPlace = (drawn: Drawn, name: string) =>
	drawn.drill?.series?.first.findIndex((i) => drawn.rows?.[i]?.[1] === name) ?? -1;

describe("a whole row", () => {
	it("opens a split line across two days even when the tile did not request whole totals", async () => {
		const query = byStatus({ grain: "day", range: { ...RANGE, from: "2026-11-01T00:00:00Z" } });
		const drawn = (await post("/query/run", "a", { query })).body as Drawn;
		const series = drawn.drill?.series;
		const open = seriesPlace(drawn, "open");
		expect(open).toBeGreaterThanOrEqual(0);
		expect((await items(query, drawn.drill?.execution, ref(series, open)))?.toSorted()).toEqual([
			"t1",
			"t2",
		]);
	});

	it("opens the items its row without the grain opens, and the comparison's whole its earlier ones", async () => {
		const query = byStatus({ grain: "day", compare: "previous_period", whole: true });
		const drawn = (await post("/query/run", "a", { query })).body as Drawn;
		const plainQuery = byStatus({});
		const plain = (await post("/query/run", "a", { query: plainQuery })).body as Drawn;
		const open = placeOf(drawn.whole?.rows, "open");
		expect(open).toBeGreaterThanOrEqual(0);
		const whole = await items(query, drawn.drill?.execution, ref(drawn.drill?.whole, open));
		const own = await items(
			plainQuery,
			plain.drill?.execution,
			ref(plain.drill, placeOf(plain.rows, "open")),
		);
		expect(whole).toEqual(["t2"]);
		expect(whole).toEqual(own);
		const before = placeOf(drawn.compare?.whole?.rows, "open");
		const earlier = ref(drawn.drill?.previousWhole, before, true);
		expect(await items(query, drawn.drill?.execution, earlier)).toEqual(["t1"]);
	});
});
