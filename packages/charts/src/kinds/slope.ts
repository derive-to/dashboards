import { checkInput, HEADER, keysOf, refuseUnknownKeys } from "../data/clean";
import { byKey, keyOf, refuseTwins } from "../data/rows";
import type { Env, Header, ValueIn } from "../data/types";
import { type AllWords, wordsOf } from "../data/words";
import { bare, headerNodes, whyBare } from "../layout/frame";
import { unseenOf } from "../marks/more";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { anyValue, cleaned, type DumbbellRow } from "./dumbbell-data";
import { leftOf, leftOut, sizingOf, wantsOf } from "./row-chart";
import { LEAST_ROWS, ordersOf, wholeRows } from "./slope-data";
import { layoutOf, rowRule } from "./slope-layout";
import { headNodes, linkNodes, lostNodes, moreNodes, rowNodes } from "./slope-marks";
import { describeSlope, stopsOf, unvaluedRows, type Wording } from "./slope-words";

// A slope chart: who moved up the order between two moments, and who moved down. It takes a
// dumbbell's rows (a name, a value then, a value now) and draws two lists, the order then on
// the left and the order now on the right, with one straight line a row between its two places.
// The dumbbell says how much each value changed; this says how the order changed, which is not
// the same thing: a row can gain value and still lose a place. So nothing here is coloured good
// or bad. A stop is read alone (`Hover.isolate`): the lines cross, so lighting one among the
// rest would not pick it out.

/** A slope chart's words (its measure, the names of its two columns, its points), and how it is drawn. */
export type SlopeOptions = Header &
	Wording & {
		/** The palette place of the chart's own colour: every line's that changed place. */
		slot?: number;
	};

/** The keys slopeChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<SlopeOptions>({
	...HEADER,
	measure: true,
	points: true,
	fromLabel: true,
	toLabel: true,
	focus: true,
	slot: true,
});

/**
 * Why a slope chart draws nothing: it has no rows, or no value, or fewer than two rows with a
 * value in both columns, so no order to compare; else it has no room.
 */
function reasonOf(rows: readonly DumbbellRow[], words: AllWords): string {
	if (wholeRows(rows).length >= LEAST_ROWS) return words.noRoom;
	const valued = anyValue(rows);
	return valued ? words.slope.tooFew : whyBare({ rows: rows.length > 0, values: valued }, words);
}

/** The order then and the order now, with one line a row between its two places. */
export function slopeChart(
	rows: readonly DumbbellRow<ValueIn>[],
	options: SlopeOptions,
	env: Env,
): Scene {
	checkInput({ what: "rows", data: rows }, options, env, {
		known: KEYS,
		needs: ["measure", "fromLabel", "toLabel"],
		slot: true,
	});
	const all = cleaned(rows);
	refuseTwins(all, byKey("rows", "row"));
	const keys = new Set(all.map((row) => keyOf(row)));
	refuseUnknownKeys(options.focus, { keys, what: "a row's key", most: 10 });
	const orders = ordersOf(all, options.measure);
	const enough = wholeRows(all).length >= LEAST_ROWS;
	if (env.sizing === true)
		return sizingOf(env, rowRule(options), {
			count: Math.max(orders.from.length, orders.to.length),
			drawn: enough,
		});
	const layout = layoutOf(orders, options, env);
	const { columns, frame } = layout;
	const words = wordsOf(env);
	// With no order to compare, or no room for a row a side and its words, the chart is its header
	// and why, and says of its rows only how many it was given.
	const roomy = enough && columns !== undefined && layout.rows.length > 0;
	const summary = describeSlope(all, orders, { ...options, shown: roomy ? layout.rows.length : 0 });
	if (!roomy) return bare(env, options, summary, reasonOf(all, words));
	const own = seriesPaint(options.slot ?? 0);
	const at = { ...options, focus: options.focus, layout, columns, orders, own, env, words };
	const left = leftOut(
		all.filter((row) => row.from !== null || row.to !== null),
		layout.rows,
	);
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		natural: frame.natural,
		summary,
		...leftOf(left),
		...wantsOf(frame),
		nodes: [
			...headerNodes(env, options),
			...headNodes(at),
			...linkNodes(at),
			...rowNodes(at),
			...lostNodes(at),
			...moreNodes(at),
		],
		hover: {
			snap: "nearest",
			isolate: true,
			stops: stopsOf(at),
			columns: [
				{ key: "from", label: options.fromLabel },
				{ key: "to", label: options.toLabel },
			],
			...unseenOf(unvaluedRows(all, words)),
		},
	};
}
