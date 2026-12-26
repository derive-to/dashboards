import {
	AFTER_TOGETHER,
	MAX_TILES_PER_REQUEST,
	type TileLine,
	type TileResult,
	type TilesRequest,
} from "@derive-to/dashboards-core";
import { type Asked, type Companions, withAnswers } from "./tile-queries";

type Entry = readonly [string, string];
type Line = Extract<TileLine, { i: number }>;
type Slot = TilesRequest["tiles"][number];

const isRefused = (line: Line) => !line.ok || line.result.unreadable === true;

/** A tile of one query, which is its own. */
const ALONE: Asked = { lead: "main", others: [] };

/** One collector per widget per request. It gives the tile's result once every query it needs is
 * in, whatever their order, and again as each it can be drawn without comes. */
function collector({ lead, others, optional }: Asked) {
	const names = [lead, ...others];
	const needed = names.filter((name) => optional?.has(name) !== true);
	const came = new Map<string, TileResult>();
	let settled = false;
	return (slot: Slot, line: Line): Line | undefined => {
		if (settled) return;
		const name = slot.query ?? "main";
		if (isRefused(line) && needed.includes(name)) {
			settled = true;
			return line;
		}
		came.set(name, line.ok ? line.result : { widgetId: slot.widgetId, error: line.error });
		if (!needed.every((need) => came.has(need))) return;
		const waiting = came.size < names.length;
		const own = firstRead(names, came);
		// Not one of its queries could be read: the tile says so itself, and can be tried again.
		if (own === undefined) return waiting ? undefined : line;
		const rest = Object.fromEntries([...came].filter(([other]) => other !== own.name));
		const result = withAnswers(own.answer, rest, { lead: own.name, waiting });
		return { i: line.i, ok: true, result };
	};
}

/** The first of a tile's queries that was read: the one its drill, notes and file are of. */
function firstRead(names: readonly string[], came: ReadonlyMap<string, TileResult>) {
	const [first] = names.flatMap((name) => {
		const answer = came.get(name);
		const isRead = answer !== undefined && !("error" in answer) && answer.unreadable !== true;
		return isRead ? [{ name, answer }] : [];
	});
	return first;
}

/** Tiles to ask for: the ones to read `first`, and the `rest`. */
export type Wanted<T> = { first: readonly T[]; rest: readonly T[] };

type Asking = { tile: Slot; entry: Entry; take: ReturnType<typeof collector> | undefined };

/** The requests of one widget's tile: its lead query's, then its others'. */
function asking(entry: Entry, asked: Asked | undefined): Asking[] {
	const [widgetId] = entry;
	const { others, lead } = asked ?? ALONE;
	const take = asked === undefined ? undefined : collector(asked);
	return [lead, ...others].map((query) => ({
		tile: query === "main" ? { widgetId } : { widgetId, query },
		entry,
		take,
	}));
}

/** As many of `each` as `room` requests hold, every widget whole. */
function fitting(each: readonly Asking[][], room: number): Asking[] {
	const taken: Asking[] = [];
	for (const slots of each) {
		if (taken.length + slots.length > room) break;
		taken.push(...slots);
	}
	return taken;
}

/** Budget query references, keeping every widget in one stream. The protocol identifies
 * a named answer by request index only, so bind each index to its own slot before reading. */
export function tileBatch({ first, rest }: Wanted<Entry>, companions: Companions | undefined) {
	const slotsOf = (entries: readonly Entry[]) =>
		entries.map((entry) => asking(entry, companions?.get(entry[0])));
	const now = fitting(slotsOf(first), MAX_TILES_PER_REQUEST);
	// The rest follows the whole first part, or waits for a stream that can begin with it.
	const whole = new Set(now.map(({ entry }) => entry)).size === first.length;
	const after = whole ? fitting(slotsOf(rest), MAX_TILES_PER_REQUEST - now.length) : [];
	const slots = [...now, ...after];
	const seen = new Set<number>();
	const tilesOf = (part: readonly Asking[]) => part.map(({ tile }) => tile);
	return {
		entries: [...new Set(slots.map(({ entry }) => entry))],
		asks: { tiles: tilesOf(now), ...(after.length === 0 ? {} : { after: tilesOf(after) }) },
		complete: () => seen.size === slots.length,
		/** The keys of the tiles the server reads now or next: its first part, then a few at a time. */
		soon: () => {
			const queued = after.filter((_slot, i) => !seen.has(now.length + i));
			const next = [...now, ...queued.slice(0, AFTER_TOGETHER)];
			return new Set(next.map(({ entry: [, key] }) => key));
		},
		accept(line: Line) {
			const slot = slots[line.i];
			if (slot === undefined || seen.has(line.i)) return;
			seen.add(line.i);
			const result = slot.take === undefined ? line : slot.take(slot.tile, line);
			return result === undefined ? undefined : { entry: slot.entry, line: result };
		},
	};
}
