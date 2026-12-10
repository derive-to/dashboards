import type { Doc, Picks, SlicesResponse, TileAnswer } from "@derive-to/dashboards-core";
import { type HeldSlice, localTile, sliceRows } from "@derive-to/dashboards-core/local";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/**
 * A tile a client answers from its slice (`/dashboards/slices`, then `localTile`) is the tile the
 * server answers (`/dashboards/tiles`): the same rows, columns, buckets, comparison and whole, the
 * same coverage and range, for each viewer (the fixture's row rule keeps a member to their own
 * tasks) and each pick. Only the drill, which the server issues, and the receipt's timing differ.
 */

const RANGE = { from: "2026-10-30T00:00:00Z", to: "2026-11-05T00:00:00Z" };
const query = (more: object) => ({
	kind: "aggregate",
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
	time: { dimension: "task.createdAt", range: RANGE },
	...more,
});
const widget = (title: string, q: object) => ({
	kind: "table",
	title,
	queries: { main: query(q) },
});

const DOC: Doc = {
	specVersion: 1,
	meta: { title: "Local" },
	tabs: [{ id: "main", title: "Main", layout: [] }],
	widgets: {
		total: widget("Total", {}),
		byDay: widget("By day", {
			time: { dimension: "task.createdAt", grain: "day", range: RANGE, compare: "previous_period" },
			total: true,
		}),
		byStatus: widget("By status", {
			dimensions: [{ id: "s", member: "task.status" }],
			total: true,
		}),
		kept: { ...widget("Kept", {}), display: { keepFilters: true } },
	},
	controls: [
		{
			id: "status",
			label: "Status",
			kind: "filter",
			member: "task.status",
			ops: ["equals", "in"],
			values: "lookup",
			multi: true,
		},
		{ id: "where", label: "Filters", kind: "filters" },
	],
	scope: { bySource: {} },
} as Doc;

const WIDGETS = Object.keys(DOC.widgets);
const dash = deriveDashboards(fixtureOptions(DOC).options);
const handler = dash.handler;

const PICKS: Record<string, Picks> = {
	none: {},
	status: { status: { op: "equals", values: ["done"] } },
	"a filter tree": {
		where: {
			bySource: {
				task: {
					any: [
						{ member: "task.status", op: "equals", values: ["open"] },
						{ not: { member: "task.status", op: "in", values: ["done", "open"] } },
					],
				},
			},
		},
	},
};

/** What the server's answer and the local one must share: everything but the drill and the timing. */
const kept = (t: TileAnswer | undefined) => {
	if (t === undefined) return t;
	const { drill: _drill, receipt, ...rest } = t;
	return { ...rest, coverage: receipt.coverage, range: receipt.range };
};

/** A tile answered from its slice in the response, as a client answers it. */
function answeredHere(sliced: SlicesResponse, widgetId: string, picks: Picks, doc = DOC) {
	const tile = sliced.tiles.find((t) => t.widgetId === widgetId);
	if (tile === undefined || !("slice" in tile)) throw new Error(`No slice answers "${widgetId}".`);
	const read = sliced.slices[tile.slice];
	if (read === undefined || "error" in read) throw new Error("A slice was refused.");
	const rows = sliceRows(read.slice, { rows: read.rows }, sliced.calendar);
	if (rows === undefined) throw new Error("A slice's rows did not read.");
	const slice: HeldSlice = { ...rows, labels: read.labels, receipt: read.receipt };
	const now = new Date(sliced.now);
	const filterable = new Set(sliced.filterable);
	const at = { model: sliced.model, doc, widgetId, picks, slice, columns: tile.columns, now };
	return localTile({ ...at, maxRows: sliced.maxRows, filterable });
}

/** The dashboard most tests read: its handler and its widgets. */
const HERE = { handler, widgets: WIDGETS };

/** The controls a planned tile takes no pick of in the browser; none for a tile the server answers. */
const unheldOf = (t: SlicesResponse["tiles"][number]) => ("unheld" in t ? t.unheld : undefined);

/** The slices and the tiles the server reads for a viewer under picks. */
async function bothWays(viewer: string, picks: Picks, at = HERE) {
	const body = { dashboardId: "default:tasks", widgets: at.widgets, picks };
	const sliced = await call("/dashboards/slices", viewer, body, at);
	const tiles = at.widgets.map((widgetId) => ({ widgetId }));
	const ref = { dashboardId: body.dashboardId, picks };
	const served = await call("/dashboards/tiles", viewer, { ...ref, tiles }, at);
	return { status: sliced.status, sliced: sliced.body as unknown as SlicesResponse, served };
}

