import {
	type ChordData,
	type ChordNode,
	type Env,
	type Measure,
	PALETTE,
	pairKey,
	type Scene,
} from "@derive-to/dashboards-charts";
import {
	displayOf,
	isMark,
	type ResultCell,
	type ResultColumn,
	roleOf,
} from "@derive-to/dashboards-core";
import {
	chartColors,
	type Drawn,
	formatCell,
	plotValue,
	seriesSlots,
	splitSlot,
	type TileRendererProps,
	valueColumns,
} from "@derive-to/dashboards-react";
import { valueAt } from "./answer-cells";
import { fieldsOf, type RowAt } from "./answer-check";
import { COLUMNS } from "./columns-picture";
import { type From, measureOf } from "./from-answer";
import { byCategory } from "./plan-bars";
import { byKey, leftOut, noValue, type Plan } from "./plan-parts";
import { overTime, withNotes } from "./plan-time";

// A chord and a loom of a tile's answer: two fields, where each amount came from and where it
// went, and one value that adds up. Each row is one link, from its first field's cell to its
// second's, with its value. A thing is one value whichever side it is on, and whichever of the
// two fields it is a value of, so "Team" sending and "Team" receiving are one piece of one
// colour; a cell of no value is one thing on both sides, and so is the query's own Other. A link
// back the way another came, and a link from a thing to itself, are rows like any other: the
// chart draws them as its kind does. Each thing is named as the tile names its cell, wears its
// place in the dashboard's book within the palette, and stands where the chart would put it with
// no list given, largest first. A ribbon opens its row; a piece of the ring stands for many rows
// and opens nothing, and so does a ribbon into or out of an Other holding what the chart folded
// itself. An answer the kinds cannot draw is drawn as a bar tile draws it, over time as columns,
// and the tile says what the kind needs under it.

/** The two kinds drawn from links. */
type LinkKind = "chord" | "loom";

/** Why an answer is no picture of links, as the tile says it under what it draws instead. */
const NEEDS: Record<LinkKind, { two: string; time: string; once: string }> = {
	chord: {
		two: "A chord diagram needs two fields to group by: where each amount came from, then where it went",
		time: "A chord diagram has no time axis: it shows what moved over the whole period",
		once: "A chord diagram needs one row for each pair of from and to",
	},
	loom: {
		two: "A loom needs two fields to group by: where each amount came from, then where it went",
		time: "A loom has no time axis: it shows what moved over the whole period",
		once: "A loom needs one row for each pair of from and to",
	},
};

/** A thing as read: its node, its key, and what it sends and receives as the chart orders by. */
type Thing = {
	key: string;
	label: string;
	other: boolean;
	sent: number;
	received: number;
	/** Its place in the dashboard's book; none for Other. */
	book?: number;
};

/** A tile's answer read as links, with its measure, the way back to a row, and what it leaves out. */
export type AnswerLinks = {
	data: ChordData & { nodes: ChordNode[] };
	measure: Measure;
	/** The answer's row behind a ribbon, by its key; and the ends of each, by key. */
	rows: ReadonlyMap<string, { row: number; from: string; to: string }>;
	/** The key of the query's own Other, when the answer has one. */
	other: string | undefined;
	/** The values of the answer not drawn. */
	unused: Pick<ResultColumn, "id" | "label">[];
	/** The fields' own names, the first for where it came from, the second for where it went. */
	sides: readonly [string, string];
	/** The value drawn, by its column's id, which the drill is told a ribbon is of. */
	entry: string;
};

/** Whether a cell is a total's mark: a row of totals is no link. */
const isTotal = (cell: ResultCell) => isMark(cell) && cell.mark === "all";

/** A thing's key: its raw cell, the same on either side and in either field. */
const keyOf = (cell: ResultCell) => JSON.stringify(cell);

/** A link's amount as an order of things reads it: a link with no value, or none above zero, has none. */
const amountOf = (cell: ResultCell | undefined) => {
	const value = cell === undefined ? null : plotValue(cell);
	return value === null || !Number.isFinite(value) || value <= 0 ? 0 : value;
};

/** Code-unit order of two keys, as the charts tie things. */
const textOrder = (a: string, b: string) => (a < b ? -1 : Number(a > b));

/**
 * The things in the order the chart puts them with no list given: Other last, then by size,
 * largest first, ties by key. A chord's piece is as long as what it sends and receives, a link
 * from a thing to itself counted in neither; a loom's sides go by what each sends, then by what
 * each receives.
 */
