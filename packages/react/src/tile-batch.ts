import {
	MAX_TILES_PER_REQUEST,
	type TileAnswer,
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

/** One collector per widget per request. Publish one complete result, even out of order. */
function collector({ lead, others, optional }: Asked) {
	const answers = new Map<string, TileResult>();
	let own: TileAnswer | undefined;
	let settled = false;
	// A tile can be drawn without a query its kind does not need: its refusal is that one's alone.
	const needs = (name: string) => name === lead || optional?.has(name) !== true;
	return (slot: Slot, line: Line): Line | undefined => {
		if (settled) return;
		const name = slot.query ?? "main";
		if (isRefused(line) && needs(name)) {
			settled = true;
			return line;
		}
		if (!line.ok) answers.set(name, { widgetId: slot.widgetId, error: line.error });
		else if (name === lead) own = line.result;
		else answers.set(name, line.result);
		if (own === undefined || answers.size !== others.length) return;
		settled = true;
		const result = withAnswers(own, Object.fromEntries(answers), lead);
		return { i: line.i, ok: true, result };
	};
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
