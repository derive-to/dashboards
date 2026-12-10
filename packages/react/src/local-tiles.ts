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
import { type DashboardsClient, DashboardsError } from "./client";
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

/**
 * How long a tab's slices answer before they are read again: a slice is as fresh as the tile
 * answers it was read with, and a read again also hears a refusal (signed out, no access, a newer
 * version) that answering in the browser would not.
 */
const KEPT_MS = 5 * 60 * 1000;

/** A tile a slice answers, and its columns as the server gave them. */
type Planned = { slice: number; columns: readonly ResultColumn[] };

type Held = {
	scope: string;
	at: number;
	response: SlicesResponse;
	slices: readonly (HeldSlice | undefined)[];
	tiles: ReadonlyMap<string, Planned | undefined>;
};

/**
 * Whether a local answer and the server's differ: in all but the drill and the receipt's timing.
 * Two answers read over different ranges (the server's now has moved past the slice's) are not
 * compared: their days differ by design.
 */
export const differs = (local: TileAnswer, server: TileAnswer) => {
	const kept = (t: TileAnswer) => {
		const { drill: _drill, receipt, ...rest } = t;
		return canonical({ ...rest, coverage: receipt.coverage });
	};
	const ranges = canonical(local.receipt.range ?? null) === canonical(server.receipt.range ?? null);
	return ranges && kept(local) !== kept(server);
};

/** A slice as read, held to answer from: none where it was refused or its rows do not read. */
function heldOf(local: LocalModule, read: SliceRead, calendar: Calendar): HeldSlice | undefined {
	if ("error" in read) return;
	const rows = local.sliceRows(read.slice, { rows: read.rows }, calendar);
	return rows === undefined ? rows : { ...rows, labels: read.labels, receipt: read.receipt };
}

/** The tiles of a tab its slices are read for: the first a slices request takes. */
const readFor = (d: LocalDemand) => d.widgets.slice(0, MAX_TILES_PER_REQUEST);

/** A refusal that says the held slices may no longer be read: the server's answers say why. */
const refusal = (error: unknown) =>
	error instanceof DashboardsError && [401, 403, 404, 409].includes(error.status);

/** The slices a client holds for one tab, and its tiles answered from them. */
export function createLocalTiles(clientOf: () => DashboardsClient, options: LocalOptions) {
	let held: Held | undefined;
	let loading: string | undefined;
	let module: LocalModule | undefined;
	/** Whose slices these are: the dashboard and version, the refresh, and the host's context. */
	const scopeOf = (d: LocalDemand, client: DashboardsClient) =>
		canonical([d.dashboardId, d.source ?? null, d.refreshKey ?? null, client.contextKey]);

	const build = (local: LocalModule, scope: string, response: SlicesResponse): Held => ({
		scope,
		at: Date.now(),
		response,
		slices: response.slices.map((read) => heldOf(local, read, response.calendar)),
		tiles: new Map(
			response.tiles.map((t) => [
				t.widgetId,
				"slice" in t ? { slice: t.slice, columns: t.columns } : undefined,
			]),
		),
	});

	/**
	 * Reads the tab's slices for these picks, once at a time, under the context asked with: a
	 * context that changed meanwhile keeps nothing of it. A refusal drops what is held, so the
	 * server answers and says why; any other failure leaves the server to answer.
	 */
	const load = (d: LocalDemand) => {
		const client = clientOf();
		const scope = scopeOf(d, client);
		const key = canonical([scope, d.picks]);
		if (loading === key || client.slices === undefined) return;
		loading = key;
		const version =
			d.source !== undefined && "version" in d.source ? { version: d.source.version } : {};
		const body = { dashboardId: d.dashboardId, widgets: readFor(d), picks: d.picks, ...version };
		void (async () => {
			module ??= await import("@derive-to/dashboards-core/local");
			const response = await client.slices?.(body);
			if (loading !== key || response === undefined || clientOf() !== client) return;
			held = build(module, scope, response);
		})()
			.catch((error: unknown) => {
				// Only the read for the context and picks asked now drops what is held.
				if (refusal(error) && loading === key && clientOf() === client) held = undefined;
			})
			.finally(() => {
				if (loading === key) loading = undefined;
			});
	};

	/** One tile from its slice; "unanswered" where the slice holds it but cannot answer these picks. */
	const tileOf = async (local: LocalModule, now: Held, d: LocalDemand, widgetId: string) => {
		const planned = now.tiles.get(widgetId);
		const slice = planned === undefined ? undefined : now.slices[planned.slice];
		if (planned === undefined || slice === undefined) return;
		const { response } = now;
		const tile = await local.localTile({
			model: response.model,
			doc: d.doc,
			widgetId,
			picks: d.picks,
			slice,
			columns: planned.columns,
			now: new Date(response.now),
			...(response.policy === undefined ? {} : { policy: response.policy }),
			...(response.maxRows === undefined ? {} : { maxRows: response.maxRows }),
		});
		return tile ?? "unanswered";
	};

	/** The slices held for a demand, with the module that reads them; none, and a read started, where there are none. */
	const heldFor = (d: LocalDemand): { local: LocalModule; now: Held } | undefined => {
		const local = module;
		const now = held !== undefined && Date.now() - held.at < KEPT_MS ? held : undefined;
		const ours = local !== undefined && now?.scope === scopeOf(d, clientOf());
		if (!ours) load(d);
		return ours && now !== undefined ? { local, now } : undefined;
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
		const unread = readFor(d).some((w) => !at.now.tiles.has(w));
		if (tiles.includes("unanswered") || unread) load(d);
		return answers;
	};

	return {
		answer,
		/** Whether local answers are only checked against the server's, not drawn. */
		checking: options.onMismatch !== undefined,
		mismatch: (m: LocalMismatch) => options.onMismatch?.(m),
	};
}

export type LocalTiles = ReturnType<typeof createLocalTiles>;