function inOrder(things: readonly Thing[], kind: LinkKind): Thing[] {
	const size =
		kind === "chord"
			? (a: Thing, b: Thing) => b.sent + b.received - (a.sent + a.received)
			: (a: Thing, b: Thing) => b.sent - a.sent || b.received - a.received;
	return things.toSorted(
		(a, b) => Number(a.other) - Number(b.other) || size(a, b) || textOrder(a.key, b.key),
	);
}

/** The things with their places in the palette: each keeps the colour the other tiles paint its place with. */
function inPalette(things: readonly Thing[]): ChordNode[] {
	const colors = chartColors(
		things.map((thing) => (thing.book === undefined ? {} : { slot: thing.book })),
		PALETTE,
	);
	return things.map((thing, at) => {
		const slot = colors[at];
		const node = { key: thing.key, label: thing.label, other: thing.other };
		return slot === undefined ? node : { ...node, slot };
	});
}

/** The columns of the answer a picture of links reads: its two fields and its first value. */
type Read = { from: ResultColumn; to: ResultColumn; value: ResultColumn; rest: ResultColumn[] };

/** How the answer's rows are read as things and links. */
function linksIn(props: TileRendererProps, read: Read, kind: LinkKind) {
	const { answer, locale, messages, timeZone } = props;
	const format = { locale, messages, timeZone };
	const book = props.slots ?? seriesSlots();
	const [from, to, value] = [read.from, read.to, read.value].map((c) => answer.columns.indexOf(c));
	const things = new Map<string, Thing>();
	const thingOf = (cell: ResultCell, column: ResultColumn) => {
		const key = keyOf(cell);
		const had = things.get(key);
		if (had !== undefined) return had;
		const other = isMark(cell);
		const { slot } = splitSlot(book, [column], [cell]);
		const made: Thing = {
			key,
			label: formatCell(cell, column, format),
			other,
			sent: 0,
			received: 0,
			...(slot === undefined || other ? {} : { book: slot }),
		};
		things.set(key, made);
		return made;
	};
	const links = answer.rows.flatMap((row, at) => {
		const ends = [row[from ?? -1] ?? null, row[to ?? -1] ?? null] as const;
		if (ends.some((cell) => isTotal(cell))) return [];
		const [sender, receiver] = [thingOf(ends[0], read.from), thingOf(ends[1], read.to)];
		const amount = amountOf(row[value ?? -1]);
		// A chord counts a link from a thing to itself in neither of its amounts: it is no movement.
		const counted = kind === "chord" && sender === receiver ? 0 : amount;
		sender.sent += counted;
		receiver.received += counted;
		return [
			{ from: sender.key, to: receiver.key, value: valueAt(answer, at, read.value), row: at },
		];
	});
	return { things: inOrder([...things.values()], kind), links };
}

/** A tile's answer read as links: each row one, its ends a thing each, keyed alike on both sides. */
function linksOf(props: TileRendererProps, read: Read): AnswerLinks {
	const kind: LinkKind = props.widget.kind === "loom" ? "loom" : "chord";
	const { things, links } = linksIn(props, read, kind);
	return {
		data: {
			links: links.map(({ from, to, value }) => ({ from, to, value })),
			nodes: inPalette(things),
		},
		measure: measureOf(read.value, props),
		rows: new Map(links.map(({ from, to, row }) => [pairKey(from, to), { row, from, to }])),
		other: things.find((thing) => thing.other)?.key,
		unused: read.rest.map(({ id, label }) => ({ id, label })),
		sides: [read.from.label, read.to.label],
		entry: read.value.id,
	};
}

/**
 * A tile's answer read as a chord's or a loom's links (by the widget's kind, which orders the
 * things): none for an answer of another shape.
 */
export function answerLinks(props: TileRendererProps): AnswerLinks | undefined {
	const read = readOf(props);
	return read === undefined ? undefined : linksOf(props, read);
}

/** The answer's two fields and its values, when it is links: two fields, a value, no time bucket. */
function readOf(props: TileRendererProps): Read | undefined {
	const { answer } = props;
	const [from, to, ...more] = fieldsOf(answer);
	const [value, ...rest] = valueColumns(answer.columns);
	if (from === undefined || to === undefined || value === undefined || more.length > 0)
		return undefined;
	return { from, to, value, rest };
}

