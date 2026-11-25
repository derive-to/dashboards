import { describe, expect, it, vi } from "vitest";
import {
	areaChart,
	barChart,
	columnChart,
	courseChart,
	type GridData,
	gridChart,
	lineChart,
	type Measure,
	measure,
	multiplesChart,
	renderSvg,
	type Scene,
	scatterChart,
	type TextMeasurer,
	type TimeTable,
	tableMeasure,
	timeBuckets,
	type Value,
} from "../src/index";
import { lazyStop } from "../src/scene/lazy";

// Every stop made is counted: a scene that makes its stops only when they are read makes none.
vi.mock("../src/scene/lazy", async (real) => {
	const lazy = await real<typeof import("../src/scene/lazy")>();
	return { ...lazy, lazyStop: vi.fn<typeof lazy.lazyStop>(lazy.lazyStop) };
});
const made = vi.mocked(lazyStop);

// Law: building a chart writes no value a pointer has not reached. Drawing a picture of N
// buckets writes as many values as it draws words for (ticks, ends, the summary), not N: a
// stop's values are written the first time the stop is read. Reading every stop then writes
// each value once, so the table a screen reader is given is still whole.

/** A measure that counts how many values it has written. */
function counting(): { measure: Measure; written: () => number } {
	const own = measure("Visits");
	let written = 0;
	const text = (value: number) => {
		written += 1;
		return own.text(value);
	};
	return { measure: { ...own, text }, written: () => written };
}

/** Series of `count` days each, every value there. */
function days(series: number, count: number, of: Measure): TimeTable {
	return {
		x: timeBuckets("2024-01-01", { grain: "day", count }),
		series: Array.from({ length: series }, (_s, s) => ({
			key: `s${s}`,
			label: `Series ${s}`,
			measure: of,
			values: Array.from({ length: count }, (_v, i) => 100 + ((i * 7 + s * 13) % 50)),
		})),
	};
}

const env = { width: 640, height: 320, measure: tableMeasure };
const KINDS: Record<string, (table: TimeTable) => Scene> = {
	line: (t) => lineChart(t, {}, env),
	column: (t) => columnChart(t, {}, env),
	area: (t) => areaChart(t, {}, env),
	multiples: (t) => multiplesChart(t, {}, env),
	"course of columns": (t) => courseChart(t, { shape: "columns" }, env),
	"course of a line": (t) => courseChart(t, { shape: "line" }, env),
};

/** Values written to build a chart of so many buckets, and then to read every one of its stops. */
function writes(draw: (table: TimeTable) => Scene, count: number) {
	const { measure: of, written } = counting();
	const scene = draw(days(3, count, of));
	const built = written();
	const items = (scene.hover?.stops ?? []).reduce((n, stop) => n + stop.items.length, 0);
	return { built, read: written() - built, items };
}

describe("law: building a chart over time writes no stop's value", () => {
	it.each(Object.entries(KINDS))("%s: ten times the buckets writes no more to draw", (_k, draw) => {
		const small = writes(draw, 400);
		const large = writes(draw, 4000);
		expect(large.built).toBeLessThanOrEqual(small.built + 3);
		// Every stop, once read, has a value for each series at each bucket it stands for.
		expect(large.read).toBeGreaterThanOrEqual(large.items);
	});
});

describe("law: building a heatmap writes no cell's value", () => {
	it("a grid ten times the size writes no more to draw", () => {
		const grid = (rows: number): GridData<Value> => ({
			rows: Array.from({ length: rows }, (_r, r) => ({ key: `r${r}`, label: `Row ${r}` })),
			columns: Array.from({ length: 40 }, (_c, c) => ({ key: `c${c}`, label: `C${c}` })),
			values: Array.from({ length: rows }, (_r, r) =>
				Array.from({ length: 40 }, (_c, c) => (r * 40 + c) % 97),
			),
		});
		const built = (rows: number) => {
			const { measure: of, written } = counting();
			gridChart(grid(rows), { measure: of }, { width: 640, height: 2000, measure: tableMeasure });
			return written();
		};
		expect(built(400)).toBeLessThanOrEqual(built(40) + 3);
	});
});

// Law: building a chart does work for what it draws, not for all it was given. Ten times the
// rows, dots or panels costs about ten times as much at most, never a hundred, and a picture
// writes each mark's key in about as many characters as the key has.

