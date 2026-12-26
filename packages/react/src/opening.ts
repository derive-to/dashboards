import {
	canonical,
	contextKeyOf,
	type DashboardResponse,
	decodeContext,
	type MetaResponse,
	type Note,
	type Opened,
	type OpenLine,
	type OpenRequest,
	type TileLine,
	type TileRequest,
	type TilesRequest,
	together,
} from "@derive-to/dashboards-core";
import { contextKeyFor, type DashboardsClient, type Opening } from "./client";
import { DashboardsError } from "./errors";

// What a board reads first, asked for in one request. An opening (`/dashboards/open`) carries the
// answers of several reads: the dashboard, its tiles, the model, its notes. Each read here takes
// its own part of the opening, once, and is asked for by itself where the opening has none for
// it: another context, dashboard, version or picks, a part refused, a stream cut off. So nothing
// that reads has to know of an opening, and one that does not fit costs a request, never an answer.

type NoteList = { notes: readonly Note[] };
type TileAnswered = Extract<TileLine, { i: number }>;

/** What a board opens a dashboard with, known before its document is. */
export type OpenWith = Omit<OpenRequest, "dashboardId">;

/** The reads a board starts with. */
export type BoardReads = {
	/** The dashboard; the first time, all that `opensWith` names is asked for in the same request. */
	dashboard: (id: string, opensWith?: OpenWith) => Promise<DashboardResponse>;
	meta: () => Promise<MetaResponse>;
	notes: (dashboardId: string) => Promise<NoteList | undefined>;
	tiles: (request: TilesRequest, signal?: AbortSignal) => AsyncIterable<TileLine>;
	/** The widgets whose tiles an opening of this dashboard is reading, until they are taken. */
	reading: (dashboardId: string) => readonly string[];
};

/** What was opened under: the key of the context the request carried. */
const contextOf = ({ context }: Opened) =>
	context === null ? contextKeyOf() : contextKeyFor(decodeContext(context));

/** Ends an opening whose tiles nobody reads any more, once what it answers beside them is in. */
async function endAfterBeside(opening: Opening, { beside }: Opened) {
	const due = new Set(beside);
	const lines = due.size === 0 ? [] : opening.lines();
	try {
		for await (const line of lines)
			if ("beside" in line && due.delete(line.beside) && due.size === 0) break;
	} catch {
		// It ended by itself.
	}
	opening.stop();
}

/** Reads an opening to its end, which a stream nobody reads never comes to. */
async function readOut(opening: Opening) {
	try {
		for await (const line of opening.lines()) if ("done" in line) return;
	} catch {
		// It ended by itself.
	}
}

/** The first thing `says` finds in an opening's lines; nothing where it ended without it. */
async function saidIn<T>(opening: Opening, says: (line: OpenLine) => T | undefined) {
	let said: T | undefined;
	for await (const line of opening.lines()) {
		said = says(line);
		if (said !== undefined) break;
	}
	return said;
}

