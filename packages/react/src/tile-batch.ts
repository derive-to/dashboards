import {
	MAX_TILES_PER_REQUEST,
	type TileAnswer,
	type TileLine,
	type TilesRequest,
} from "@derive-to/dashboards-core";
import { type Companions, withAnswers } from "./tile-queries";

type Entry = readonly [string, string];
type Line = Extract<TileLine, { i: number }>;
type Slot = TilesRequest["tiles"][number];

/** One collector per widget per request. Publish one complete result, even out of order. */
function collector(count: number) {
	const answers = new Map<string, TileAnswer>();
	let settled = false;
	return (slot: Slot, line: Line): Line | undefined => {
		if (settled) return;
		if (!line.ok || line.result.unreadable === true) {
			settled = true;
			// A missing saved name is a permanent configuration error, not a disappearing tile.
			if (!line.ok && line.error.code === "TILE_UNKNOWN")
				return { ...line, error: { ...line.error, code: "MISSING_QUERY" } };
			return line;
		}
		answers.set(slot.query ?? "main", line.result);
		const main = answers.get("main");
		if (answers.size !== count || main === undefined) return;
		answers.delete("main");
		settled = true;
		return { ...line, result: withAnswers(main, Object.fromEntries(answers)) };
	};
}

/** Budget query references, keeping every widget in one stream. The protocol identifies
 * a named answer by request index only, so bind each index to its own slot before reading. */
export function tileBatch(ordered: readonly Entry[], companions: Companions | undefined) {
	const entries: Entry[] = [];
	const slots: { tile: Slot; entry: Entry; take: ReturnType<typeof collector> | undefined }[] = [];
	for (const entry of ordered) {
		const [widgetId] = entry;
		const names = companions?.get(widgetId) ?? [];
		const size = names.length + 1;
		if (slots.length + size > MAX_TILES_PER_REQUEST) break;
		entries.push(entry);
		const take = size === 1 ? undefined : collector(size);
		slots.push({ tile: { widgetId }, entry, take });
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