describe("law: building a chart does work for what it draws", () => {
	it("ranked bars: ten times the rows left out measures about ten times the text, not a hundred", () => {
		const measured = (rows: number) => {
			let letters = 0;
			const tallied: TextMeasurer = (text, font) => {
				letters += text.length;
				return tableMeasure(text, font);
			};
			const data = Array.from({ length: rows }, (_r, i) => ({
				key: `k${String(i)}`,
				label: `Row number ${String(i)}`,
				value: rows - i,
			}));
			barChart(data, { measure: measure("Visits") }, { ...env, measure: tallied });
			return letters;
		};
		expect(measured(4000)).toBeLessThan(measured(400) * 15);
	});

	it("time buckets: placing a hundred times the rows in one table takes about as long as in a hundred tables, not a hundred times as long", async () => {
		// A zone's edges cost far more than placing a row; UTC read as itself leaves the rows to time.
		vi.resetModules();
		vi.doMock("@derive-to/dashboards-core", async (real) => ({
			...(await real<object>()),
			wallClock: () => ({ instant: (ms: number) => ms, dayStart: (ms: number) => ms }),
		}));
		const { timeBuckets: bucketsIn } = await import("../src/data/buckets");
		const daysOf = (count: number) =>
			Array.from({ length: count }, (_r, i) => ({
				day: new Date(Date.UTC(2024, 0, 1) + i * 86_400_000),
			}));
		/** How long placing some tables' rows takes, one table after another. */
		const took = (tables: readonly { day: Date }[][]) => {
			const start = performance.now();
			for (const rows of tables)
				bucketsIn("2024-01-01", { grain: "day", count: rows.length, rows, at: "day", series: {} });
			return performance.now() - start;
		};
		took([daysOf(1000)]);
		// The same forty thousand rows placed two ways: as a hundred tables of four hundred, and as
		// one table of forty thousand. Work that grows with the rows costs the same either way (a
		// ratio near 1); work that grows with their square costs a hundred times as much in the
		// one table. The bound is the geometric middle of 1 and 100.
		//
		// Both sides run about as long, so a busy machine slows both alike. The law used to time
		// one small table against one large: the small one fitted in a moment the machine gave it
		// whole, the large one was interrupted, and on a build server running every package's
		// tests at once linear work read 30.9 against a bound of 30 at ten times the rows, then 89
		// against 80 at twenty. Placed this way, with twice as many busy programs as the machine
		// has cores, linear work read from 0.45 to 3.8 over twenty-four tries, and 1.2 with the
		// machine quiet. The least of several runs of each, taken turn about, is still the nearest
		// to what the work costs.
		const SMALL = 400;
		const TIMES = 100;
		const runs = Array.from({ length: 9 }, () => ({
			apart: took(Array.from({ length: TIMES }, () => daysOf(SMALL))),
			together: took([daysOf(SMALL * TIMES)]),
		}));
		const least = (times: readonly number[]) => Math.min(...times);
		const ratio = least(runs.map((run) => run.together)) / least(runs.map((run) => run.apart));
		vi.doUnmock("@derive-to/dashboards-core");
		vi.resetModules();
		expect(ratio).toBeLessThan(10);
	});

	it("small multiples: building one makes no stop until its stops are read", () => {
		made.mockClear();
		const scene = multiplesChart(days(12, 400, measure("Visits")), {}, env);
		expect(made).not.toHaveBeenCalled();
		expect(scene.hover?.stops.length).toBeGreaterThan(0);
		expect(made).toHaveBeenCalled();
	});

	it("scatter: piling twenty thousand dots keys none of them with JSON", () => {
		const dots = Array.from({ length: 20_000 }, (_d, i) => ({
			key: `p${String(i)}`,
			label: `Point ${String(i)}`,
			x: (i * 7919) % 1000,
			y: (i * 104_729) % 1000,
		}));
		const json = vi.spyOn(JSON, "stringify");
		scatterChart(dots, { x: measure("X"), y: measure("Y") }, env);
		const calls = json.mock.calls.length;
		json.mockRestore();
		expect(calls).toBeLessThan(dots.length / 10);
	});

	it("a heatmap's picture keys each cell in about as many characters as its row's and column's keys", () => {
		const data: GridData<Value> = {
			rows: Array.from({ length: 20 }, (_r, r) => ({
				key: `r${String(r)}`,
				label: `Row ${String(r)}`,
			})),
			columns: Array.from({ length: 40 }, (_c, c) => ({
				key: `c${String(c)}`,
				label: `C${String(c)}`,
			})),
			values: Array.from({ length: 20 }, (_r, r) => Array.from({ length: 40 }, (_c, c) => r + c)),
		};
		const svg = renderSvg(
			gridChart(data, { measure: measure("Visits") }, { ...env, height: 2000 }),
		);
		const keys = [...svg.matchAll(/data-part="cell" data-key="([^"]*)"/gu)].map((m) => m[1] ?? "");
		expect(keys.length).toBe(800);
		for (const key of keys) expect(key.length).toBeLessThanOrEqual("r19".length + "c39".length + 4);
	});
});
