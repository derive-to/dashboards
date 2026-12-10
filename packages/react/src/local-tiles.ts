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

/**
 * A tile answered both ways while local answers are checked (`LocalOptions.onMismatch`), where
 * the two are not seen to be the same. `answer`: read over the same range, they differ. `range`:
 * they were read over different ranges (the server's now moved on past the slices'), so they
 * were not compared.
 */
export type LocalMismatch = {
	widgetId: string;
	local: TileAnswer;
	server: TileAnswer;
	kind: "answer" | "range";
};

/**
 * Tiles answered in the browser from slices the server reads once for a tab (`/dashboards/slices`).
 * A pick then draws every tile a slice holds at once, and the server answers only the rest. With
 * `onMismatch`, tiles are still drawn from the server's answers, and each local answer is only
 * compared with the server's: what differs, and what could not be compared, is told, for a host
 * checking them before it trusts them.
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

/** A tile a slice answers, its columns as the server gave them, and the controls it takes no pick of here. */
type Planned = { slice: number; columns: readonly ResultColumn[]; unheld: readonly string[] };

/**
 * What the slices say of a tile: the slice that answers it; `picked`, the server's only under the
 * picks the slices were read with (other picks may be answered here once read for them); or
 * none, the server's under any picks.
 */
type Tile = Planned | "picked" | undefined;

type Held = {
	scope: string;
	/** What the slices were read for: the scope, the picks and the tiles (`keyOf`). */
	key: string;
	at: number;
	response: SlicesResponse;
	slices: readonly (HeldSlice | undefined)[];
	tiles: ReadonlyMap<string, Tile>;
};

/**
 * A local answer against the server's, in all but the drill and the receipt's timing: the same,
 * or how they are not. Two answers read over different ranges (the server's now has moved past
 * the slices') hold different days by design: those are told apart as `range`, never as the same.
 */
export function compared(local: TileAnswer, server: TileAnswer): "same" | LocalMismatch["kind"] {
	const kept = (t: TileAnswer) => {
		const { drill: _drill, receipt, ...rest } = t;
		return canonical({ ...rest, coverage: receipt.coverage });
	};
	const ranges = canonical(local.receipt.range ?? null) === canonical(server.receipt.range ?? null);
	if (!ranges) return "range";
	return kept(local) === kept(server) ? "same" : "answer";
}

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

/**
 * The slices a client holds for one tab, and its tiles answered from them. `optionsOf` reads the
 * provider's `local` as it is now, so a new `onMismatch` is the one told.
 */
