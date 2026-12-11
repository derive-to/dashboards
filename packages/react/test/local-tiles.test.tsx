import type { SlicesResponse, TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it, vi } from "vitest";
import { type DashboardsClient, DashboardsError } from "../src/client";
import { compared, createLocalTiles, type LocalDemand } from "../src/local-tiles";
import { doc, receipt } from "./fake";

// The slices a client holds for a tab: when they are read again and when they are not. A tile
// its slices cannot answer is the server's; asking for the same slices again would be answered
// the same, so they are read once for each set of picks and tiles, and one read at a time.

const CALENDAR = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const RANGE = { from: "2026-11-01T00:00:00.000000Z", to: "2026-11-08T00:00:00.000000Z" };

/** Slices that plan `planned` on one slice no pick can be answered from: its source is no widget's. */
const response = (planned: readonly string[], unheld?: readonly string[]): SlicesResponse => ({
	slices: [
		{
			slice: { source: "nowhere", clock: "nowhere.at", fields: [], columns: [], range: RANGE },
			rows: [],
			labels: {},
			receipt,
		},
	],
	tiles: planned.map((widgetId) => ({
		widgetId,
		slice: 0,
		columns: [],
		...(unheld === undefined ? {} : { unheld }),
	})),
	model: { version: 1, sources: {} },
	calendar: CALENDAR,
	now: "2026-11-08T00:00:00.000Z",
	maxRows: 5000,
	filterable: [],
});

type Asked = { widgets: readonly string[]; picks: unknown; signal: AbortSignal | undefined };

/** A client whose slices answer after a turn (or never, from the `held`th request on), recording each request. */
function clientOf(
	answer: (widgets: readonly string[]) => SlicesResponse,
	held = Number.POSITIVE_INFINITY,
) {
	const asked: Asked[] = [];
	const client = {
		contextKey: "c",
		slices: async (body: { widgets: readonly string[]; picks?: unknown }, signal?: AbortSignal) => {
			asked.push({ widgets: body.widgets, picks: body.picks, signal });
			if (asked.length > held)
				await new Promise(() => {
					// Never answers.
				});
			await Promise.resolve();
			return answer(body.widgets);
		},
	} as unknown as DashboardsClient;
	return { asked, client };
}

const demand = (more: Partial<LocalDemand> = {}): LocalDemand => ({
	dashboardId: "d",
	doc,
	widgets: ["open", "byStatus"],
	missing: ["open", "byStatus"],
	picks: {},
	source: undefined,
	...more,
});

/** Every pending turn of the slices read and the answers after it. */
const settled = () =>
	new Promise<void>((done) => {
		setTimeout(done, 20);
	});

describe("the slices a client holds", () => {
	it("reads them once for picks and tiles they cannot answer: the rest is the server's", async () => {
		const { asked, client } = clientOf((w) => response(w));
		const local = createLocalTiles(
			() => client,
			() => ({}),
		);
		expect(await local.answer(demand())).toEqual(new Map());
		// The first read loads the local engine too.
		await expect.poll(() => asked.length).toBe(1);
		await settled();
		// Held now, and no tile answered: asked again for the same picks, they are not read again.
		expect(await local.answer(demand())).toEqual(new Map());
		expect(await local.answer(demand())).toEqual(new Map());
		await settled();
		expect(asked).toHaveLength(1);
		// Other picks may be answered by slices read for them: read once more, and only once.
		const picked = demand({ picks: { status: { op: "equals", values: ["open"] } } });
		await local.answer(picked);
		await settled();
		await local.answer(picked);
		await settled();
		expect(asked.map((a) => a.picks)).toEqual([{}, picked.picks]);
	});

	it("reads another tab's tiles in a read of their own, and ends the one under way", async () => {
		const { asked, client } = clientOf((w) => response(w), 0);
		const local = createLocalTiles(
			() => client,
			() => ({}),
		);
		await local.answer(demand());
		await expect.poll(() => asked.length).toBe(1);
		await local.answer(demand({ widgets: ["revenue"], missing: ["revenue"] }));
		await expect.poll(() => asked.length).toBe(2);
		expect(asked.map((a) => a.widgets)).toEqual([["open", "byStatus"], ["revenue"]]);
		expect(asked.map((a) => a.signal?.aborted)).toEqual([true, false]);
		local.stop();
		expect(asked[1]?.signal?.aborted).toBe(true);
	});

	it("leaves a tile with a pick on a control it cannot take here to the server, without reading again", async () => {
		const { asked, client } = clientOf((w) => response(w, ["status"]));
		const local = createLocalTiles(
			() => client,
			() => ({}),
		);
		const picked = demand({ picks: { status: { op: "equals", values: ["open"] } } });
		await local.answer(demand());
		await expect.poll(() => asked.length).toBe(1);
		await settled();
		expect(await local.answer(picked)).toEqual(new Map());
		await settled();
		expect(asked).toHaveLength(1);
	});
});

