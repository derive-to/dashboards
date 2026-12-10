import { MAX_TILES_PER_REQUEST, type TilesRequest } from "@derive-to/dashboards-core";
import { type DashboardsClient, DashboardsError } from "./client";
import { forSetup, mayPass, signedOut, tellSetup } from "./failure-words";
import { nextFlight, type TilePriority } from "./tile-priority";
import { SIGNED_OUT, type TileStore } from "./tile-store";

type Entry = readonly [string, string];
type Demand = {
	keys: ReadonlyMap<string, string>;
	body: Omit<TilesRequest, "tiles">;
	priority: () => TilePriority;
	source?: string;
};
type Flight = {
	entries: readonly Entry[];
	controller: AbortController;
	/** It has answered a tile: its tiles are at work on the server. */
	answered: boolean;
};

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

/**
 * One stream at a time, but one: the tiles a person looks at go first and alone, and once their
 * stream answers a tile the rest may start beside it, so one slow tile on screen holds back no
 * tile off it. Read the viewport again when admitting the next chunk.
 */
export function createTileQueue(
	store: TileStore,
	clientOf: () => DashboardsClient,
	onAsk: () => void = () => {},
) {
	let demand: Demand | undefined;
	let flights: readonly Flight[] = [];
	const flying = (flight: Flight) => flights.includes(flight);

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
		// A failure that settles more than its own stream stops the other one too, so no later
		// answer of it overwrites the refusal.
		if (affected !== "flight") abort();
		if (affected === "access" || affected === "version") {
			rejectBoard(reason);
			if (affected === "access") store.deny(reason.message);
			return;
		}
		const entries = affected === "remaining" && demand !== undefined ? demand.keys : flight.entries;
		rejectEntries(entries, reason);
	};

	/** A stream's first answer: its tiles are at work, so the rest may start beside it. */
	const answered = (flight: Flight) => {
		if (flight.answered) return;
		flight.answered = true;
		pump();
	};

	const consume = async (flight: Flight, body: Demand["body"]) => {
		const tiles = flight.entries.map(([widgetId]) => ({ widgetId }));
		const seen = new Set<number>();
		for await (const line of clientOf().tiles({ ...body, tiles }, flight.controller.signal)) {
			if (!flying(flight)) return;
			if ("done" in line) break;
			const entry = flight.entries[line.i];
			if (entry === undefined) continue;
			if (!line.ok && line.error.code === "VERSION_CONFLICT") {
				abort();
				rejectBoard(line.error);
				return;
			}
			store.admit();
			seen.add(line.i);
			const [widgetId, key] = entry;
			store.put(widgetId, key, line.ok ? line.result : { widgetId, error: line.error });
			answered(flight);
		}
		if (flying(flight) && seen.size < tiles.length)
			throw new Error("The tile stream ended before every tile answered.");
	};

	const read = async (flight: Flight, body: Demand["body"]) => {
		try {
			await consume(flight, body);
		} catch (error) {
			if (flying(flight)) fail(flight, error);
		} finally {
			if (flying(flight)) {
				flights = flights.filter((f) => f !== flight);
				pump();
			}
		}
	};

	function pump() {
		if (demand === undefined) return;
		// A second stream only beside one that answers: the looked-at tiles go first of the missing
		// ones (`nextFlight`), so tiles that come on screen never wait for a stream off it.
		const [first] = flights;
		if (first !== undefined && (flights.length > 1 || !first.answered)) return;
		const asked = new Set(flights.flatMap((f) => f.entries.map(([, key]) => key)));
		const missing = [...demand.keys].filter(([, key]) => !store.has(key) && !asked.has(key));
		if (missing.length === 0) return;
		const { entries } = nextFlight(missing, demand.priority(), MAX_TILES_PER_REQUEST);
		const flight = { entries, controller: new AbortController(), answered: false };
		flights = [...flights, flight];
		// Its tiles are now asked for: they show they are at work, the queued ones do not.
		onAsk();
		void read(flight, demand.body);
	}

	const abort = () => {
		const old = flights;
		flights = [];
		for (const flight of old) flight.controller.abort();
	};
	return {
		/**
		 * Whether a stream on its way asks for this tile now, not only queues it. Before the queue has
		 * a demand (the server's drawing, the first frame) every tile is on its way.
		 */
		asking: (key: string) =>
			demand === undefined || flights.some((f) => f.entries.some(([, asked]) => asked === key)),
		update: (next: Demand) => {
			demand = next;
			const wanted = new Set(next.keys.values());
			store.keepOnly(wanted, next.source);
			// A stream left with no wanted tile still to answer gives its place up.
			for (const flight of flights)
				if (!flight.entries.some(([, key]) => wanted.has(key) && !store.has(key))) {
					flights = flights.filter((f) => f !== flight);
					flight.controller.abort();
				}
			pump();
		},
		stop: () => {
			demand = undefined;
			abort();
			store.stop();
		},
	};
}