/** An opening whose parts are there to take, each once. */
function partsOf(opening: Opening, contextKey: string) {
	const taken = new Set<string>();
	let shown: Opened | undefined;
	let isAnothers = false;
	/** What was opened, where it is this context's and has the part, and nobody took that yet. */
	const take = async (part: string, has: (opened: Opened) => boolean) => {
		const opened = await saidIn(opening, (line) => ("opened" in line ? line.opened : undefined));
		if (opened === undefined) return;
		if (contextOf(opened) !== contextKey) {
			// Another context's: nobody will read any of it.
			opening.stop();
			isAnothers = true;
			return;
		}
		if (taken.has(part) || !has(opened)) return;
		taken.add(part);
		shown = opened;
		return opened;
	};
	return {
		opening,
		/** Whether its dashboard and its tiles were taken: all that is large in it. */
		isDrawn: () =>
			shown !== undefined &&
			taken.has("dashboard") &&
			(shown.tiles.length === 0 || taken.has("tiles")),
		/** Whether nothing more is read from it: every part was taken, or it is another context's. */
		isSpent: () =>
			isAnothers ||
			(shown !== undefined &&
				["dashboard", ...(shown.tiles.length > 0 ? ["tiles"] : []), ...shown.beside].every((part) =>
					taken.has(part),
				)),
		dashboard: async (id: string) =>
			(await take("dashboard", ({ dashboard }) => dashboard.id === id))?.dashboard,
		/** The answer of an endpoint read beside the dashboard; none where it was refused. */
		beside: async (path: string, id?: string) => {
			const has = ({ beside, dashboard }: Opened) =>
				beside.includes(path) && (id === undefined || dashboard.id === id);
			if ((await take(path, has)) === undefined) return;
			const said = await saidIn(opening, (line) =>
				"beside" in line && line.beside === path ? line : undefined,
			);
			return said?.ok === true ? said.result : undefined;
		},
		/** What was opened with its tiles, for a request of the same view: its version, its picks. */
		tiles: async (request: TilesRequest, signal: AbortSignal | undefined) => {
			const opened = await take(
				"tiles",
				({ dashboard, tiles }) =>
					signal?.aborted !== true && tiles.length > 0 && dashboard.id === request.dashboardId,
			);
			if (opened !== undefined && viewOf(request) !== openedView(opened)) {
				// They are another view's: nobody will read them.
				void endAfterBeside(opening, opened);
				return;
			}
			return opened;
		},
		reading: (id: string) =>
			shown?.dashboard.id === id && !taken.has("tiles")
				? shown.tiles.map((tile) => tile.widgetId)
				: [],
	};
}

type Parts = ReturnType<typeof partsOf>;

/** What a tiles request reads its tiles under: everything but which tiles. */
const viewOf = ({ tiles: _tiles, after: _after, ...view }: TilesRequest) => canonical(view);
const openedView = ({ dashboard, picks }: Opened) =>
	canonical({ dashboardId: dashboard.id, version: dashboard.version, picks });

const slotOf = ({ widgetId, query = "main" }: TileRequest) => canonical([widgetId, query]);

/**
 * A tiles request answered from an opening's tiles: those it does not have are asked for beside
 * it at once, and those it breaks off before are asked for then. A reader that stops ends it.
 */
async function* answeredFrom(
	{ opening, opened, client }: { opening: Opening; opened: Opened; client: DashboardsClient },
	request: TilesRequest,
	signal: AbortSignal | undefined,
): AsyncGenerator<TileLine> {
	const asked = [...request.tiles, ...(request.after ?? [])].map((tile) => slotOf(tile));
	const left = new Set(asked);
	const has = new Set(opened.tiles.map((tile) => slotOf(tile)));
	const release = () => void endAfterBeside(opening, opened);
	signal?.addEventListener("abort", release, { once: true });
	const fromOpening = async function* (): AsyncGenerator<TileAnswered> {
		const due = new Set(asked.filter((slot) => has.has(slot)));
		const lines = due.size === 0 ? [] : opening.lines();
		// The tiles it has that this does not ask for are nobody's: it ends without them.
		const unwanted = due.size < has.size;
		try {
			for await (const line of lines) {
				const tile = "i" in line ? opened.tiles[line.i] : undefined;
				if (!("i" in line) || tile === undefined || !due.delete(slotOf(tile))) continue;
				yield { ...line, i: asked.indexOf(slotOf(tile)) };
				if (due.size === 0) break;
			}
		} catch {
			// Cut off: what it did not answer is asked for below.
		}
		if (unwanted) release();
		else void readOut(opening);
	};
	const askFor = async function* (wanted: ReadonlySet<string>): AsyncGenerator<TileAnswered> {
		const isWanted = (tile: TileRequest) => wanted.has(slotOf(tile));
		const after = request.after?.filter(isWanted) ?? [];
		const tiles = request.tiles.filter(isWanted);
		const part = after.length > 0 ? { tiles, after } : { tiles };
		const places = [...tiles, ...after].map((tile) => asked.indexOf(slotOf(tile)));
		const { after: _after, ...view } = request;
		if (places.length === 0) return;
		for await (const line of client.tiles({ ...view, ...part }, signal)) {
			const i = "i" in line ? places[line.i] : undefined;
			if ("i" in line && i !== undefined) yield { ...line, i };
		}
	};
	const others = new Set(asked.filter((slot) => !has.has(slot)));
	for await (const line of together([fromOpening(), askFor(others)])) {
		left.delete(asked[line.i] ?? "");
		yield line;
	}
	signal?.throwIfAborted();
	yield* askFor(left);
	yield { done: true };
}