/** What the client's model holds of the task source: its members' names, its policy and its table. */
const sourceShape = (model: SlicesResponse["model"]) => {
	const task = model.sources.task;
	return {
		dimensions: Object.keys(task?.dimensions ?? {}).toSorted(),
		measures: Object.keys(task?.measures ?? {}),
		policy: task?.policy,
		table: task?.table,
	};
};

describe("a tile answered from its slice", () => {
	const cases = ["admin", "member"].flatMap((viewer) =>
		Object.entries(PICKS).map(([name, picks]) => [viewer, name, picks] as const),
	);
	it.each(cases)("is the server's tile, for %s with %s", async (viewer, _name, picks) => {
		const { status, sliced, served } = await bothWays(viewer, picks);
		expect(status).toBe(200);
		expect(sliced.tiles.filter((t) => "slice" in t)).toHaveLength(WIDGETS.length);
		const local = await Promise.all(WIDGETS.map((w) => answeredHere(sliced, w, picks)));
		expect(local.map((t) => kept(t))).toEqual(
			served.body.results.map((r) => kept(r as TileAnswer)),
		);
	});

	it("sends the client no member a slice does not hold or read, and no storage", async () => {
		const read = await call(
			"/dashboards/slices",
			"admin",
			{ dashboardId: "default:tasks", widgets: WIDGETS },
			{ handler },
		);
		const { model } = read.body as unknown as SlicesResponse;
		expect(sourceShape(model)).toEqual({
			dimensions: ["createdAt", "status"],
			measures: ["count"],
			policy: "all",
			table: "task",
		});
		expect(JSON.stringify(model)).not.toContain("owner");
	});
});

describe("a tile whose range ends now", () => {
	// A clock off the minute: every read floors it to the quantum (60 s), the slices' too.
	const NOW = new Date("2026-11-03T12:34:56.789Z");
	const upToNow = { last: 7, unit: "day", includeCurrent: true };
	const doc: Doc = {
		...DOC,
		widgets: {
			soFar: widget("So far", { time: { dimension: "task.createdAt", range: upToNow } }),
			byDay: widget("By day", {
				time: { dimension: "task.createdAt", grain: "day", range: upToNow },
			}),
			// A range of whole days beside it reads its own slice: neither is widened past now.
			whole: widget("Whole days", {}),
		},
	} as Doc;
	const widgets = Object.keys(doc.widgets);
	const clocked = deriveDashboards({ ...fixtureOptions(doc).options, now: () => NOW });

	it("is answered at the instant the server answers it at, floored as every read is", async () => {
		const at = { handler: clocked.handler, widgets };
		const { sliced, served } = await bothWays("admin", {}, at);
		expect(sliced.now).toBe("2026-11-03T12:34:00.000Z");
		expect(sliced.tiles.filter((t) => "slice" in t)).toHaveLength(widgets.length);
		const local = await Promise.all(widgets.map((w) => answeredHere(sliced, w, {}, doc)));
		expect(local.every((t) => t !== undefined)).toBe(true);
		expect(local.map((t) => kept(t))).toEqual(
			served.body.results.map((r) => kept(r as TileAnswer)),
		);
	});
});

describe("a filter control on a field the viewer may not read", () => {
	const doc: Doc = {
		...DOC,
		controls: [
			...DOC.controls,
			{
				id: "owner",
				label: "Owner",
				kind: "filter",
				member: "task.owner",
				ops: ["equals"],
				values: "lookup",
				multi: false,
			},
		],
	};
	const guarded = deriveDashboards(fixtureOptions(doc).options);
	const at = { handler: guarded.handler, widgets: WIDGETS };

	it("keeps its field out of every slice and the client's model, and names the control on each tile", async () => {
		const { sliced } = await bothWays("admin", {}, at);
		expect(sliced.slices.every((s) => !("error" in s))).toBe(true);
		expect(sliced.slices.flatMap((s) => s.slice.fields)).not.toContain("task.owner");
		expect(JSON.stringify(sliced.model)).not.toContain("owner");
		// Every tile is answered here; each that takes filter picks says a pick on Owner is the server's.
		expect(sliced.tiles.filter((t) => "slice" in t)).toHaveLength(WIDGETS.length);
		const unheld = sliced.tiles.map((t) => [t.widgetId, unheldOf(t)]);
		expect(Object.fromEntries(unheld)).toEqual({
			total: ["owner"],
			byDay: ["owner"],
			byStatus: ["owner"],
			kept: undefined,
		});
	});

	it("leaves a pick on it to the server, which refuses it as it does without slices", async () => {
		const picks = { owner: { op: "equals" as const, values: ["u1"] } };
		const { sliced, served } = await bothWays("admin", picks, at);
		const taking = WIDGETS.filter((w) => w !== "kept");
		for (const w of taking)
			expect(sliced.tiles.find((t) => t.widgetId === w)).toEqual({
				widgetId: w,
				unfit: "control",
				// The pick keeps it on the server: without it, a slice answers the tile.
				picked: true,
			});
		expect(sliced.slices.every((s) => !("error" in s))).toBe(true);
		const refused = served.body.results.filter((r) => r.error !== undefined);
		expect(refused).toHaveLength(taking.length);
	});
});

