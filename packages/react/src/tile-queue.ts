import {
	type ApiError,
	MAX_TILES_PER_REQUEST,
	type TileAnswer,
	type TileLine,
	type TilesRequest,
} from "@derive-to/dashboards-core";
import { type DashboardsClient, DashboardsError } from "./client";
import { forSetup, mayPass, signedOut, tellSetup } from "./failure-words";
import { type LocalDemand, type LocalTiles, compared as sameAs } from "./local-tiles";
import { tileBatch } from "./tile-batch";
import { FIRST_BATCH, nextFlight, type TilePriority } from "./tile-priority";
import type { Companions } from "./tile-queries";
import { SIGNED_OUT, type TileStore } from "./tile-store";

/** The streams of looked-at tiles a board that defers the rest keeps open at once. */
const LOOKED_STREAMS = 3;
/** The tiles of one of its streams that no one is looking at. */
const UNLOOKED_BATCH = 3;

type Entry = readonly [string, string];
type Demand = {
	companions?: Companions;
	keys: ReadonlyMap<string, string>;
	body: Omit<TilesRequest, "tiles">;
	priority: () => TilePriority;
	source?: string;
	/** The tab as local answers read it, where the provider answers tiles locally. */
	local?: Omit<LocalDemand, "missing">;
};
type Flight = ReturnType<typeof tileBatch> & {
	controller: AbortController;
	/** It has answered a tile: its tiles are at work on the server. */
	answered: boolean;
};

/** What a board shows, as text: other picks or another source are another view. */
const viewOf = ({ source, body }: Demand) => JSON.stringify([source, body]);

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
 *
 * A board that defers the tiles below the screen (`TilePriority.defer`) differs: it opens with a
 * small stream (`FIRST_BATCH`), the rest of what a person looks at goes beside it at once, and
 * the tiles no one looks at wait for those streams to end, then go a few at a time.
 */
