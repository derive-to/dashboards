import {
	type Calendar,
	canonical,
	type Doc,
	MAX_TILES_PER_REQUEST,
	type Picks,
	type ResultColumn,
	type SliceRead,
	type SlicesResponse,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import type { HeldSlice } from "@derive-to/dashboards-core/local";
import type { DashboardsClient } from "./client";
import type { TileSource } from "./tile-keys";

type LocalModule = typeof import("@derive-to/dashboards-core/local");

/** A tile answered both ways while local answers are checked (`LocalOptions.onMismatch`). */
export type LocalMismatch = { widgetId: string; local: TileAnswer; server: TileAnswer };

/**
 * Tiles answered in the browser from slices the server reads once for a tab (`/dashboards/slices`).
 * A pick then draws every tile a slice holds at once, and the server answers only the rest. With
 * `onMismatch`, tiles are still drawn from the server's answers, and each local answer is only
 * compared with the server's: what differs is told, for a host checking them before it trusts them.
 */
export type LocalOptions = { onMismatch?: (mismatch: LocalMismatch) => void };

/** What the tile queue asks of local answers: the tab, its picks, and its tiles with no answer yet. */
export type LocalDemand = {
	dashboardId: string;
	doc: Doc;
	/** Every tile of the tab: what its slices are read for. */
	widgets: readonly string[];
	/** The tiles with no answer: what is answered now. */
	missing: readonly string[];
	picks: Picks;
	source: TileSource;
	refreshKey?: string | number | undefined;
};

/** A tile a slice answers, and its columns as the server gave them. */
type Planned = { slice: number; columns: readonly ResultColumn[] };

type Held = {
	scope: string;
	response: SlicesResponse;
	slices: readonly (HeldSlice | undefined)[];
	tiles: ReadonlyMap<string, Planned | undefined>;
};

/** What a local answer and the server's must share: all but the drill and the receipt's timing. */
const compared = (t: TileAnswer) => {
	const { drill: _drill, receipt, ...rest } = t;
	return canonical({ ...rest, coverage: receipt.coverage, range: receipt.range ?? null });
};

/** A slice as read, held to answer from: none where it was refused or its rows do not read. */
function heldOf(local: LocalModule, read: SliceRead, calendar: Calendar): HeldSlice | undefined {
	if ("error" in read) return;
	const rows = local.sliceRows(read.slice, { rows: read.rows }, calendar);
	return rows === undefined ? rows : { ...rows, labels: read.labels, receipt: read.receipt };
}

/** The slices a client holds for one tab, and its tiles answered from them. */
export function createLocalTiles(clientOf: () => DashboardsClient, options: LocalOptions) {
	let held: Held | undefined;
	let loading: string | undefined;
	let module: LocalModule | undefined;
	const checked = new Map<string, TileAnswer>();
	/** Whose slices these are: the dashboard and version, the refresh, and the host's context. */
	const scopeOf = (d: LocalDemand) =>
		canonical([d.dashboardId, d.source ?? null, d.refreshKey ?? null, clientOf().contextKey]);

	const build = (local: LocalModule, scope: string, response: SlicesResponse): Held => ({
		scope,
		response,
		slices: response.slices.map((read) => heldOf(local, read, response.calendar)),
		tiles: new Map(
			response.tiles.map((t) => [
				t.widgetId,
				"slice" in t ? { slice: t.slice, columns: t.columns } : undefined,
			]),
		),
	});

	/** Reads the tab's slices for these picks, once at a time; a failed read leaves the server to answer. */
	const load = (d: LocalDemand) => {
		const client = clientOf();
		const key = canonical([scopeOf(d), d.picks]);
		if (loading === key || client.slices === undefined) return;
		loading = key;
		const version =
			d.source !== undefined && "version" in d.source ? { version: d.source.version } : {};
		const body = {
			dashboardId: d.dashboardId,
			widgets: d.widgets.slice(0, MAX_TILES_PER_REQUEST),
			picks: d.picks,
			...version,
		};
		void (async () => {
			module ??= await import("@derive-to/dashboards-core/local");
			const response = await client.slices?.(body);
			if (loading !== key || response === undefined) return;
			held = build(module, scopeOf(d), response);
		})()
			.catch(() => null)
			.finally(() => {
				if (loading === key) loading = undefined;
			});
	};

	/** One tile from its slice; "unanswered" where the slice holds it but cannot answer these picks. */
	const tileOf = async (local: LocalModule, now: Held, d: LocalDemand, widgetId: string) => {
		const planned = now.tiles.get(widgetId);
		const slice = planned === undefined ? undefined : now.slices[planned.slice];
		if (planned === undefined || slice === undefined) return;
		const tile = await local.localTile({
			model: now.response.model,
			doc: d.doc,
			widgetId,
			picks: d.picks,
			slice,
			columns: planned.columns,
			now: new Date(),
		});
		return tile ?? "unanswered";
	};

	/** The slices held for a demand, with the module that reads them; none, and a read started, where there are none. */
	const heldFor = (d: LocalDemand): { local: LocalModule; now: Held } | undefined => {
		const local = module;
		if (held !== undefined && local !== undefined && held.scope === scopeOf(d))
			return { local, now: held };
		load(d);
	};

	/** The tiles of the demand its slices answer, each as the server would answer it. */
	const answer = async (d: LocalDemand): Promise<Map<string, TileAnswer>> => {
		const answers = new Map<string, TileAnswer>();
		// A draft, a preview of a merge or an earlier version is the server's to answer.
		const versioned = d.source === undefined || "version" in d.source;
		const at = versioned ? heldFor(d) : undefined;
		if (at === undefined) return answers;
		const tiles = await Promise.all(d.missing.map((w) => tileOf(at.local, at.now, d, w)));
		for (const tile of tiles) if (typeof tile === "object") answers.set(tile.widgetId, tile);
		// A tile its slices did not answer under these picks, or one they were not read for: read again.
		if (tiles.includes("unanswered") || d.widgets.some((w) => !at.now.tiles.has(w))) load(d);
		if (options.onMismatch === undefined) return answers;
		for (const [widgetId, tile] of answers) checked.set(widgetId, tile);
		return new Map();
	};

	/** The server's answer of a tile, checked against the local one while local answers are checked. */
	const served = (widgetId: string, server: TileAnswer) => {
		const local = checked.get(widgetId);
		if (local === undefined) return;
		checked.delete(widgetId);
		if (compared(local) !== compared(server)) options.onMismatch?.({ widgetId, local, server });
	};

	return { answer, served };
}

export type LocalTiles = ReturnType<typeof createLocalTiles>;
