import {
	MAX_TILES_PER_REQUEST,
	type TileAnswer,
	type TileLine,
	type TilesRequest,
} from "@derive-to/dashboards-core";
import { type DashboardsClient, DashboardsError } from "./client";
import { forSetup, mayPass, signedOut, tellSetup } from "./failure-words";
import { compared, type LocalDemand, type LocalTiles } from "./local-tiles";
import { nextFlight, type TilePriority } from "./tile-priority";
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
 * tile off it. Read the viewport again when admitting the next chunk. With `local`, the tiles
 * answered in the browser are drawn first, and the streams ask only for the rest.
 */
export function createTileQueue(
	store: TileStore,
	clientOf: () => DashboardsClient,
	local?: LocalTiles,
	onAsk: () => void = () => {},
) {
	let demand: Demand | undefined;
	let flights: readonly Flight[] = [];
	const flying = (flight: Flight) => flights.includes(flight);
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
	// Tiles the local pass under way may answer: the server is not asked for them until it ends.
	let claimed: ReadonlySet<string> = new Set();

	/** Whether the server's answer of a tile is still awaited: it has none, or one from here that a click asked the server for. */
	const awaited = (key: string) => !store.has(key) || served.has(key);

	const rejectBoard = (error: { code: string; message: string }) => {
		// A local pass under way draws nothing over the refusal.
		pass++;
		claimed = new Set();
		store.clear();
		for (const [widgetId, key] of demand?.keys ?? []) store.put(widgetId, key, { widgetId, error });
	};

	const rejectEntries = (entries: Iterable<Entry>, error: { code: string; message: string }) => {
		for (const [widgetId, key] of entries)
			if (!store.has(key)) store.put(widgetId, key, { widgetId, error });
	};

	/** The tiles a failure settles: its own stream's, or every tile asked for now. */
	const settledBy = (affected: ReturnType<typeof failedDemand>, flight: Flight): Iterable<Entry> =>
		affected === "flight" || demand === undefined ? flight.entries : demand.keys;

	/** Each local answer held to check against a tile a failure settles: told it was refused. */
	const refuseChecks = (entries: Iterable<Entry>, error: { code: string; message: string }) => {
		for (const [widgetId, key] of entries) {
			const mine = checks.get(key);
			checks.delete(key);
			if (mine !== undefined) local?.mismatch({ widgetId, local: mine, error, kind: "refused" });
		}
	};

	const fail = (flight: Flight, error: unknown) => {
		if (error instanceof DashboardsError && forSetup(error)) tellSetup(error.message);
		const reason = {
			code: failureCode(error),
			message: error instanceof Error ? error.message : String(error),
		};
		const affected = failedDemand(error);
		refuseChecks(settledBy(affected, flight), reason);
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

	/** A local answer held to check, against the server's line for its tile: what is not the same is told. */
	const check = (widgetId: string, key: string, line: Extract<TileLine, { i: number }>) => {
		const mine = checks.get(key);
		checks.delete(key);
		if (mine === undefined || local === undefined) return;
		if (!line.ok) {
			local.mismatch({ widgetId, local: mine, error: line.error, kind: "refused" });
			return;
		}
		const kind = compared(mine, line.result);
		if (kind !== "same") local.mismatch({ widgetId, local: mine, server: line.result, kind });
	};

	/**
	 * A tile the server answered: told to local answers, and drawn. A refusal of a tile asked for
	 * only to drill it keeps the answer drawn from here, and its asker is told.
	 */
	const took = ([widgetId, key]: Entry, line: Extract<TileLine, { i: number }>) => {
		check(widgetId, key, line);
		if (!line.ok && served.has(key)) {
			unanswered(key);
			return;
		}
		served.delete(key);
		store.put(widgetId, key, line.ok ? line.result : { widgetId, error: line.error });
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
			took(entry, line);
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
			// Asked once each: a tile the server did not answer keeps its answer from here.
			for (const [, key] of flight.entries) unanswered(key);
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
		const missing = [...demand.keys].filter(
			([, key]) => awaited(key) && !asked.has(key) && !claimed.has(key),
		);
		if (missing.length === 0) return;
		const { entries } = nextFlight(missing, demand.priority(), MAX_TILES_PER_REQUEST);
		const flight = { entries, controller: new AbortController(), answered: false };
		flights = [...flights, flight];
		// Its tiles are now asked for: they show they are at work, the queued ones do not.
		onAsk();
		void read(flight, demand.body);
	}

	/** Ends every stream: no tile asked for only to drill it will be answered, so each asker is told. */
	const abort = () => {
		const old = flights;
		flights = [];
		for (const flight of old) flight.controller.abort();
		for (const key of served.keys()) unanswered(key);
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
		// The tiles the held slices cannot answer are asked for now, beside the local pass. While
		// checking, none is asked for until the pass ends: each local answer is then held to compare
		// with the server's when it comes.
		const checking = local?.checking() === true;
		const claims = local?.claims({ ...tab, missing: missing.map(([w]) => w) });
		const held = ([w]: Entry) => checking || claims?.has(w) === true;
		claimed = new Set(missing.filter((e) => held(e)).map(([, key]) => key));
		pump();
		const answers = await localAnswers(tab, missing);
		if (mine !== pass) return;
		claimed = new Set();
		for (const [widgetId, key] of missing) {
			const answer = answers?.get(widgetId);
			if (answer === undefined) continue;
			if (local?.checking() === true) checks.set(key, answer);
			else store.put(widgetId, key, answer);
		}
		pump();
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
			for (const key of checks.keys()) if (!wanted.has(key)) checks.delete(key);
			for (const key of served.keys()) if (!wanted.has(key)) unanswered(key);
			// A stream left with no wanted tile still to answer gives its place up.
			for (const flight of flights)
				if (!flight.entries.some(([, key]) => wanted.has(key) && awaited(key))) {
					flights = flights.filter((f) => f !== flight);
					flight.controller.abort();
				}
			if (local !== undefined && next.local !== undefined) void answerLocally(next, next.local);
			else {
				pass++;
				claimed = new Set();
				pump();
			}
		},
		/**
		 * Asks the server for a tile though it is answered here: its answer seals what it drills.
		 * `lost` is called where the server will not answer it (the request failed or was refused,
		 * the tile is no longer shown under these picks).
		 */
		serve: (widgetId: string, lost?: () => void) => {
			const key = demand?.keys.get(widgetId);
			if (key === undefined) {
				lost?.();
				return;
			}
			served.set(key, lost);
			pump();
		},
		stop: () => {
			pass++;
			claimed = new Set();
			checks.clear();
			local?.stop();
			demand = undefined;
			abort();
			store.stop();
		},
	};
}