describe("slices read for a tab the viewer left and came back to", () => {
	it("ends the read for the other tab: what is held is not replaced by it", async () => {
		const { asked, client } = clientOf((w) => response(w), 1);
		const local = createLocalTiles(
			() => client,
			() => ({}),
		);
		await local.answer(demand());
		await expect.poll(() => asked.length).toBe(1);
		await settled();
		await local.answer(demand({ widgets: ["revenue"], missing: ["revenue"] }));
		await expect.poll(() => asked.length).toBe(2);
		// Back on the first tab, whose slices are held: the other tab's read is ended, none starts.
		await local.answer(demand());
		await settled();
		expect(asked[1]?.signal?.aborted).toBe(true);
		expect(asked).toHaveLength(2);
	});
});

describe("a tile the picks keep on the server", () => {
	const kept = (widgets: readonly string[]): SlicesResponse => ({
		...response([]),
		tiles: widgets.map((widgetId) => ({ widgetId, unfit: "control", picked: true as const })),
	});

	it("is read for again when the picks change, once; a tile no slice answers is not", async () => {
		const picked = demand({ picks: { status: { op: "equals", values: ["open"] } } });
		const pickDependent = clientOf(kept);
		const local = createLocalTiles(
			() => pickDependent.client,
			() => ({}),
		);
		await local.answer(picked);
		await expect.poll(() => pickDependent.asked.length).toBe(1);
		await settled();
		await local.answer(picked);
		await settled();
		expect(pickDependent.asked).toHaveLength(1);
		await local.answer(demand());
		await expect.poll(() => pickDependent.asked.length).toBe(2);
		// Tiles the server answers under any picks: other picks read nothing again.
		const always = clientOf((w) => ({
			...response([]),
			tiles: w.map((widgetId) => ({ widgetId, unfit: "measure" })),
		}));
		const fixed = createLocalTiles(
			() => always.client,
			() => ({}),
		);
		await fixed.answer(picked);
		await expect.poll(() => always.asked.length).toBe(1);
		await settled();
		await fixed.answer(demand());
		await settled();
		expect(always.asked).toHaveLength(1);
	});
});

describe("a read of slices the server refuses", () => {
	it("is not asked again for the same picks, tiles and context: the server answers those tiles and says why", async () => {
		const asked: unknown[] = [];
		const client = {
			contextKey: "c",
			slices: async () => {
				asked.push(1);
				await Promise.resolve();
				throw new DashboardsError(403, { code: "FORBIDDEN", message: "No." });
			},
		} as unknown as DashboardsClient;
		const local = createLocalTiles(
			() => client,
			() => ({}),
		);
		for (let i = 0; i < 4; i++) {
			// oxlint-disable-next-line no-await-in-loop -- each answer after the last read settled
			await local.answer(demand());
			// oxlint-disable-next-line no-await-in-loop -- as above
			await settled();
		}
		expect(asked).toHaveLength(1);
		// Other picks are another read.
		await local.answer(demand({ picks: { status: { op: "equals", values: ["open"] } } }));
		await expect.poll(() => asked.length).toBe(2);
	});

	it("is not asked for a tab with no tile to read, nor of a client with no `slices`, which is said once", async () => {
		const { asked, client } = clientOf((w) => response(w));
		const empty = createLocalTiles(
			() => client,
			() => ({}),
		);
		await empty.answer(demand({ widgets: [], missing: [] }));
		await settled();
		expect(asked).toHaveLength(0);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {
			// Read below.
		});
		const none = createLocalTiles(
			() => ({ contextKey: "c" }) as unknown as DashboardsClient,
			() => ({}),
		);
		await none.answer(demand());
		await none.answer(demand({ picks: { status: { op: "equals", values: ["open"] } } }));
		expect(warn).toHaveBeenCalledTimes(1);
		warn.mockRestore();
	});
});

describe("a host's mismatch callback that throws", () => {
	it("is reported, and nothing else is stopped", () => {
		const reported: unknown[] = [];
		const report = vi.spyOn(console, "error").mockImplementation((e) => {
			reported.push(e);
		});
		const local = createLocalTiles(
			() => ({}) as DashboardsClient,
			() => ({
				onMismatch: () => {
					throw new Error("host bug");
				},
			}),
		);
		const tile = {
			widgetId: "w",
			columns: [],
			rows: [],
			status: "complete",
			receipt,
		} as TileAnswer;
		expect(() => {
			local.mismatch({ widgetId: "w", local: tile, server: tile, kind: "answer" });
		}).not.toThrow();
		expect(reported).toHaveLength(1);
		report.mockRestore();
	});
});

