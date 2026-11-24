import { isOther, keyOf, otherLast, pairKey } from "../data/rows";
import type { Toned } from "../data/types";
import type { AllWords } from "../data/words";
import { PALETTE } from "../theme";
import type { StackData, StackPart } from "./stack-data";

// Which parts a stack draws apart and which it folds. Each part takes a palette place, the same
// in every row. Past the palette's six, the parts smallest over all rows fold into one Other,
// last in every bar, as a parts chart folds its smallest; a host's Others fold into it too. A
// measure that does not add up cannot be folded (a sum of rates means nothing): its parts past
// six are left out, and its Others are parts like any other, drawn last.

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

/** The sum of some values. */
export const sumOf = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0);

/** How large a part is over all rows: its values above zero added up, or the size of each for a measure that does not add up. */
function sizeOf(data: StackData, part: number, adds: boolean): number {
	const each = data.values.map((row) => row[part] ?? null).filter((v) => v !== null);
	return sumOf(each.map((v) => (adds ? Math.max(0, v) : Math.abs(v))));
}

/**
 * The parts past the palette's colours, the smallest over all rows. A fold of one part alone
 * into an Other of its own would only rename it, so the next smallest goes with it.
 */
function pastOf(data: StackData, own: readonly number[], at: { adds: boolean; others: number }) {
	const bySize = own.toSorted((a, b) => sizeOf(data, b, at.adds) - sizeOf(data, a, at.adds));
	const past = new Set(bySize.slice(PALETTE));
	if (at.adds && past.size === 1 && at.others === 0) {
		const next = bySize.findLast((p) => !past.has(p));
		if (next !== undefined && bySize.length > 2) past.add(next);
		else past.clear();
	}
	return past;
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

/** Other's column: the host's first Other with the parts folded into it, named for how many it holds. */
function otherOf(
	parts: readonly StackPart[],
	from: readonly number[],
	folded: readonly number[],
	words: AllWords,
): Column {
	const host = from.find((p) => !folded.includes(p));
	// The host's first Other names it; with none, it is named for how many it holds.
	const first = host === undefined ? undefined : parts[host];
	const holds = folded.flatMap((p) => parts[p] ?? []);
	const label =
		first === undefined
			? words.holds(holds.length)
			: holds.length === 0
				? first.label
				: words.otherPlus(first.label, holds.length);
	return {
		key:
			first === undefined
				? pairKey(words.other, holds.map((p) => keyOf(p)).join(","))
				: keyOf(first),
		label,
		tint: { other: true, ...(first?.color === undefined ? {} : { color: first.color }) },
		other: true,
		from,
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
	const others = all.filter((p) => isOther(parts[p] ?? { label: "" }, rule.words.other));
	const own = all.filter((p) => !others.includes(p));
	const past = pastOf(data, own, { adds: rule.adds, others: others.length });
	if (!rule.adds) {
		const kept = all.filter((p) => !past.has(p));
		const columns = otherLast(
			kept.flatMap((p) => {
				const part = parts[p];
				if (part === undefined) return [];
				const column = columnOf(part, p);
				return others.includes(p)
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
	const held = into.filter((p) => p !== others[0]);
	const other = into.length === 0 ? [] : [otherOf(parts, into, held, rule.words)];
	return { columns: [...plain, ...other], folded: held, dropped: [] };
}
