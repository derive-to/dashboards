import {
	type ApiError,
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
import { localDrill } from "./drill/served";
import type { TileSource } from "./tile-keys";

type LocalModule = typeof import("@derive-to/dashboards-core/local");

/**
 * A tile answered both ways while local answers are checked (`LocalOptions.onMismatch`), where
 * the two are not seen to be the same. `answer`: read over the same range, they differ. `range`:
 * they were read over different ranges (the server's now moved on past the slices'), so they
 * were not compared. `refused`: the server refused the tile (`error`), so nothing was compared.
 */
export type LocalMismatch =
	| { widgetId: string; local: TileAnswer; server: TileAnswer; kind: "answer" | "range" }
	| { widgetId: string; local: TileAnswer; error: ApiError; kind: "refused" };

/** One tile compared while local answers are checked: the same, or how it was not (`LocalMismatch`). */
export type LocalCheck = { widgetId: string; kind: "same" | LocalMismatch["kind"] };

/**
 * Tiles answered in the browser from slices the server reads once for a tab (`/dashboards/slices`).
 * A pick then draws every tile a slice holds at once, and the server answers only the rest. With
 * `onMismatch` or `onCheck`, tiles are still drawn from the server's answers, and each local answer
 * is only compared with the server's: `onCheck` is told every comparison, `onMismatch` what differs
 * and what could not be compared, for a host checking them before it trusts them. Slices that
 * arrive after the server answered a tile are compared with it then.
 */
export type LocalOptions = {
	onMismatch?: (mismatch: LocalMismatch) => void;
	onCheck?: (check: LocalCheck) => void;
};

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

/** A tile a slice answers: its columns as the server gave them, the controls it takes no pick of here, whether it drills. */
type Planned = {
	slice: number;
	columns: readonly ResultColumn[];
	unheld: readonly string[];
	drills: boolean;
};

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
	/** The fields the viewer may filter on themselves here (`SlicesResponse.filterable`). */
	filterable: ReadonlySet<string>;
};

/**
 * A float as two reads of it agree on: twelve significant digits. A sum of floats regrouped in
 * the browser can differ from the server's in its last bits; an exact number (`{ t, v }`) is
 * text, and compared whole.
 */
function settled(value: unknown): unknown {
	if (typeof value === "number")
		return Number.isInteger(value) ? value : Number(value.toPrecision(12));
	if (Array.isArray(value)) return value.map((v) => settled(v));
	if (typeof value === "object" && value !== null)
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, settled(v)]));
	return value;
}

/**
 * Rows as a set of rows, in no order. A query with no order of its own leaves the order of its
 * groups to whoever answers it (a host's engine ranks them by its own default, ties as they
 * come), so two right answers can list the same rows in two orders.
 */
const anyOrder = (rows: TileAnswer["rows"]): string[] =>
	rows.map((row) => canonical(settled(row))).toSorted();

/**
 * A local answer against the server's, in all but the drill, the receipt's timing and the order
 * of the rows: the same, or how they are not. Two answers read over different ranges (the
 * server's now has moved past the slices') hold different days by design: those are told apart
 * as `range`, never as the same.
 */
export function compared(local: TileAnswer, server: TileAnswer): "same" | "answer" | "range" {
	const kept = (t: TileAnswer) => {
		const { drill: _drill, receipt, rows, whole, compare, ...rest } = t;
		return canonical(
			settled({
				...rest,
				rows: anyOrder(rows),
				...(whole && { whole: anyOrder(whole.rows) }),
				...(compare && {
					compare: {
						...compare,
						rows: anyOrder(compare.rows),
						...(compare.whole && { whole: anyOrder(compare.whole.rows) }),
					},
				}),
				coverage: receipt.coverage,
			}),
		);
	};
	const ranges = canonical(local.receipt.range ?? null) === canonical(server.receipt.range ?? null);
	if (!ranges) return "range";
	return kept(local) === kept(server) ? "same" : "answer";
}

