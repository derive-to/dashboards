import { foldedOf, pastPalette } from "../data/fold";
import { isOther, keyOf, keyOrder, OTHER_KEY, otherLast } from "../data/rows";
import { addUp } from "../data/sum";
import type { Toned } from "../data/types";
import type { AllWords } from "../data/words";
import { isolated } from "../text/bidi";
import type { StackData, StackPart } from "./stack-data";

// Which parts a stack draws apart and which it folds. Each part takes a palette place, the same
// in every row. Past the palette's six, the parts smallest over all rows fold into one Other,
// last in every bar, by the rule a parts chart folds its smallest by (`data/fold.ts`); a host's
// Others fold into it too. A measure that does not add up cannot be folded (a sum of rates
// means nothing): its parts past six are left out (named under the rows, "Not shown"), and its
// Others are parts like any other, drawn last.

/** A part as drawn: one given, or Other, holding the parts folded into it. */
export type Column = {
	key: string;
	label: string;
	tint: Toned;
	other: boolean;
	/** The places among the parts given of the parts it stands for. */
	from: readonly number[];
	/** The parts folded into it: none for a plain part, or a host's own Other alone. */
	holds: readonly StackPart[];
};

/** How large a part is over all rows: its values above zero added up, or the size of each for a measure that does not add up. */
function sizeOf(data: StackData, part: number, adds: boolean): number {
	const each = data.values.map((row) => row[part] ?? null).filter((v) => v !== null);
	return addUp(each, (v) => (adds ? Math.max(0, v) : Math.abs(v)));
}

/**
 * The parts past the palette's colours, the smallest over all rows: folded into Other as a parts
 * chart folds its own (`foldedOf`), or, of a measure that does not add up, only left out.
 */
function pastOf(data: StackData, own: readonly number[], at: { adds: boolean; others: number }) {
	// Each part's size is worked out once, not once a comparison.
	const bySize = own
		.flatMap((p) => {
			const part = data.parts[p];
			return part === undefined ? [] : [{ p, part, size: sizeOf(data, p, at.adds) }];
		})
		.toSorted((a, b) => b.size - a.size || keyOrder(a.part, b.part))
		.map((one) => one.p);
	return at.adds ? foldedOf(bySize, { others: at.others }) : pastPalette(bySize);
}

/** A plain part's column. */
const columnOf = (part: StackPart, i: number): Column => ({
	key: keyOf(part),
	label: part.label,
	tint: {
		...(part.slot === undefined ? {} : { slot: part.slot }),
		...(part.color === undefined ? {} : { color: part.color }),
		...(part.other === true ? { other: true } : {}),
	},
	other: part.other === true,
	from: [i],
	holds: [],
});

/**
 * Other's column: the host's first Other with the parts folded into it, named for how many it
 * holds. Its key is the host's Other's, else the one key of an Other the chart makes, so it does
 * not grow with what it holds: `scene.left` lists every part it holds.
 */
function otherOf(
	parts: readonly StackPart[],
	at: { from: readonly number[]; host: number | undefined; folded: readonly number[] },
	words: AllWords,
): Column {
	// The host's first Other names it; with none, it is named for how many it holds.
	const first = at.host === undefined ? undefined : parts[at.host];
	const holds = at.folded.flatMap((p) => parts[p] ?? []);
	const label =
		first === undefined
			? words.holds(holds.length)
			: holds.length === 0
				? first.label
				: words.otherPlus(isolated(first.label), holds.length);
	return {
		key: first === undefined ? OTHER_KEY : keyOf(first),
		label,
		tint: { other: true, ...(first?.color === undefined ? {} : { color: first.color }) },
		other: true,
		from: at.from,
		holds,
	};
}

/** The parts as drawn, the parts folded into Other, and the parts left out. */
export function columnsOf(
	data: StackData,
	rule: { words: AllWords; adds: boolean },
): { columns: Column[]; folded: number[]; dropped: number[] } {
	const { parts } = data;
	const all = parts.map((_p, i) => i);
	const others = parts.flatMap((part, p) => (isOther(part, rule.words.other) ? [p] : []));
	const hosted = new Set(others);
	const own = all.filter((p) => !hosted.has(p));
	const past = pastOf(data, own, { adds: rule.adds, others: others.length });
	if (!rule.adds) {
		const columns = otherLast(
			parts.flatMap((part, p) => {
				if (past.has(p)) return [];
				const column = columnOf(part, p);
				return hosted.has(p)
					? [{ ...column, other: true, tint: { ...column.tint, other: true } }]
					: [column];
			}),
		);
		return { columns, folded: [], dropped: [...past].toSorted((a, b) => a - b) };
	}
	const folded = own.filter((p) => past.has(p));
	const plain = own
		.filter((p) => !past.has(p))
		.flatMap((p) => {
			const part = parts[p];
			return part === undefined ? [] : [columnOf(part, p)];
		});
	// A host's Others past the first fold into it, as the smallest parts do.
	const into = [...others, ...folded].toSorted((a, b) => a - b);
	const [host] = others;
	const held = into.filter((p) => p !== host);
	const other =
		into.length === 0 ? [] : [otherOf(parts, { from: into, host, folded: held }, rule.words)];
	return { columns: [...plain, ...other], folded: held, dropped: [] };
}