export function createLocalTiles(clientOf: () => DashboardsClient, optionsOf: () => LocalOptions) {
	let held: Held | undefined;
	let flight: { key: string; controller: AbortController } | undefined;
	let module: LocalModule | undefined;
	// Each call to answer: a later one makes an earlier one's wish to read again stale.
	let asks = 0;
	/** Whose slices these are: the dashboard and version, the refresh, and the host's context. */
	const scopeOf = (d: LocalDemand, client: DashboardsClient) =>
		canonical([d.dashboardId, d.source ?? null, d.refreshKey ?? null, client.contextKey]);
	/** What one read of slices is for: whose they are, the picks, and the tab's tiles. */
	const keyOf = (d: LocalDemand, client: DashboardsClient) =>
		canonical([scopeOf(d, client), d.picks, readFor(d)]);

	const build = (
		local: LocalModule,
		at: Pick<Held, "scope" | "key">,
		response: SlicesResponse,
	) => ({
		...at,
		at: Date.now(),
		response,
		slices: response.slices.map((read) => heldOf(local, read, response.calendar)),
		tiles: new Map(
			response.tiles.map((t): [string, Tile] => {
				if (!("slice" in t)) return [t.widgetId, t.picked === true ? "picked" : undefined];
				return [t.widgetId, { slice: t.slice, columns: t.columns, unheld: t.unheld ?? [] }];
			}),
		),
	});

	/**
	 * Reads the tab's slices for these picks and tiles, one read at a time, under the context
	 * asked with: a read for other picks, tiles or context ends this one, which then keeps
	 * nothing. A refusal drops what is held, so the server answers and says why; any other
	 * failure leaves the server to answer.
	 */
	const load = (d: LocalDemand) => {
		const client = clientOf();
		const key = keyOf(d, client);
		if (flight?.key === key || client.slices === undefined) return;
		flight?.controller.abort();
		const mine = { key, controller: new AbortController() };
		flight = mine;
		const at = { scope: scopeOf(d, client), key };
		const version =
			d.source !== undefined && "version" in d.source ? { version: d.source.version } : {};
		const body = { dashboardId: d.dashboardId, widgets: readFor(d), picks: d.picks, ...version };
		void (async () => {
			module ??= await import("@derive-to/dashboards-core/local");
			// Overtaken while the engine loaded: nothing is asked.
			if (flight !== mine) return;
			const response = await client.slices?.(body, mine.controller.signal);
			if (flight !== mine || response === undefined || clientOf() !== client) return;
			held = build(module, at, response);
		})()
			.catch((error: unknown) => {
				// Only the read asked now, under the context it was asked with, drops what is held.
				if (refusal(error) && flight === mine && clientOf() === client) held = undefined;
			})
			.finally(() => {
				if (flight === mine) flight = undefined;
			});
	};

	/**
	 * One tile from its slice; "unanswered" where the slice holds it but cannot answer these
	 * picks. A tile with a pick on a control it cannot take here is the server's, as planned.
	 */
	const tileOf = async (local: LocalModule, now: Held, d: LocalDemand, widgetId: string) => {
		const planned = now.tiles.get(widgetId);
		// The server's under the picks the slices were read with: other picks are read for.
		if (planned === "picked") return "unanswered";
		const slice = planned === undefined ? undefined : now.slices[planned.slice];
		if (planned === undefined || slice === undefined) return;
		if (planned.unheld.some((id) => d.picks[id] !== undefined)) return;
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

	/** Ends a read under way for other picks, tiles or context: what it would bring is not what is shown. */
	const endOthers = (d: LocalDemand) => {
		if (flight === undefined || flight.key === keyOf(d, clientOf())) return;
		flight.controller.abort();
		flight = undefined;
	};

	/** The tiles of the demand its slices answer, each as the server would answer it. */
	const answer = async (d: LocalDemand): Promise<Map<string, TileAnswer>> => {
		const answers = new Map<string, TileAnswer>();
		// A draft, a preview of a merge or an earlier version is the server's to answer.
		const versioned = d.source === undefined || "version" in d.source;
		const mine = ++asks;
		endOthers(d);
		const at = versioned ? heldFor(d) : undefined;
		if (at === undefined) return answers;
		const tiles = await Promise.all(d.missing.map((w) => tileOf(at.local, at.now, d, w)));
		for (const tile of tiles) if (typeof tile === "object") answers.set(tile.widgetId, tile);
		// A tile the slices did not answer under these picks, or one they were not read for: read
		// again, once. Slices read for exactly these picks and tiles answered all they can, and
		// what they left is the server's: asking again would be answered the same.
		const unread = readFor(d).some((w) => !at.now.tiles.has(w));
		const asked = at.now.key === keyOf(d, clientOf());
		// Only the demand asked last reads again: an earlier one's read would end the one wanted now.
		if (mine === asks && !asked && (tiles.includes("unanswered") || unread)) load(d);
		return answers;
	};

	return {
		answer,
		/** Whether local answers are only checked against the server's, not drawn. */
		checking: () => optionsOf().onMismatch !== undefined,
		mismatch: (m: LocalMismatch) => optionsOf().onMismatch?.(m),
		/** Ends a read of slices under way: its dashboard is no longer shown. */
		stop: () => {
			flight?.controller.abort();
			flight = undefined;
		},
	};
}

export type LocalTiles = ReturnType<typeof createLocalTiles>;