/** An error of a host's callback, reported where the runtime reports errors, else on the console. */
function reported(error: unknown): void {
	if (typeof globalThis.reportError === "function") globalThis.reportError(error);
	// oxlint-disable-next-line no-console -- no runtime reporter to give it to
	else console.error(error);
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
	// The last read refused (signed out, no access, a pick the server will not take): not asked
	// again for the same picks, tiles and context, whose tiles the server answers and explains.
	let refused: string | undefined;
	let warned = false;
	let module: LocalModule | undefined;
	// Each call to answer: a later one makes an earlier one's wish to read again stale.
	let asks = 0;
	// Told when a read of slices is held: what is shown may be compared with them now.
	const arrivals = new Set<() => void>();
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
				const planned = { slice: t.slice, columns: t.columns, unheld: t.unheld ?? [] };
				return [t.widgetId, { ...planned, drills: t.drills !== false }];
			}),
		),
		filterable: new Set(response.filterable),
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
		if (flight?.key === key || refused === key || readFor(d).length === 0) return;
		if (client.slices === undefined) {
			if (!warned)
				// oxlint-disable-next-line no-console -- a host's own client without `slices` is a setup a developer reads about here.
				console.warn(
					"derive-dashboards: `local` is on, but the dashboards client has no `slices`, so every tile is answered by the server.",
				);
			warned = true;
			return;
		}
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
			refused = undefined;
			for (const arrived of arrivals) arrived();
		})()
			.catch((error: unknown) => {
				// Only the read asked now, under the context it was asked with, drops what is held.
				if (!refusal(error) || flight !== mine || clientOf() !== client) return;
				held = undefined;
				refused = key;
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
			maxRows: response.maxRows,
			filterable: now.filterable,
			...(response.policy === undefined ? {} : { policy: response.policy }),
		});
		if (tile === undefined) return "unanswered";
		// A tile the server drills is drawn with marks a click opens (on the server's answer).
		return planned.drills ? { ...tile, drill: localDrill(tile) } : tile;
	};

	/** The slices held for a demand, with the module that reads them; none, and a read started, where there are none. */
	const heldFor = (d: LocalDemand): { local: LocalModule; now: Held } | undefined => {
		const local = module;
		const now = held !== undefined && Date.now() - held.at < KEPT_MS ? held : undefined;
		const ours = local !== undefined && now?.scope === scopeOf(d, clientOf());
		if (!ours) load(d);
		return ours && now !== undefined ? { local, now } : undefined;
	};

	/**
	 * The tiles of a demand the held slices may answer, read without asking anything: a tile not
	 * among them is the server's, and is asked for at once rather than after the local pass.
	 */
	const claims = (d: LocalDemand): ReadonlySet<string> => {
		const now = held;
		const versioned = d.source === undefined || "version" in d.source;
		const ours =
			versioned &&
			module !== undefined &&
			now !== undefined &&
			Date.now() - now.at < KEPT_MS &&
			now.scope === scopeOf(d, clientOf());
		if (!ours) return new Set();
		const takes = (w: string) => {
			const planned = now.tiles.get(w);
			if (planned === undefined || planned === "picked") return false;
			return !planned.unheld.some((id) => d.picks[id] !== undefined);
		};
		return new Set(d.missing.filter((w) => takes(w)));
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
		claims,
		/** Whether local answers are only checked against the server's, not drawn. */
		checking: () => optionsOf().onMismatch !== undefined || optionsOf().onCheck !== undefined,
		/**
		 * Tells the host one comparison: `onCheck` always, `onMismatch` where they differ. A host's
		 * callback that throws is reported, and draws nothing less.
		 */
		mismatch: (m: LocalMismatch | { widgetId: string; kind: "same" }) => {
			told(() => optionsOf().onCheck?.({ widgetId: m.widgetId, kind: m.kind }));
			if (m.kind !== "same") told(() => optionsOf().onMismatch?.(m));
		},
		/** Calls `listener` each time a read of slices is held; gives what stops it. */
		arrived: (listener: () => void) => {
			arrivals.add(listener);
			return () => {
				arrivals.delete(listener);
			};
		},
		/**
		 * What the holder holds, for the checks that run it against specs/LocalSlices.tla: the key
		 * of the read under way, of the slices held and whether they are fresh, and of the read refused.
		 */
		inspect: () => ({
			flight: flight?.key,
			held: held?.key,
			fresh: held !== undefined && Date.now() - held.at < KEPT_MS,
			refused,
		}),
		/** Ends a read of slices under way: its dashboard is no longer shown. */
		stop: () => {
			flight?.controller.abort();
			flight = undefined;
		},
	};
}

export type LocalTiles = ReturnType<typeof createLocalTiles>;

/** Calls a host's callback: one that throws is reported, and stops neither the other nor a draw. */
function told(callback: () => void) {
	try {
		callback();
	} catch (error) {
		reported(error);
	}
}