/** The least tiles each host must answer in the browser over the runs. */
const LEAST = { plain: 40, capped: 10, required: 40 } as const;

/**
 * Each tile its slices answer, as answered here and by the server: a tile they do not answer
 * (a slice cut at the cap is refused whole) is the server's alone, and left out.
 */
async function localAndServed(sliced: SlicesResponse, served: readonly unknown[], picks: Picks) {
	const held = (w: string) => sliced.tiles.some((t) => t.widgetId === w && "slice" in t);
	const answered = await Promise.all(
		WIDGETS.map(async (w, i) =>
			held(w) ? [[kept(await answeredHere(sliced, w, picks)), kept(served[i] as TileAnswer)]] : [],
		),
	);
	return answered.flat();
}

describe("the browser's tile against the server's, on generated picks", () => {
	const value = fc.constantFrom("done", "open", "blocked");
	const leaf = fc.record({
		member: fc.constant("task.status"),
		op: fc.constantFrom("equals" as const, "notEquals" as const, "in" as const, "notIn" as const),
		values: fc.uniqueArray(value, { minLength: 1, maxLength: 2 }),
	});
	const tree = fc.letrec((tie) => ({
		node: fc.oneof(
			{ depthSize: "small", withCrossShrink: true },
			leaf,
			fc.record({ not: tie("node") }),
			fc.record({ all: fc.array(tie("node"), { minLength: 1, maxLength: 3 }) }),
			fc.record({ any: fc.array(tie("node"), { minLength: 1, maxLength: 3 }) }),
		),
	})).node;
	const picks = fc.record(
		{
			status: fc.record({
				op: fc.constantFrom("equals" as const, "in" as const),
				values: fc.uniqueArray(value, { minLength: 1, maxLength: 2 }),
			}),
			where: tree.map((filter) => ({ bySource: { task: filter } })),
		},
		{ requiredKeys: [] },
	);
	// Three hosts: as configured; a row cap of 2 (answers cut as the server cuts them); and a
	// required filter of the host's own, applied to slices as to tiles.
	const required = () =>
		[
			{ on: "task", filter: { member: "task.status", op: "notEquals", values: ["blocked"] } },
		] as const;
	const hosts = {
		plain: handler,
		capped: deriveDashboards({
			...fixtureOptions(DOC).options,
			query: { slices: true, maxRows: 2 },
		}).handler,
		required: deriveDashboards({ ...fixtureOptions(DOC).options, compose: { required } }).handler,
	};

	it.each(Object.keys(hosts) as (keyof typeof hosts)[])(
		"is the server's tile for %s hosts",
		async (host) => {
			let answered = 0;
			await fc.assert(
				fc.asyncProperty(picks, fc.constantFrom("admin", "member"), async (picked, viewer) => {
					const at = { handler: hosts[host], widgets: WIDGETS };
					const { status, sliced, served } = await bothWays(viewer, picked as Picks, at);
					expect(status).toBe(200);
					const pairs = await localAndServed(sliced, served.body.results, picked as Picks);
					for (const [local, server] of pairs) expect(local).toEqual(server);
					answered += pairs.length;
				}),
				{ numRuns: 25, seed: 2026_12_10 },
			);
			// Enough tiles are answered in the browser for the law to mean something. Under a cap of
			// 2 rows a slice (finer than its tiles) is cut and refused unless the picks narrow it.
			expect(answered).toBeGreaterThan(LEAST[host]);
		},
	);
});
