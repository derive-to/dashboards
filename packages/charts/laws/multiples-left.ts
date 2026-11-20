import type { Scene, Series, TimeTable } from "../src/index";
import { settled } from "./arbitraries";
import { panelsIn } from "./multiples-panels";
import { namesLeft, sameKeys } from "./row-bars";
import { of } from "./scene";

// What small multiples left out, read off the scene alone and held to the series given: which
// series have a panel, and whether the ones without one are listed, named and never larger.

/** The highest value a series reaches, as given; below every value for a series with none. */
const peakOf = (series: Series) =>
	Math.max(-Infinity, ...series.values.flatMap((v) => settled(v) ?? []));

/** The series in the order panels are drawn in: Other after the rest, wherever it was given. */
const orderOf = (table: TimeTable) => [
	...table.series.filter((s) => s.other !== true),
	...table.series.filter((s) => s.other === true),
];

/** Whether no series left out reaches higher than one drawn. */
function neverLarger(order: readonly Series[], drawn: readonly string[]) {
	const peaks = order.filter((s) => drawn.includes(s.key)).map((s) => peakOf(s));
	const lowest = Math.min(Infinity, ...peaks);
	return order.filter((s) => !drawn.includes(s.key)).every((s) => peakOf(s) <= lowest);
}

/** Whether keys drawn come in the order given. */
const inOrder = (order: readonly Series[], drawn: readonly string[]) => {
	const at = drawn.map((key) => order.findIndex((s) => s.key === key));
	return at.every((place, i) => place > (at[i - 1] ?? -1));
};

/** Whether the scene lists and names exactly the series with no panel, in one line when some are drawn. */
function named(scene: Scene, hidden: readonly string[], some: boolean) {
	const lines = of(scene, "more", "text");
	const left = scene.left ?? [];
	const listed = sameKeys(
		left.map((t) => t.key),
		some ? hidden : [],
	);
	const said = some ? lines.length === 1 && namesLeft(lines[0]?.text, left) : lines.length === 0;
	return listed && said;
}

/**
 * Whether the chart says honestly which series it left out, and never leaves out a larger one.
 * The panels drawn are among the series in their order; no series left out reaches higher than
 * one drawn; the scene lists exactly the series with no panel (`left`), and when some are left
 * out and some drawn, one line names them, in the words written out here, and the summary says
 * how many were shown. With every series drawn, or none, there is no such line.
 */
export function countsHidden(scene: Scene, table: TimeTable): boolean {
	const order = orderOf(table);
	const drawn = panelsIn(scene).map((g) => g.key ?? "");
	const hidden = order.filter((s) => !drawn.includes(s.key)).map((s) => s.key);
	const some = drawn.length > 0 && hidden.length > 0;
	const shown = scene.summary.includes(`, ${String(drawn.length)} shown`);
	return (
		neverLarger(order, drawn) &&
		inOrder(order, drawn) &&
		named(scene, hidden, some) &&
		shown === some
	);
}
