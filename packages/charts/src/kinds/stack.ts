import { type Checked, checkInput, HEADER, keysOf } from "../data/clean";
import { percentText } from "../data/format";
import { type Kept, once } from "../data/remember";
import { keyOf } from "../data/rows";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { type AllWords, wordsOf } from "../data/words";
import { bare, headerNodes } from "../layout/frame";
import type { Scene } from "../scene/types";
import { hasRoom, leftOf, leftOut, rowsMore, wantsOf } from "./row-chart";
import { noteNodes, scaleNodes } from "./stack-chrome";
import { cleaned, type StackData as Given, type StackArrange, type StackSort } from "./stack-data";
import { layoutOf, type StackLayout, sharesOf } from "./stack-layout";
import { paintedOf, rowNodes, type StackAt } from "./stack-marks";
import { splitOf } from "./stack-split";
import { describeStack, stackSaid, stopOf } from "./stack-words";

// Bars by category, each split into the same parts: sessions by plan split by outcome, revenue
// by region split by product. It answers how the split differs from one row to the next, and,
// when the bars keep their lengths, which rows are largest. The rows lie down on the frame the
// ranked bars use, each with its name at the left; a legend over them names the parts, each in
// its palette colour in the order given, the same in every row. Stacked (the default for a
// measure that adds up), a bar is as long as its row's total, written past its end; as shares,
// every bar is the whole width, cut by each part's share of its row; side by side (the default,
// and the only way, for a measure that does not add up), each part is a thin bar of its own,
// read on an axis along the foot. Past the palette's six colours the smallest parts fold into a
// grey Other; a measure that does not add up has no sum to fold, so those parts are left out and
// named under the rows ("Not shown"), their values in the tooltip and the table. A missing value
// has no segment and is not zero; in a stack a value below zero has no length and no segment
// either; both are named under the rows, and a row's total is written
// only when it has every value. A row's shares are of its values above zero: in a row with one
// missing or below zero, a pointer is told so, and as shares the line under the rows says the
// missing value is not in them; that line names each value with no mark by why. Two rows of one
// key are refused. Too many rows for the height: the first that fit, then a line that counts
// the rest. The legend takes the lines it needs to name every colour the rows drawn wear: with
// no room for that and a row, nothing is drawn in colours it cannot name, and the chart says it
// is too small to draw. Given no rows, no value, or no value above zero to stack, it draws
// nothing and says why where the rows would be.

/** A stack as a host gives it: each value a number, decimal text, or null. */
export type StackData<V extends ValueIn = ValueIn> = Given<V>;
export type { StackArrange, StackPart, StackRow, StackSort } from "./stack-data";

export type StackOptions = Header & {
	measure: Measure;
	/**
	 * Stacked (the default for values that add up), as shares of each row's total, or the parts
	 * side by side (the default for a rate or an average, which is never stacked).
	 */
	arrange?: StackArrange;
	/** In the order given (the default), or by total, largest first. Other is last either way. */
	sort?: StackSort;
};

/** The keys stackChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<StackOptions>({ ...HEADER, measure: true, arrange: true, sort: true });

/** The orders the chart takes. */
const SORTS: readonly StackSort[] = ["given", "value"];

/** Each stack as read, by its measure, while it holds what it held (`once`, by the stack as checked): a resize reads it no more. */
const READ: Kept<Checked<StackData>, ReturnType<typeof cleaned>> = new WeakMap();
/**
 * Each stack as read, split into the parts drawn and Other, by its measure, the host's words,
 * its order and whether its bars stack (`once`): none of it hangs on the size.
 */
const SPLIT: Kept<ReturnType<typeof cleaned>, ReturnType<typeof splitOf>> = new WeakMap();
/**
 * What each stack says that hangs on no size (`stackSaid`), by its measure, its percent writer
 * and the way it was asked to stand: each part's sums over every row are not added again at a
 * new size.
 */
const SAID: Kept<ReturnType<typeof splitOf>, (string | undefined)[]> = new WeakMap();

/**
 * Why a stack draws nothing, said where its rows would be: it was given no rows, no value, or
 * nothing to stack (no value above zero); or it has something and no room for a row and a
 * legend that names every colour its rows would wear.
 */
function whyBare(data: Given, layout: StackLayout, words: AllWords): string {
	if (data.rows.length === 0) return words.noRows;
	if (data.values.every((row) => row.every((value) => value === null))) return words.everyMissing;
	return layout.drawn ? words.noRoom : words.noneAbove;
}

/** Bars by category, each split into the same parts. */
export function stackChart(data: StackData, options: StackOptions, env: Env): Scene {
	const checked = checkInput({ what: "stack", data }, options, env, {
		known: KEYS,
		needs: ["measure"],
		choices: { sort: SORTS },
	});
	const { measure } = options;
	const clean = once(READ, checked, [measure], () => cleaned(data, measure));
	const words = wordsOf(env);
	// A measure that does not add up is never stacked, whatever is asked.
	const arrange = measure.additive === false ? "grouped" : (options.arrange ?? "stacked");
	const split = once(SPLIT, clean, [measure, env.words, options.sort, arrange], () =>
		splitOf(clean, { measure, words, sort: options.sort, stacks: arrange !== "grouped" }),
	);
	const { paints, items } = paintedOf(split);
	const shares = sharesOf(measure, env);
	const layout = layoutOf(split, { header: options, arrange, measure, shares, env }, items);
	if (env.sizing === true)
		return {
			...bare(env, options, ""),
			...(layout.drawn ? { natural: layout.frame.natural } : {}),
		};
	const { frame, kept } = layout;
	// With nothing to draw, no room for a row, or no room to name the parts' colours, the chart is
	// its header and its words.
	const roomy = layout.legend !== undefined && hasRoom(frame, layout.reach, layout.drawn);
	const percent = percentText(env.locale);
	const wording = { measure, percent, words, arrange, asked: options.arrange };
	const said = once(SAID, split, [measure, percent, options.arrange], () =>
		stackSaid(split, wording),
	);
	const summary = describeStack(split, {
		...wording,
		parts: clean.parts.length,
		shown: roomy ? kept.length : 0,
		said,
	});
	if (!roomy) return bare(env, options, summary, whyBare(clean, layout, words));
	const at: StackAt = { layout, arrange, paints, measure, shares, words, env };
	const placed = kept.map(({ row, slot }) => ({ row, slot, nodes: rowNodes(row, slot, at) }));
	const rows = leftOut(
		split.bars,
		placed.map(({ row }) => row),
	);
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		natural: frame.natural,
		summary,
		...leftOf([...rows, ...leftOut([...split.folded, ...split.dropped], [])]),
		...wantsOf(frame),
		nodes: [
			...headerNodes(env, options),
			...(layout.legend?.nodes ?? []),
			...scaleNodes(at),
			...placed.flatMap(({ nodes }) => nodes),
			...rowsMore(rows, { frame, env, y: layout.moreY }),
			...noteNodes(at, split.dropped),
		],
		hover: {
			snap: "y",
			// The table's columns are the parts in the legend's order, a part no row drawn has a
			// value for too: a value missing is said as missing, in its part's place. After them,
			// the parts left out past the palette, each value said to be not shown.
			columns: [
				...split.columns.map(({ key, label }) => ({ key, label })),
				...split.dropped.map((part) => ({ key: keyOf(part), label: part.label })),
			],
			stops: placed.map(({ row, slot, nodes }) => stopOf(row, slot, { ...at, percent, nodes })),
		},
	};
}