export function createTileQueue(
	store: TileStore,
	clientOf: () => DashboardsClient,
	local?: LocalTiles,
	onAsk: () => void = () => {},
) {
	let demand: Demand | undefined;
	let flights: readonly Flight[] = [];
	// The view a deferring board last opened, once its first stream is asked for.
	let opened: string | undefined;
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
	// Tiles whose local answer was compared with the server's: each is told once while checking.
	const compared = new Set<string>();
	// Whether the last demand was checked: a host that stops checking and starts again checks anew.
	let checkedLast = false;

	/** The tiles the streams on their way ask for now. */
	const inFlight = () => new Set(flights.flatMap((f) => f.entries.map(([, key]) => key)));

	/** Whether the server's answer of a tile is still awaited: it has none, or one from here that a click asked the server for. */
	const awaited = (key: string) => !store.has(key) || served.has(key);

	/** Each local answer held to check against a tile a failure settles: told it was refused. */
	const refuseChecks = (entries: Iterable<Entry>, error: ApiError) => {
		for (const [widgetId, key] of entries) {
			const mine = checks.get(key);
			checks.delete(key);
			if (mine !== undefined) tell(widgetId, key, mine, error);
		}
	};

	/** The dashboard refused (a version conflict, no access): each held check is told, then every tile shows it. */
	const rejectBoard = (error: { code: string; message: string }) => {
		refuseChecks(demand?.keys ?? [], error);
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
		// The tiles it settles: its own stream's, or every tile asked for now.
		const entries = affected === "remaining" && demand !== undefined ? demand.keys : flight.entries;
		refuseChecks(entries, reason);
		rejectEntries(entries, reason);
	};

	/** A local answer held to check, against the server's line for its tile: what is not the same is told. */
	const check = (widgetId: string, key: string, line: Extract<TileLine, { i: number }>) => {
		const mine = checks.get(key);
		checks.delete(key);
		if (mine !== undefined) tell(widgetId, key, mine, line.ok ? line.result : line.error);
	};

	/** A local answer against the server's answer or refusal of its tile: told, once. */
	const tell = (widgetId: string, key: string, mine: TileAnswer, server: TileAnswer | ApiError) => {
		if (local === undefined || compared.has(key)) return;
		compared.add(key);
		if (!("widgetId" in server)) {
			local.mismatch({ widgetId, local: mine, error: server, kind: "refused" });
			return;
		}
		const kind = sameAs(mine, server);
		local.mismatch(kind === "same" ? { widgetId, kind } : { widgetId, local: mine, server, kind });
	};

	/**
	 * Slices that arrive while checking: each tile of the demand shown that the server has
	 * answered is compared with its local answer now, and each it has yet to answer (asked or
	 * queued) is held to compare with its line. A tile a local pass claims is
	 * that pass's; one compared, or held, is not again. A pick meanwhile keeps the tiles whose
	 * keys it kept: their local answers are the same.
	 */
	const checkArrived = async () => {
		const now = demand;
		if (now?.local === undefined || !checkingNow()) return;
		const open = [...now.keys].filter(
			([id, key]) => now.companions?.has(id) !== true && uncompared(key),
		);
		if (open.length === 0) return;
		const answers = await localAnswers(now.local, open);
		// The host stopped checking meanwhile: nothing is compared, or marked compared.
		if (checkingNow()) compareAll(open, answers);
	};

	const checkingNow = () => local?.checking() === true;

	/** Each tile's late local answer, while the shown demand still has its key: compared or held. */
	const compareAll = (
		open: readonly Entry[],
		answers: ReadonlyMap<string, TileAnswer> | undefined,
	) => {
		for (const [widgetId, key] of open) {
			const answer = answers?.get(widgetId);
			if (answer !== undefined && demand?.keys.get(widgetId) === key)
				compareArrived(widgetId, key, answer);
		}
	};

	/** Whether a tile is still to compare: not compared, not held, not a pass's under way. */
	const uncompared = (key: string) => !compared.has(key) && !checks.has(key) && !claimed.has(key);

	/** One tile's local answer from slices that arrived: compared with the server's, or held for its line. */
	const compareArrived = (widgetId: string, key: string, answer: TileAnswer) => {
		if (!uncompared(key)) return;
		const server = store.resultOf(key);
		if (server === undefined) checks.set(key, answer);
		else tell(widgetId, key, answer, "error" in server ? server.error : server);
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
		const { tiles } = flight;
		for await (const line of clientOf().tiles({ ...body, tiles }, flight.controller.signal)) {
			if (!flying(flight)) return;
			if ("done" in line) break;

			if (!line.ok && line.error.code === "VERSION_CONFLICT") {
				abort();
				rejectBoard(line.error);
				return;
			}
			store.admit();
			const complete = flight.accept(line);
			if (complete !== undefined) took(complete.entry, complete.line);
			answered(flight);
		}
		if (flying(flight) && !flight.complete())
			throw new Error("The tile stream ended before every tile answered.");
	};

	const read = async (flight: Flight, body: Demand["body"]) => {
		try {
			await consume(flight, body);
		} catch (error) {
			if (flying(flight)) fail(flight, error);
		} finally {
			// Asked once each: a tile the server did not answer keeps its answer from here. A stream
			// ended from outside (`abort`, `update`) told its askers then: a click since is another
			// stream's to tell.
			if (flying(flight)) {
				for (const [, key] of flight.entries) unanswered(key);
				flights = flights.filter((f) => f !== flight);
				pump();
			}
		}
	};

	/** The tiles still to ask for: not answered, on their way, or a local pass's. */
	const missingOf = (now: Demand) => {
		const asked = inFlight();
		return [...now.keys].filter(([, key]) => awaited(key) && !asked.has(key) && !claimed.has(key));
	};

	type Missing = ReturnType<typeof missingOf>;

	/** The next stream's tiles, where another may start beside those on their way. */
	const nextOf = (missing: Missing, priority: TilePriority) => {
		// A second stream only beside one that answers: the looked-at tiles go first of the missing
		// ones (`nextFlight`), so tiles that come on screen never wait for a stream off it.
		const [first] = flights;
		if (first !== undefined && (flights.length > 1 || !first.answered)) return;
		return nextFlight(missing, priority, MAX_TILES_PER_REQUEST);
	};

	/** The next stream's tiles of a board that defers those below the screen. */
	const nextDeferred = (now: Demand, missing: Missing, priority: TilePriority) => {
		if (flights.length >= LOOKED_STREAMS) return;
		const view = viewOf(now);
		const most = opened === view ? MAX_TILES_PER_REQUEST : FIRST_BATCH;
		const next = nextFlight(missing, priority, most);
		// Nothing is read ahead while a drill is open: its request needs the server's connections.
		// A stream already reading ahead finishes: stopping it would not stop its scans.
		if (!next.looked && (priority.linkedWidget !== undefined || flights.length > 0)) return;
		if (next.entries.length > 0 && next.looked) opened = view;
		return next.looked ? next : { ...next, entries: next.entries.slice(0, UNLOOKED_BATCH) };
	};

	function pump() {
		if (demand === undefined) return;
		// Asked on every scroll: with nothing to ask for, no tile is measured.
		const missing = missingOf(demand);
		if (missing.length === 0) return;
		const priority = demand.priority();
		const next =
			priority.defer === true ? nextDeferred(demand, missing, priority) : nextOf(missing, priority);
		if (next === undefined || next.entries.length === 0) return;
		const { entries } = next;
		const flight = {
			...tileBatch(entries, demand.companions),
			controller: new AbortController(),
			answered: false,
		};
		flights = [...flights, flight];
		// Its tiles are now asked for: they show they are at work, the queued ones do not.
		onAsk();
		void read(flight, demand.body);
		// The rest of what a person is looking at goes now, beside this one.
		if (priority.defer === true && next.looked) pump();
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
		// A tile a stream still asks for (its key kept from the last pick) is that stream's: a local
		// answer could land after the server's and replace it, or be held to check after its line.
		const asked = inFlight();
		const missing = [...next.keys].filter(
			([id, key]) => next.companions?.has(id) !== true && !store.has(key) && !asked.has(key),
		);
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
		// Checking when it started or now (the host's `local` changed meanwhile): only held.
		ended(missing, answers, checking || checkingNow());
		pump();
	};
	/** A pass's answers: drawn, or held to check; a tile the server answered meanwhile keeps what it said. */
	const ended = (
		missing: readonly Entry[],
		answers: ReadonlyMap<string, TileAnswer> | undefined,
		hold: boolean,
	) => {
		for (const [widgetId, key] of missing) {
			const answer = answers?.get(widgetId);
			if (answer === undefined || store.has(key)) continue;
			if (hold) checks.set(key, answer);
			else store.put(widgetId, key, answer);
		}
	};
	/** Drops what is kept for tiles no longer shown: their checks, comparisons and clicks (told). */
	const forget = (wanted: ReadonlySet<string>) => {
		for (const key of checks.keys()) if (!wanted.has(key)) checks.delete(key);
		for (const key of compared) if (!wanted.has(key)) compared.delete(key);
		for (const key of served.keys()) if (!wanted.has(key)) unanswered(key);
	};
	// Slices that arrive while checking compare what the server already drew.
	local?.arrived(() => void checkArrived());
	return {
		/**
		 * Whether a stream on its way asks for this tile now, not only queues it. Before the queue has
		 * a demand (the server's drawing, the first frame) every tile is on its way.
		 */
		asking: (key: string) => demand === undefined || inFlight().has(key),
		/** Reads the screen again: a tile a scroll brought into sight is asked for at once. */
		rank: () => {
			pump();
		},
		update: (next: Demand) => {
			demand = next;
			if (checkingNow() !== checkedLast) compared.clear();
			checkedLast = checkingNow();
			const wanted = new Set(next.keys.values());
			store.keepOnly(wanted, next.source);
			forget(wanted);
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
			compared.clear();
			local?.stop();
			demand = undefined;
			abort();
			store.stop();
		},
	};
}