/** An opening refused because this server opens none (an older one), or none with these picks. */
const notOpened = (error: unknown) =>
	error instanceof DashboardsError && (error.status === 400 || error.status === 404);

/** A board's reads through a client, some answered by an opening: the host's (`given`), or its own. */
export function boardReads(client: DashboardsClient, given?: Opening): BoardReads {
	const contextKey = client.contextKey ?? contextKeyOf();
	const openings = new Set<Parts>(given === undefined ? [] : [partsOf(given, contextKey)]);
	/** The dashboards read before: only the first read of one opens it. */
	const read = new Set<string>();
	/** What the first opening that has it answers. One that failed has nothing. */
	const held = async <T>(ask: (parts: Parts) => Promise<T | undefined>) => {
		let found: { answer: T; opening: Opening } | undefined;
		for (const parts of openings) {
			// oxlint-disable-next-line no-await-in-loop -- the next is asked only where this one has none
			const answer = await ask(parts).catch(() => {});
			// One that is read whole is let go of, and its answers with it.
			if (parts.isSpent()) openings.delete(parts);
			if (answer !== undefined) {
				found = { answer, opening: parts.opening };
				break;
			}
		}
		return found;
	};
	/** An answer held by path: `T` is what that endpoint answers. */
	const beside = async <T>(path: string, id?: string) =>
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the endpoint's own answer, read as the client reads it
		(await held((parts) => parts.beside(path, id)))?.answer as T | undefined;
	const open = async (dashboardId: string, opensWith: OpenWith) => {
		const opening = client.open?.({ dashboardId, ...opensWith });
		if (opening === undefined) return;
		const parts = partsOf(opening, contextKey);
		try {
			const dashboard = await parts.dashboard(dashboardId);
			// One a person has moved on from keeps its tiles no longer.
			for (const earlier of openings) if (earlier.isDrawn()) openings.delete(earlier);
			openings.add(parts);
			return dashboard;
		} catch (error) {
			if (notOpened(error)) return;
			throw error;
		}
	};
	const tilesOf = async function* (request: TilesRequest, signal: AbortSignal | undefined) {
		const of = await held((parts) => parts.tiles(request, signal));
		if (of === undefined) yield* client.tiles(request, signal);
		else yield* answeredFrom({ opening: of.opening, opened: of.answer, client }, request, signal);
	};
	return {
		dashboard: async (id, opensWith) => {
			const isFirst = !read.has(id);
			read.add(id);
			const known = await held((parts) => parts.dashboard(id));
			if (known !== undefined) return known.answer;
			const opened = isFirst && opensWith !== undefined ? await open(id, opensWith) : undefined;
			return opened ?? client.getDashboard(id);
		},
		meta: async () => (await beside<MetaResponse>("/meta")) ?? client.meta(),
		notes: async (id) => (await beside<NoteList>("/notes/list", id)) ?? client.listNotes?.(id),
		tiles: (request, signal) =>
			openings.size === 0 ? client.tiles(request, signal) : tilesOf(request, signal),
		reading: (id) => [...openings].flatMap((parts) => parts.reading(id)),
	};
}
