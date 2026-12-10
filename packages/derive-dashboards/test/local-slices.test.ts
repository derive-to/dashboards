import type { Doc, Picks, SlicesResponse, TileAnswer } from "@derive-to/dashboards-core";
import { type HeldSlice, localTile, sliceRows } from "@derive-to/dashboards-core/local";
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
function answeredHere(sliced: SlicesResponse, widgetId: string, picks: Picks) {
	const tile = sliced.tiles.find((t) => t.widgetId === widgetId);
	if (tile === undefined || !("slice" in tile)) throw new Error(`No slice answers "${widgetId}".`);
	const read = sliced.slices[tile.slice];
	if (read === undefined || "error" in read) throw new Error("A slice was refused.");
	const rows = sliceRows(read.slice, { rows: read.rows }, sliced.calendar);
	if (rows === undefined) throw new Error("A slice's rows did not read.");
	const slice: HeldSlice = { ...rows, labels: read.labels, receipt: read.receipt };
	const now = new Date(sliced.now);
	const at = { model: sliced.model, doc: DOC, widgetId, picks, slice, columns: tile.columns, now };
	return localTile(at);
}

/** The slices and the tiles the server reads for a viewer under picks. */
async function bothWays(viewer: string, picks: Picks) {
	const body = { dashboardId: "default:tasks", widgets: WIDGETS, picks };
	const sliced = await call("/dashboards/slices", viewer, body, { handler });
	const tiles = WIDGETS.map((widgetId) => ({ widgetId }));
	const ref = { dashboardId: body.dashboardId, picks };
	const served = await call("/dashboards/tiles", viewer, { ...ref, tiles }, { handler });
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
