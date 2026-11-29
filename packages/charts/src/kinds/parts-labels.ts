import { dodge } from "../layout/dodge";
import { SPACE } from "../theme";

// Where the labels beside a parts bar go, by rule: over the bar, or under it, where the same
// lines are set mirrored. A label wants to sit centred on its segment. On one line, labels keep
// the segments' order and slide apart along the line as little as it takes for none to overlap,
// all inside the bar's span (the least-squares answer of `dodge`, never a simulation). When
// they cannot all fit on one line, the labels that fit inside their own segment stay on the
// line next to the bar, and the others go out to a second line, past it, where they slide apart
// the same way. When even that does not fit, the smallest parts lose their label. How a label
// is tied to its segment is `parts-leaders.ts`.

/**
 * A label wanted beside a segment: the segment's two ends, the label's width and its foot's (its
 * line next to the bar, where a leader leaves it), and the part's size, which says who gives way.
 */
export type Want = { left: number; right: number; width: number; foot: number; size: number };

/** Where a label sits: its line (0 next to the bar, 1 the one past it) and the middle of its text. */
export type Spot = { line: 0 | 1; centre: number };

/** The span the labels stay inside. */
export type Span = { min: number; max: number };

/** Room between two labels on a line: the room kept between two labels along an axis. */
const APART = SPACE.ticks;
/** Room a label keeps from its segment's ends to count as sitting inside it, clear of the gap and the rounded end. */
export const INSET = 4;

const NONE: Want = { left: 0, right: 0, width: 0, foot: 0, size: 0 };
const wantAt = (wants: readonly Want[], i: number) => wants[i] ?? NONE;

/** The middle of a label's segment: where the label wants to be, and where its leader ends. */
export const middle = (want: Want) => (want.left + want.right) / 2;

/** Whether the labels in `ids` fit on one line across the span, the room between them kept. */
const fitsLine = (wants: readonly Want[], ids: readonly number[], span: Span) =>
	ids.reduce((sum, i) => sum + wantAt(wants, i).width, 0) + APART * Math.max(0, ids.length - 1) <=
	span.max - span.min;

/** The labels in `ids` on one line, each as near its segment's middle as the others leave room for. */
function onLine(wants: readonly Want[], ids: readonly number[], at: { span: Span; line: 0 | 1 }) {
	const centres = dodge(
		ids.map((i) => ({ at: middle(wantAt(wants, i)), size: wantAt(wants, i).width })),
		{ ...at.span, gap: APART },
	);
	return ids.map((i, k): [number, Spot] => [i, { line: at.line, centre: centres[k] ?? 0 }]);
}

/** Whether some labels may share a line: they fit, and on the line next to the bar each still stands over its own segment. */
type Fits = (ids: readonly number[]) => boolean;

/** The labels in `ids` less those of the smallest parts, until the rest fit; in order. */
function keptOf(wants: readonly Want[], ids: readonly number[], fits: Fits): number[] {
	const bySize = ids.toSorted((a, b) => wantAt(wants, a).size - wantAt(wants, b).size || b - a);
	const gone = new Set<number>();
	for (const id of bySize) {
		if (fits(ids.filter((i) => !gone.has(i)))) break;
		gone.add(id);
	}
	return ids.filter((i) => !gone.has(i));
}

/** Every label's spot by its index, none for a label left out. */
const spotted = (count: number, spots: readonly [number, Spot][]) => {
	const by = new Map(spots);
	return Array.from({ length: count }, (_v, i) => by.get(i));
};

/** The least a label on the line next to the bar must still stand over its segment to be tied to it by a straight tick. */
export const OVERLAP = 2 * INSET;

/** Whether a label set at `centre` stands over enough of its own segment for a straight tick, or over all of it. */
export const firmly = (want: Want, centre: number) =>
	shared(want, centre, want.foot) >= Math.min(OVERLAP, want.right - want.left);

/** How much of its own segment a label set at `centre` still stands over. */
const shared = (want: Want, centre: number, width = want.width) =>
	Math.min(want.right, centre + width / 2) - Math.max(want.left, centre - width / 2);

/** Whether a label set at `centre` still stands over some of its own segment. */
const touches = (want: Want, centre: number) => shared(want, centre) > 0;

/** Whether a label set at `centre` keeps clear of every other segment's middle, where a leader from the line past it runs to the bar. */
const clearOf = (wants: readonly Want[], i: number, centre: number) =>
	wants.every((other, j) => {
		const half = wantAt(wants, i).width / 2 + INSET;
		return j === i || Math.abs(middle(other) - centre) >= half;
	});

/**
 * The labels that stay on the line next to the bar when two lines are used: the largest parts'
 * first, each kept while the line still fits, every label on it stands over its own segment,
 * and none stands where a leader from the line past it runs to the bar.
 */
function nearOf(wants: readonly Want[], at: { low: Fits; span: Span }): number[] {
	const bySize = wants
		.map((_w, i) => i)
		.toSorted((a, b) => wantAt(wants, b).size - wantAt(wants, a).size || a - b);
	// With two lines, a label next to the bar is tied by a straight tick or not at all: a
	// leader turning across there would cross the leaders running through from the line past it.
	const holds = (ids: readonly number[]) =>
		at.low(ids) &&
		onLine(wants, ids, { span: at.span, line: 0 }).every(
			([i, spot]) => clearOf(wants, i, spot.centre) && firmly(wantAt(wants, i), spot.centre),
		);
	const near = new Set<number>();
	for (const id of bySize) {
		const tried = [...near, id].toSorted((a, b) => a - b);
		if (holds(tried)) near.add(id);
	}
	return [...near].toSorted((a, b) => a - b);
}

/**
 * A spot for each label, in the segments' order, on `lines` lines at most: every label when
 * they fit; else, with `drop`, the labels of the smallest parts left out (no spot). Nothing
 * when they do not all fit and none may be left out. On the line next to the bar a label may
 * slide only while it still stands over its segment: one that would slide off it entirely goes
 * out a line, where its leader has room to reach back.
 */
export function spotsOf(
	wants: readonly Want[],
	at: { span: Span; lines: 1 | 2; drop: boolean },
): (Spot | undefined)[] | undefined {
	const all = wants.map((_w, i) => i);
	const { span } = at;
	const low: Fits = (ids) =>
		fitsLine(wants, ids, span) &&
		onLine(wants, ids, { span, line: 0 }).every(([i, spot]) =>
			touches(wantAt(wants, i), spot.centre),
		);
	if (low(all)) return spotted(all.length, onLine(wants, all, { span, line: 0 }));
	if (at.lines === 2) {
		const stay = nearOf(wants, { low, span });
		const rest = all.filter((i) => !stay.includes(i));
		const high: Fits = (ids) => fitsLine(wants, ids, span);
		const up = at.drop ? keptOf(wants, rest, high) : rest;
		if (!high(up)) return undefined;
		return spotted(all.length, [
			...onLine(wants, stay, { span, line: 0 }),
			...onLine(wants, up, { span, line: 1 }),
		]);
	}
	if (!at.drop) return undefined;
	return spotted(all.length, onLine(wants, keptOf(wants, all, low), { span, line: 0 }));
}
