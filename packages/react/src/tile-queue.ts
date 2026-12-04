import { MAX_TILES_PER_REQUEST, type TilesRequest } from "@derive-to/dashboards-core";
import { type DashboardsClient, DashboardsError } from "./client";
import { forSetup, mayPass, signedOut, tellSetup } from "./failure-words";
import { prioritizeTiles, type TilePriority } from "./tile-priority";
import { SIGNED_OUT, type TileStore } from "./tile-store";

type Entry = readonly [string, string];
type Demand = {
	keys: ReadonlyMap<string, string>;
	body: Omit<TilesRequest, "tiles">;
	priority: () => TilePriority;
	source?: string;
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
export function createTileQueue(store: TileStore, clientOf: () => DashboardsClient) {
	let demand: Demand | undefined;
	let active: Flight | undefined;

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
			const [widgetId, key] = entry;
			store.put(widgetId, key, line.ok ? line.result : { widgetId, error: line.error });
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
			if (active === flight) {
				active = undefined;
				pump();
			}
		}
	};

	function pump() {
		if (active !== undefined || demand === undefined) return;
		const missing = [...demand.keys].filter(([, key]) => !store.has(key));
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
	return {
		update: (next: Demand) => {
			demand = next;
			const wanted = new Set(next.keys.values());
			store.keepOnly(wanted, next.source);
			if (active !== undefined && !active.entries.some(([, key]) => wanted.has(key))) abort();
			pump();
		},
		stop: () => {
			demand = undefined;
			abort();
			store.stop();
		},
	};
}