describe("a host told every comparison (`onCheck`)", () => {
	it("checks, hears the same and the different, and hears mismatches apart only by `onMismatch`", () => {
		const checks: string[] = [];
		const mismatches: string[] = [];
		const onCheck = (c: { kind: string }) => {
			checks.push(c.kind);
		};
		const onMismatch = (m: { kind: string }) => {
			mismatches.push(m.kind);
		};
		const tile = {
			widgetId: "w",
			columns: [],
			rows: [],
			status: "complete",
			receipt,
		} as TileAnswer;
		const only = createLocalTiles(
			() => ({}) as DashboardsClient,
			() => ({ onCheck }),
		);
		expect(only.checking()).toBe(true);
		const both = createLocalTiles(
			() => ({}) as DashboardsClient,
			() => ({ onCheck, onMismatch }),
		);
		both.mismatch({ widgetId: "w", kind: "same" });
		both.mismatch({ widgetId: "w", local: tile, server: tile, kind: "answer" });
		expect(checks).toEqual(["same", "answer"]);
		expect(mismatches).toEqual(["answer"]);
	});

	it("still tells `onMismatch` when `onCheck` throws", () => {
		const report = vi.spyOn(console, "error").mockImplementation(() => {
			// Reported: the test reads what reached the host.
		});
		const mismatches: string[] = [];
		const tile = {
			widgetId: "w",
			columns: [],
			rows: [],
			status: "complete",
			receipt,
		} as TileAnswer;
		const local = createLocalTiles(
			() => ({}) as DashboardsClient,
			() => ({
				onCheck: () => {
					throw new Error("host bug");
				},
				onMismatch: (m) => {
					mismatches.push(m.kind);
				},
			}),
		);
		local.mismatch({ widgetId: "w", local: tile, server: tile, kind: "answer" });
		expect(mismatches).toEqual(["answer"]);
		expect(report).toHaveBeenCalledTimes(1);
		report.mockRestore();
	});
});

describe("a local answer checked against the server's", () => {
	const answer = (v: string, to: string): TileAnswer => ({
		widgetId: "open",
		columns: [{ id: "m1", role: "measure", label: "N", type: "int" }],
		rows: [[{ t: "int", v }]],
		status: "complete",
		receipt: { ...receipt, range: { from: RANGE.from, to } },
	});

	it("is the same, differs, or was read over another range: never the same by not being compared", () => {
		expect(compared(answer("1", RANGE.to), answer("1", RANGE.to))).toBe("same");
		expect(compared(answer("1", RANGE.to), answer("2", RANGE.to))).toBe("answer");
		expect(compared(answer("1", RANGE.to), answer("1", "2026-11-08T00:01:00.000000Z"))).toBe(
			"range",
		);
	});

	it("compares floats to twelve significant digits: a regrouped sum's last bits are not a difference", () => {
		const float = (v: number): TileAnswer => ({
			...answer("0", RANGE.to),
			columns: [{ id: "m1", role: "measure", label: "N", type: "float" }],
			rows: [[v]],
		});
		expect(compared(float(0.1 + 0.2), float(0.3))).toBe("same");
		expect(compared(float(0.3), float(0.31))).toBe("answer");
	});

	it("reads the rows as a set: a host ranks groups (and their ties) in its own order", () => {
		const by = (...rows: [string, string][]): TileAnswer => ({
			...answer("0", RANGE.to),
			columns: [
				{ id: "d1", role: "dimension", label: "Platform", type: "string" },
				{ id: "m1", role: "measure", label: "N", type: "int" },
			],
			rows: rows.map(([k, v]) => [k, { t: "int", v }]),
			compare: {
				rows: rows.toReversed().map(([k]) => [k, { t: "int", v: "0" }]),
				range: { from: RANGE.from, to: RANGE.to },
			},
		});
		const local = by(["A", "6"], ["B", "6"], ["C", "9"]);
		expect(compared(local, by(["C", "9"], ["B", "6"], ["A", "6"]))).toBe("same");
		expect(compared(local, by(["C", "9"], ["B", "6"], ["A", "7"]))).toBe("answer");
		expect(compared(local, by(["C", "9"], ["B", "6"]))).toBe("answer");
		expect(compared(local, by(["C", "9"], ["B", "6"], ["A", "6"], ["A", "6"]))).toBe("answer");
	});
});
