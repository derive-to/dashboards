import {
	MAX_TILES_PER_REQUEST,
	type TileAnswer,
	type TileLine,
	type TilesRequest,
} from "@derive-to/dashboards-core";
import { type DashboardsClient, DashboardsError } from "./client";
import { forSetup, mayPass, signedOut, tellSetup } from "./failure-words";
import { compared, type LocalDemand, type LocalTiles } from "./local-tiles";
import { prioritizeTiles, type TilePriority } from "./tile-priority";
import { SIGNED_OUT, type TileStore } from "./tile-store";

type Entry = readonly [string, string];
type Demand = {
	keys: ReadonlyMap<string, string>;
	body: Omit<TilesRequest, "tiles">;
	priority: () => TilePriority;
	source?: string;
	/** The tab as local answers read it, where the provider answers tiles locally. */
	local?: Omit<LocalDemand, "missing">;
};
type Flight = { entries: readonly Entry[]; controller: AbortController };

function failureCode(error: unknown) {
	if (signedOut(error)) return SIGNED_OUT;
	if (!(error instanceof DashboardsError)) return "TILES_FAILED";
	if (error.status === 429 || error.status === 425) return "TILES_BUSY";
	if (error.status >= 500) return "TILES_SERVER";
	if (mayPass(error) || forSetup(error)) return "TILES_FAILED";
	return error.code;
}

/** Whether this failure also settles tiles the board has not sent yet. */
function failedDemand(error: unknown): "access" | "version" | "remaining" | "flight" {
	if (signedOut(error)) return "remaining";
	if (!(error instanceof DashboardsError)) return "flight";
	if ([408, 425, 429].includes(error.status)) return "remaining";
	if (forSetup(error)) return "flight";
	if (error.status === 403 || error.status === 404) return "access";
	if (error.code === "VERSION_CONFLICT") return "version";
	return error.status === 400 ? "remaining" : "flight";
}

