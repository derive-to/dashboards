import type { HoverColumn, HoverItem, HoverStop, Scene } from "@derive-to/dashboards-charts";
import { memo } from "react";
import type { Lit } from "./useStop";

// What a screen reader is told of a chart: the chart as a table, read with a screen reader's
// table keys, and the stop the keyboard lights, said in sentences. Both are made from the
// scene's own hover stops, so every kind of chart has them, and they say what the tooltips say.
// They are out of sight by the theme's `dd-sr-only`.
//
// The table says what the picture shows: the rows drawn, no more. Rows there was no room to
// draw are counted in the summary ("30 rows, 3 shown"), as the picture counts them. The summary
// names the chart around the table, so the table does not say it again: a caller may caption it
// in its own words (a tile, as the dashboards caption their charts' tables).

/**
 * The table's columns: the scene's own when it says them (every series of a chart over time,
 * one with no value too), else the items', in the order they first appear. An item's key says
 * what its value is of and is the same at every stop, so it is the item's column; the column
 * is headed by the label of its first item. No two items of a stop share a key, so a cell
 * holds one value.
 */
function columnsOf(hover: NonNullable<Scene["hover"]>): readonly HoverColumn[] {
	if (hover.columns !== undefined) return hover.columns;
	const columns = new Map<string, HoverColumn>();
	for (const item of hover.stops.flatMap((stop) => stop.items))
		if (!columns.has(item.key)) columns.set(item.key, { key: item.key, label: item.label });
	return [...columns.values()];
}

/** An item's value and what it is read against. */
const cellText = (item: HoverItem) =>
	item.aside === undefined ? item.value : `${item.value} (${item.aside})`;

/** A stop's title as a row's heading, with what is said beside it. */
const rowTitle = (stop: HoverStop) =>
	stop.note === undefined ? stop.title : `${stop.title} (${stop.note})`;

/** What the table is drawn from: the scene, its caption, and the word for a value a stop lacks. */
type TableOf = { scene: Scene; caption?: string | undefined; noValue?: string | undefined };

/**
 * A visually hidden table of the scene's stops: a row per stop, headed by its title, and a
 * column per item key, under the caption given. A stop with no value in a column (a gap) has
 * `noValue` there, the caller's word for a missing value; blank when left out.
 */
function TableOfScene({ scene, caption, noValue = "" }: TableOf) {
	const stops = scene.hover?.stops ?? [];
	if (scene.hover === undefined || stops.length === 0) return null;
	const columns = columnsOf(scene.hover);
	// The table is hidden by a box around it: a table takes the width of what it holds whatever
	// width it is told, so the class on the table itself would widen a narrow page.
	return (
		<div className="dd-sr-only">
			<table>
				{caption === undefined ? null : <caption>{caption}</caption>}
				<thead>
					<tr>
						<td />
						{columns.map((column) => (
							<th key={column.key} scope="col">
								{column.label}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{stops.map((stop) => {
						const cells = new Map(stop.items.map((item) => [item.key, cellText(item)]));
						return (
							<tr key={stop.key}>
								<th scope="row">{rowTitle(stop)}</th>
								{columns.map((column) => (
									<td key={column.key}>{cells.get(column.key) ?? noValue}</td>
								))}
							</tr>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}

/** The words a scene's table is made of: its columns, and each stop's key, heading and cells. */
function wordsOf(scene: Scene): string {
	const { hover } = scene;
	if (hover === undefined) return "";
	const rows = hover.stops.map((stop) => [
		stop.key,
		rowTitle(stop),
		stop.items.map((item) => [item.key, cellText(item)]),
	]);
	return JSON.stringify([columnsOf(hover), rows]);
}

/** Each scene's words, worked out once: a scene is compared with the one before and the one after. */
const WORDS = new WeakMap<Scene, string>();
function wordsOnce(scene: Scene): string {
	const known = WORDS.get(scene) ?? wordsOf(scene);
	WORDS.set(scene, known);
	return known;
}

/** Whether two tables read the same: one caption, one word for no value, and the same words. */
export const sameTable = (a: TableOf, b: TableOf) =>
	a.caption === b.caption &&
	a.noValue === b.noValue &&
	(a.scene === b.scene || wordsOnce(a.scene) === wordsOnce(b.scene));

/**
 * The hidden table, made again only when it would read differently. A pointer moving over the
 * chart lights a new stop many times a second, and a box that changes size is drawn again at
 * each step with the same words in it: the table is most of a chart's elements, and neither
 * makes it again.
 */
export const SceneTable = memo(TableOfScene, sameTable);

/** An item as a phrase: its name, its value, and what it is read against. */
export const itemText = (item: HoverItem) =>
	[`${item.label} ${item.value}`, item.aside].filter((part) => part !== undefined).join(", ");

/** A stop's title, with what is said beside it. */
const headOf = (stop: HoverStop) =>
	stop.note === undefined ? stop.title : `${stop.title}, ${stop.note}`;

/** Phrases as sentences, each closed by a full stop unless it already ends one. */
const sentences = (phrases: readonly string[]) =>
	phrases.reduce(
		(text, phrase) =>
			text === "" ? phrase : `${text}${/[.!?]$/u.test(text) ? "" : "."} ${phrase}`,
		"",
	);

/** How the live region says a stop: the chosen value's spoken form, the word for no value. */
type Saying = { said?: string | undefined; noValue?: string | undefined };

/**
 * What the live region says: nothing for a stop the pointer lit, so a mouse is silent; the stop
 * a key moved to, value by value, or `noValue` at a stop with none (a gap), as the table writes
 * it; or, when a key across the way the stops run chose another value in it, that value. The
 * value chosen is said in its spoken form when it has one (`said`: what a screen reader hears
 * for a value that opens, which names it and says it opens), else as it reads.
 */
export function liveText(lit: Lit | undefined, stop: HoverStop | undefined, saying: Saying = {}) {
	if (lit?.via !== "key" || stop === undefined) return "";
	const { said, noValue = "" } = saying;
	const chosen = stop.items[lit.item];
	const phrase = (item: HoverItem) => (item === chosen ? (said ?? itemText(item)) : itemText(item));
	if (lit.moved === "item" && chosen !== undefined) return phrase(chosen);
	const values = stop.items.length === 0 ? [noValue] : stop.items.map((item) => phrase(item));
	return sentences([headOf(stop), ...values.filter((value) => value !== "")]);
}

/** The polite live region a chart says its keyboard moves in. */
export function Live({ said }: { said: string }) {
	return (
		<div className="dd-sr-only" aria-live="polite">
			{said}
		</div>
	);
}
