import {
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

/** Budget query references, keeping every widget in one stream. The protocol identifies
 * a named answer by request index only, so bind each index to its own slot before reading. */
export function tileBatch(ordered: readonly Entry[], companions: Companions | undefined) {
	const entries: Entry[] = [];
	const slots: { tile: Slot; entry: Entry; take: ReturnType<typeof collector> | undefined }[] = [];
	for (const entry of ordered) {
		const [widgetId] = entry;
		const asked = companions?.get(widgetId);
		const { others: names, lead } = asked ?? ALONE;
		if (slots.length + names.length + 1 > MAX_TILES_PER_REQUEST) break;
		entries.push(entry);
		const take = asked === undefined ? undefined : collector(asked);
		slots.push({
			tile: { widgetId, ...(lead === "main" ? {} : { query: lead }) },
			entry,
			take,
		});
		for (const query of names) slots.push({ tile: { widgetId, query }, entry, take });
	}
	const seen = new Set<number>();
	return {
		entries,
		tiles: slots.map(({ tile }) => tile),
		complete: () => seen.size === slots.length,
		accept(line: Line) {
			const slot = slots[line.i];
			if (slot === undefined || seen.has(line.i)) return;
			seen.add(line.i);
			const result = slot.take === undefined ? line : slot.take(slot.tile, line);
			return result === undefined ? undefined : { entry: slot.entry, line: result };
		},
	};
}
