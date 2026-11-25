import { ENGLISH, type HoverItem, type HoverStop, type Scene } from "@derive-to/dashboards-charts";
import { memo } from "react";
import { ReaderPage, type ReaderPages } from "./reader-page";
import { readTable, type Table } from "./table";
import type { Lit } from "./useStop";

// What a screen reader is told of a chart: the chart as a table, read with a screen reader's
// table keys, and the stop the keyboard lights, said in sentences. Both read one description,
// the scene's table (`table.ts`): the live text says a stop's row as the table has it, every
// column in it that applies to the stop, so a value missing at a stop is said as missing (in the
// words' "no value"), never left out, and a column that does not apply is not said.
// The reader-only boxes carry their own clipping and positioning so hosts can omit the theme.
//
// The table says what the picture shows: the rows drawn, and the things the picture names as
// having no mark (a part with no value, or below zero), each with why. Rows there was no room
// to draw are counted in the summary ("30 rows, 3 shown"), as the picture counts them. The
// summary names the chart around the table, so the table does not say it again: a caller may
// caption it in its own words (a tile, as the dashboards caption their charts' tables). With no
// caption, the table is named by the summary's first sentence, what the chart is.

/** What the table is drawn from: the scene, its caption, and the word for a value a stop lacks. */
type TableOf = {
	scene: Scene;
	caption?: string | undefined;
	noValue?: string | undefined;
	pages?: ReaderPages | undefined;
};

/** These elements must stay outside the measured stage's flex layout, even without a theme. */
export const readerStyle = {
	position: "absolute",
	contain: "strict",
	width: 1,
	height: 1,
	padding: 0,
	margin: -1,
	overflow: "hidden",
	clipPath: "inset(50%)",
	whiteSpace: "nowrap",
	border: 0,
} as const;

/**
 * What a chart is, as its summary opens: its first sentence, less its full stop ("Bar chart of
 * Revenue, 2 rows"). A full stop ends a sentence where a space or the end follows it, never in
 * a number ("$1.2M").
 */
const openingOf = (summary: string) => /^.+?(?=\.(?:\s|$))/su.exec(summary)?.[0] ?? summary;

function TableOfScene({ scene, caption, noValue = "", pages }: TableOf) {
	const table = readTable(scene);
	if (table.size === 0) return null;
	return (
		<ReaderPage
			table={table}
			caption={caption}
			name={openingOf(scene.summary)}
			noValue={noValue}
			words={pages}
			hidden={readerStyle}
		/>
	);
}

/**
 * Whether the hidden table would be drawn from the same things. A pointer moving over the chart
 * lights a new stop many times a second, and the table is not drawn again for it. A scene drawn
 * again at a new size is a new table, but only its page is drawn: a page is at most 512 cells,
 * whatever the size of the chart, so no settled resize compares or rebuilds the whole table.
 */
export const sameTable = (a: TableOf, b: TableOf) =>
	a.scene === b.scene && a.pages === b.pages && a.caption === b.caption && a.noValue === b.noValue;

/** The hidden table, drawn again only when its scene or its words change. */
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

/**
 * How the live region says a stop: the chosen value's spoken form, the word for no value (the
 * words' `unvalued`, "no value", when left out), and the scene, whose table says which columns
 * a stop's row has.
 */
type Saying = {
	said?: string | undefined;
	noValue?: string | undefined;
	scene?: Scene | undefined;
};

/**
 * A phrase per column of a stop's row that applies to it (`applies`, every column when it does
 * not say): its value, or the column's name and `noValue`.
 */
function rowPhrases(stop: HoverStop, table: Table, noValue: string) {
	const { applies } = stop;
	return table.columns
		.filter((column) => applies === undefined || applies.includes(column.key))
		.map((column) => {
			const item = stop.items.find((one) => one.key === column.key);
			return {
				key: column.key,
				phrase: item === undefined ? `${column.label} ${noValue}` : itemText(item),
			};
		});
}

/**
 * A stop's values as its row of the table has them: every column that applies to it, a missing
 * value said as `noValue` (the words' "no value" when the caller gives none); a grid's stop is
 * one cell, said as its one value; a stop with none says `noValue`.
 */
function valuesAt(stop: HoverStop, saying: Saying) {
	const noValue = saying.noValue ?? ENGLISH.unvalued;
	const table = saying.scene === undefined ? undefined : readTable(saying.scene);
	if (table !== undefined && stop.cell === undefined && table.columns.length > 0)
		return rowPhrases(stop, table, noValue);
	if (stop.items.length > 0)
		return stop.items.map((item) => ({ key: item.key, phrase: itemText(item) }));
	return noValue === "" ? [] : [{ key: "", phrase: noValue }];
}

/**
 * What the live region says: nothing for a stop the pointer lit, so a mouse is silent; the stop
 * a key moved to, then every value of its row in the table, in the table's order, the legend's
 * (`noValue` where a series has none, as the table writes it), what says what the stop is (a
 * swarm point's group) among them; or, when a key across the way the stops run chose another
 * value in it, the stop's name and that value ("Missing features, Share of total 23%"), so a
 * value is never heard with no mark named. The value chosen is said in its spoken form when it
 * has one (`said`: what a screen reader hears for a value that opens, which names it and says
 * it opens), and last, so what it says to do comes after every value, not between two: in its
 * place when it is the row's last value, else after the row, which keeps its order.
 */
export function liveText(lit: Lit | undefined, stop: HoverStop | undefined, saying: Saying = {}) {
	if (lit?.via !== "key" || stop === undefined) return "";
	const chosen = stop.items[lit.item];
	if (lit.moved === "item" && chosen !== undefined)
		return `${headOf(stop)}, ${saying.said ?? itemText(chosen)}`;
	return sentences([headOf(stop), ...rowSaid(valuesAt(stop, saying), chosen, saying.said)]);
}

/** A row's phrases, the chosen value's spoken form last: in its place when it ends the row, else after it. */
function rowSaid(
	values: readonly { key: string; phrase: string }[],
	chosen: HoverItem | undefined,
	said: string | undefined,
): string[] {
	if (said === undefined || chosen === undefined) return values.map((value) => value.phrase);
	const row = values.at(-1)?.key === chosen.key ? values.slice(0, -1) : values;
	return [...row.map((value) => value.phrase), said];
}

/** The polite live region a chart says its keyboard moves in. */
export function Live({ said }: { said: string }) {
	return (
		<div className="dd-sr-only" style={readerStyle} aria-live="polite">
			{said}
		</div>
	);
}