/**
 * What the answer draws, with the values the plan names itself left out of what it does not
 * draw: a split's series draw the first value alone, and name the rest.
 */
const besides = (drawn: Drawn, taken: readonly { id: string }[]): Drawn => ({
	...drawn,
	notDrawn: drawn.notDrawn.filter((column) => !taken.some((one) => one.id === column.id)),
});

/** Whether two rows of the answer are one link: its pairs are fewer than its links. */
const repeats = (read: AnswerLinks) => read.rows.size < read.data.links.length;

/**
 * The way back from a ribbon to its row, by its key. A piece stands for many rows and opens
 * nothing. Where the chart folded things into the query's own Other, a ribbon into or out of it
 * stands for many rows too, and opens nothing: `folded` says whether the picture last drawn
 * folded any.
 */
function rowAtOf(read: AnswerLinks, folded: () => boolean): RowAt {
	return (stop) => {
		const at = read.rows.get(stop.key);
		const other = read.other;
		const many = other !== undefined && at !== undefined && [at.from, at.to].includes(other);
		return many && folded() ? undefined : at?.row;
	};
}

/** The loom's words over its two sides: the widget's, else the fields' own names; an empty word, none. */
export function loomSides(props: TileRendererProps, read: AnswerLinks) {
	const display = displayOf("loom", props.widget.display);
	const word = (given: string | undefined, own: string) =>
		given === undefined ? own : given === "" ? undefined : given;
	const fromLabel = word(display.fromLabel, read.sides[0]);
	const toLabel = word(display.toLabel, read.sides[1]);
	return {
		...(fromLabel === undefined ? {} : { fromLabel }),
		...(toLabel === undefined ? {} : { toLabel }),
	};
}

/**
 * How a kind draws an answer's links in a room: its own chart, which its tile passes in, so a
 * tile bundles its own kind's chart and not the other's.
 */
export type Picture = (read: AnswerLinks, props: TileRendererProps) => (env: Env) => Scene;

/** The answer's links as a chord or a loom. */
function linksPlan(
	props: TileRendererProps,
	drawn: Drawn,
	read: AnswerLinks,
	how: { kind: LinkKind; picture: Picture },
): Plan {
	const picture = how.picture(read, props);
	let folded = false;
	const draw = (env: Env): Scene => {
		const scene = picture(env);
		// What a size asks is no picture: the one on screen says what was folded.
		if (env.sizing !== true) folded = (scene.left?.length ?? 0) > 0;
		return scene;
	};
	return {
		drawn,
		drew: how.kind,
		natural: true,
		draw,
		// A ribbon opens its row by its key (`rowAt`); it is no point of a series.
		pointOf: byKey(new Map()),
		rowAt: rowAtOf(read, () => folded),
		entry: read.entry,
		notDrawn: leftOut(
			read.unused.map((column) => column.label),
			{ drawn: besides(drawn, read.unused), props },
		),
		points: read.data.links.length,
		empty: read.data.links.every((link) => typeof link.value !== "string" && noValue(link.value)),
	};
}

/** A plan drawn instead of a chord or a loom, with what the tile says of why under it. */
const instead = (plan: Plan | undefined, why: string): Plan | undefined =>
	plan === undefined
		? undefined
		: { ...plan, draw: (env, how) => withNotes(plan.draw(env, how), [`${why}.`]) };

/** Whether the answer has a time bucket: a chord and a loom have no time axis. */
const timed = (props: TileRendererProps) =>
	props.answer.columns.some((column) => roleOf(column) === "time");

/**
 * A chord or loom tile's planner: how much moved from each thing to each, where the answer is
 * two fields and a value; over time, columns; any other shape, bars. Each picture drawn instead
 * says what the kind needs.
 */
export const linksPlanner =
	(kind: LinkKind, picture: Picture) =>
	(props: TileRendererProps, drawn: Drawn, from: From): Plan | undefined => {
		const needs = NEEDS[kind];
		if (timed(props))
			return instead(
				overTime(props, drawn, COLUMNS, from) ?? byCategory(props, drawn, kind, from),
				needs.time,
			);
		const read = readOf(props);
		if (read === undefined) return instead(byCategory(props, drawn, kind, from), needs.two);
		const links = linksOf(props, read);
		if (repeats(links)) return instead(byCategory(props, drawn, kind, from), needs.once);
		return linksPlan(props, drawn, links, { kind, picture });
	};
