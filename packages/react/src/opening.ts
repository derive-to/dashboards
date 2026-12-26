import {
	canonical,
	contextKeyOf,
	type DashboardResponse,
	decodeContext,
	type MetaResponse,
	type Note,
	type Opened,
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

/** An opening whose parts are there to take, each once. */
function partsOf(opening: Opening, contextKey: string) {
	const taken = new Set<string>();
	let shown: Opened | undefined;
	/** What was opened, where it is this context's and has the part, and nobody took that yet. */
	const take = async (part: string, has: (opened: Opened) => boolean) => {
		for await (const line of opening.lines()) {
			if (!("opened" in line)) return;
			const { opened } = line;
			if (taken.has(part) || contextOf(opened) !== contextKey || !has(opened)) return;
			taken.add(part);
			shown = opened;
			return opened;
		}
	};
	return {
		opening,
		dashboard: async (id: string) =>
			(await take("dashboard", ({ dashboard }) => dashboard.id === id))?.dashboard,
		/** The answer of an endpoint read beside the dashboard; none where it was refused. */
		beside: async (path: string, id?: string) => {
			const has = ({ beside, dashboard }: Opened) =>
				beside.includes(path) && (id === undefined || dashboard.id === id);
			if ((await take(path, has)) === undefined) return;
			for await (const line of opening.lines())
				if ("beside" in line && line.beside === path) return line.ok ? line.result : undefined;
		},
		/** What was opened with its tiles, for a request of the same view: its version, its picks. */
		tiles: async (request: TilesRequest, signal: AbortSignal | undefined) => {
			const opened = await take(
				"tiles",
				({ dashboard, tiles }) =>
					signal?.aborted !== true && tiles.length > 0 && dashboard.id === request.dashboardId,
			);
			if (opened === undefined || viewOf(request) === openedView(opened)) return opened;
			// They are another view's: nobody will read them.
			opening.stop();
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
	signal?.addEventListener("abort", opening.stop, { once: true });
	const fromOpening = async function* (): AsyncGenerator<TileAnswered> {
		try {
			for await (const line of opening.lines()) {
				if (!("i" in line)) continue;
				const tile = opened.tiles[line.i];
				const i = tile === undefined ? -1 : asked.indexOf(slotOf(tile));
				if (i >= 0) yield { ...line, i };
			}
		} catch {
			// Cut off: what it did not answer is asked for below.
		}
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
	const openings: Parts[] = given === undefined ? [] : [partsOf(given, contextKey)];
	/** The dashboards read before: only the first read of one opens it. */
	const read = new Set<string>();
	/** What the first opening that has it answers. One that failed has nothing. */
	const held = async <T>(ask: (parts: Parts) => Promise<T | undefined>) => {
		for (const parts of openings) {
			// oxlint-disable-next-line no-await-in-loop -- the next is asked only where this one has none
			const answer = await ask(parts).catch(() => {});
			if (answer !== undefined) return { answer, opening: parts.opening };
		}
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
			openings.push(parts);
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
			openings.length === 0 ? client.tiles(request, signal) : tilesOf(request, signal),
		reading: (id) => openings.flatMap((parts) => parts.reading(id)),
	};
}