/** One stream at a time. Read the viewport again when admitting the next chunk. */
export function createTileQueue(
	store: TileStore,
	clientOf: () => DashboardsClient,
	local?: LocalTiles,
) {
	let demand: Demand | undefined;
	let active: Flight | undefined;
	// Each update's local pass: a later update's pass makes an earlier one's answers stale.
	let pass = 0;
	// Tiles answered here that the server is asked for all the same (a click to drill them), each
	// with what to do where the server does not answer it.
	const served = new Map<string, (() => void) | undefined>();
	/** A tile asked for that will not be answered: its asker is told, once. */
	const unanswered = (key: string) => {
		const told = served.get(key);
		if (served.delete(key)) told?.();
	};
	// Local answers held only to check against the server's, by tile key (`LocalOptions.onMismatch`).
	const checks = new Map<string, TileAnswer>();

	const rejectBoard = (error: { code: string; message: string }) => {
		store.clear();
		for (const [widgetId, key] of demand?.keys ?? []) store.put(widgetId, key, { widgetId, error });
	};

	const rejectEntries = (entries: Iterable<Entry>, error: { code: string; message: string }) => {
		for (const [widgetId, key] of entries)
			if (!store.has(key)) store.put(widgetId, key, { widgetId, error });
	};

	const fail = (flight: Flight, error: unknown) => {
		if (error instanceof DashboardsError && forSetup(error)) tellSetup(error.message);
		const reason = {
			code: failureCode(error),
			message: error instanceof Error ? error.message : String(error),
		};
		const affected = failedDemand(error);
		if (affected === "access" || affected === "version") {
			rejectBoard(reason);
			if (affected === "access") store.deny(reason.message);
			return;
		}
		const entries = affected === "remaining" && demand !== undefined ? demand.keys : flight.entries;
		rejectEntries(entries, reason);
	};

	/** A tile the server answered: told to local answers, and drawn. */
	const took = ([widgetId, key]: Entry, line: Extract<TileLine, { i: number }>) => {
		const checked = checks.get(key);
		checks.delete(key);
		const kind = line.ok && checked !== undefined ? compared(checked, line.result) : "same";
		if (line.ok && checked !== undefined && kind !== "same")
			local?.mismatch({ widgetId, local: checked, server: line.result, kind });
		served.delete(key);
		store.put(widgetId, key, line.ok ? line.result : { widgetId, error: line.error });
	};

	const consume = async (flight: Flight, body: Demand["body"]) => {
		const tiles = flight.entries.map(([widgetId]) => ({ widgetId }));
		const seen = new Set<number>();
		for await (const line of clientOf().tiles({ ...body, tiles }, flight.controller.signal)) {
			if (active !== flight) return;
			if ("done" in line) break;
			const entry = flight.entries[line.i];
			if (entry === undefined) continue;
			if (!line.ok && line.error.code === "VERSION_CONFLICT") {
				flight.controller.abort();
				rejectBoard(line.error);
				return;
			}
			store.admit();
			seen.add(line.i);
			took(entry, line);
		}
		if (active === flight && seen.size < tiles.length)
			throw new Error("The tile stream ended before every tile answered.");
	};

	const read = async (flight: Flight, body: Demand["body"]) => {
		try {
			await consume(flight, body);
		} catch (error) {
			if (active === flight) fail(flight, error);
		} finally {
			// Asked once each: a tile the server did not answer keeps its answer from here.
			for (const [, key] of flight.entries) unanswered(key);
			if (active === flight) {
				active = undefined;
				pump();
			}
		}
	};

	function pump() {
		if (active !== undefined || demand === undefined) return;
		const missing = [...demand.keys].filter(([, key]) => !store.has(key) || served.has(key));
		if (missing.length === 0) return;
		const entries = prioritizeTiles(missing, demand.priority()).slice(0, MAX_TILES_PER_REQUEST);
		const flight = { entries, controller: new AbortController() };
		active = flight;
		void read(flight, demand.body);
	}

	const abort = () => {
		const old = active;
		active = undefined;
		old?.controller.abort();
	};
	/**
	 * The tiles local answers give, drawn at once; then the server is asked for the rest. A pass
	 * that a later update overtook draws nothing. Local answers never fail a tile: a pass that
	 * throws leaves every tile to the server.
	 */
	/** The local answers of the tiles with none: none at all where the pass throws. */
	const localAnswers = async (tab: Omit<LocalDemand, "missing">, missing: readonly Entry[]) => {
		try {
			return await local?.answer({ ...tab, missing: missing.map(([w]) => w) });
		} catch {
			return new Map<string, never>();
		}
	};
	const answerLocally = async (next: Demand, tab: Omit<LocalDemand, "missing">) => {
		const mine = ++pass;
		const missing = [...next.keys].filter(([, key]) => !store.has(key));
		const answers = await localAnswers(tab, missing);
		if (mine !== pass) return;
		for (const [widgetId, key] of missing) {
			const answer = answers?.get(widgetId);
			if (answer === undefined) continue;
			if (local?.checking() === true) checks.set(key, answer);
			else store.put(widgetId, key, answer);
		}
		pump();
	};
	return {
		update: (next: Demand) => {
			demand = next;
			const wanted = new Set(next.keys.values());
			store.keepOnly(wanted, next.source);
			for (const key of checks.keys()) if (!wanted.has(key)) checks.delete(key);
			for (const key of served.keys()) if (!wanted.has(key)) unanswered(key);
			if (active !== undefined && !active.entries.some(([, key]) => wanted.has(key))) abort();
			if (local !== undefined && next.local !== undefined) void answerLocally(next, next.local);
			else {
				pass++;
				pump();
			}
		},
		/**
		 * Asks the server for a tile though it is answered here: its answer seals what it drills.
		 * `lost` is called where the server will not answer it (the request failed, the tile is no
		 * longer shown under these picks).
		 */
		serve: (widgetId: string, lost?: () => void) => {
			const key = demand?.keys.get(widgetId);
			if (key === undefined) return lost?.();
			served.set(key, lost);
			pump();
		},
		stop: () => {
			pass++;
			checks.clear();
			for (const key of served.keys()) unanswered(key);
			local?.stop();
			demand = undefined;
			abort();
			store.stop();
		},
	};
}
