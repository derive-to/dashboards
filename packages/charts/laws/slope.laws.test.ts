import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	BAD,
	type DumbbellRow,
	GOOD,
	keyOf,
	type Scene,
	slopeChart,
	type Value,
} from "../src/index";
import {
	envs,
	headers,
	keyed,
	measures,
	names,
	placeSlots,
	pointsWriters,
	ROOMY,
	rowsOf,
	settled,
	twinless,
	values,
} from "./arbitraries";
import { sameKeys } from "./row-bars";
import {
	allBounds,
	flat,
	inSortOrder,
	leftKeys,
	noValueSaid,
	of,
	outsideOf,
	stopsOf,
	tokensIn,
} from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import {
	between,
	type End,
	movedIn,
	movedOwed,
	movedText,
	type Owed,
	owedOn,
	paintOwed,
	placesOwed,
	type Seen,
	seenOn,
	wholeRows,
} from "./slope-reads";
import { ordinal, riseOwed } from "./slope-said";

/**
 * A slope chart keeps every law of a chart for any rows: none, one, more than fit, either value
 * missing or not finite, two rows with one label and distinct keys, rows that are Other, any measure
 * (one that says down is better too), any names for its two columns, rows in focus or none, and
 * changes in points or not. Besides, it lists each side in the order of its values as written
 * with Other last; writes each row's place among every row given, equal values sharing one;
 * joins a row's two places with one straight line and joins nothing else; writes the places
 * moved as the difference of the two places; colours a row its own colour only where its place
 * changed, never good or bad; draws a row with one value on its side only, hollow, and says in
 * the column's own name where it is not; keeps the top places of either side when the rows do
 * not all fit, counts the rest of each side where the cut is and lists them; keys every mark by
 * its row and gives each row drawn one stop, read alone; gives up the value's change before the
 * values and the values before it cuts a name; and says who rose and fell most, how many did
 * not move, and how many are in one column only.
 */
const row = fc.record({
	label: names,
	from: values,
	to: values,
	other: fc.constantFrom(true, false, false, false, false, false),
});

const optionsGiven = {
	env: envs,
	header: headers,
	measure: measures,
	slot: placeSlots,
	fromLabel: names,
	toLabel: names,
	points: fc.option(pointsWriters, { nil: undefined }),
	/** The rows in focus, by their places in the rows given; none for no focus. */
	focusAt: fc.option(fc.array(fc.nat({ max: 200 }), { maxLength: 3 }), { nil: undefined }),
};

/** Slope charts of rows as a host keys them: two rows may share a label and so a key. */
const twinned = fc.record({ rows: keyed(rowsOf(row)), ...optionsGiven });

/** Slope charts whose rows each have a key of their own, so a mark is paired with its row by key. */
const slopes = fc.record({ rows: twinless(rowsOf(row)), ...optionsGiven });

type Given = typeof slopes extends fc.Arbitrary<infer T> ? T : never;

/** The rows in focus as the chart is told them: the keys of the rows at the places given. */
function focusOf(given: Given): readonly string[] | undefined {
	const { rows, focusAt } = given;
	if (focusAt === undefined) return undefined;
	return focusAt.flatMap((at) => {
		const one = rows[at % Math.max(1, rows.length)];
		return one === undefined ? [] : [keyOf(one)];
	});
}

const optionsOf = (given: Given) => {
	const focus = focusOf(given);
	return {
		...given.header,
		measure: given.measure,
		fromLabel: given.fromLabel,
		toLabel: given.toLabel,
		slot: given.slot,
		...(given.points === undefined ? {} : { points: given.points }),
		...(focus === undefined ? {} : { focus }),
	};
};

const draw = (given: Given) => slopeChart(given.rows, optionsOf(given), given.env);

/** The rows given with what is not finite taken as missing. */
const settledRows = <R extends DumbbellRow<Value>>(rows: readonly R[]): R[] =>
	rows.map((r) => ({ ...r, from: settled(r.from), to: settled(r.to) }));

/** A slope chart as the laws of every chart read it: it has something to draw with two rows to compare. */
const drawnOf = (given: Given): Drawn => ({
	env: given.env,
	draw: () => draw(given),
	settled: () => draw({ ...given, rows: settledRows(given.rows) }),
	some: wholeRows(given.rows).length >= 2,
});

/** Slope charts with the room the base laws give a chart, a few rows, and two of them to compare. */
const roomy = slopes.filter(
	({ rows, env }) =>
		env.width >= ROOMY && env.height >= ROOMY && rows.length <= 5 && wholeRows(rows).length >= 2,
);

/** Each row drawn on a side with what the data owes it there; `astray` names a row drawn that the side does not owe. */
function paired(scene: Scene, given: Given, end: End) {
	const owed = new Map(owedOn(given.rows, end, given.measure).map((one) => [one.key, one]));
	const seen = seenOn(scene, end);
	return {
		rows: seen.flatMap((one) => {
			const due = owed.get(one.key);
			return due === undefined ? [] : [{ seen: one, owed: due }];
		}),
		astray: seen.filter((one) => !owed.has(one.key)).map((one) => one.key),
	};
}

/** Whether some keys are among others, in the same order. */
function inOrder(some: readonly string[], all: readonly string[]): boolean {
	let from = 0;
	return some.every((key) => {
		const at = all.indexOf(key, from);
		from = at + 1;
		return at !== -1;
	});
}

/** How many of a side's rows drawn stand over its cut: they follow the order owed one for one from the first. */
const overCut = (seen: readonly Seen[], owed: readonly Owed[]) => {
	const first = seen.findIndex((one, i) => one.key !== owed[i]?.key);
	return first === -1 ? seen.length : first;
};

/** The lines that count the rows left out, on one side: left of every dot, or right of one. */
function moreOn(scene: Scene, end: End) {
	const dots = [...of(scene, "from", "circle"), ...of(scene, "to", "circle")];
	const edge = Math.min(...dots.map((dot) => dot.cx));
	return of(scene, "more", "text").filter((text) => (end === "from") === text.x < edge);
}

/** Whether a text is some words whole, or their start cut short. */
const saysOrCut = (text: string, words: string) =>
	text === words || (text.includes("…") && words.startsWith(text.slice(0, text.indexOf("…"))));

/**
 * What is wrong with how one side says its cut: nothing when every row owed is drawn and no line
 * counts any; else one line, counting the rows of the side not drawn, under the rows that stand
 * over the cut and over every row kept from further down.
 */
function cutOff(scene: Scene, given: Given, end: End): string[] {
	const owed = owedOn(given.rows, end, given.measure);
	const seen = seenOn(scene, end);
	const lines = moreOn(scene, end);
	const [line] = lines;
	if (seen.length === owed.length) return lines.map((one) => `${end}: ${one.text}`);
	if (line === undefined || lines.length !== 1) return [`${end}: ${String(lines.length)} lines`];
	const over = overCut(seen, owed);
	const above = seen.slice(0, over).every((one) => one.y < line.y);
	const under = seen.slice(over).every((one) => one.y > line.y);
	const counted = saysOrCut(
		line.full ?? line.text,
		`and ${String(owed.length - seen.length)} more`,
	);
	return above && under && counted ? [] : [`${end}: ${line.text} at ${String(line.y)}`];
}

/** Every row drawn that holds a top place of neither side and is not in focus. */
function belowBoth(scene: Scene, given: Given): string[] {
	const top = (["from", "to"] as const).flatMap((end) => {
		const owed = owedOn(given.rows, end, given.measure);
		return owed.slice(0, overCut(seenOn(scene, end), owed)).map((one) => one.key);
	});
	const kept = new Set([...top, ...(focusOf(given) ?? [])]);
	return stopsOf(scene).flatMap((stop) => (kept.has(stop.key) ? [] : [stop.key]));
}

/**
 * The share of the picture's width a name cut beside the values keeps, the chart's own rule
 * stated here; and how far short of it a cut name's words may fall, in pixels: the letter the
 * cut could not keep, and a pixel of rounding.
 */
const KEPT = 0.2;

/** The places of a row that holds none on either side. */
const NO_PLACES: { from: number | undefined; to: number | undefined } = {
	from: undefined,
	to: undefined,
};
const CUT_SHORT = 16;

/** The keys of the rows given that have a value on a side. */
const valuedKeys = (given: Given) =>
	given.rows.filter((r) => settled(r.from) !== null || settled(r.to) !== null).map((r) => keyOf(r));

describe("a slope chart", () => {
	sceneLaws(slopes.map((given) => drawnOf(given)));

	it("refuses ambiguous row keys before making pointer targets", () => {
		fc.assert(
			fc.property(
				twinned.filter((g) => new Set(g.rows.map((r) => keyOf(r))).size < g.rows.length),
				(given) => {
					expect(() => drawnOf(given).draw()).toThrow(/key no other row has/u);
				},
			),
		);
	});

	it("draws every row of a few on each side it has a value for, when it has the room", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const scene = draw(given);
				for (const end of ["from", "to"] as const)
					expect(seenOn(scene, end).map((one) => one.key)).toEqual(
						owedOn(given.rows, end, given.measure).map((one) => one.key),
					);
				expect(of(scene, "more", "text")).toEqual([]);
			}),
		);
	});

	it("lists each side in the order of its values as written, Other last", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const scene = draw(given);
				for (const end of ["from", "to"] as const) {
					const owed = owedOn(given.rows, end, given.measure).map((one) => one.key);
					const seen = seenOn(scene, end).map((one) => one.key);
					expect(inOrder(seen, owed)).toBe(true);
				}
			}),
		);
	});

	it("writes each row's place among every row given, equal values sharing one, and none for Other", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const scene = draw(given);
				for (const end of ["from", "to"] as const) {
					const { rows, astray } = paired(scene, given, end);
					expect(astray).toEqual([]);
					expect(rows.map(({ seen }) => seen.place)).toEqual(
						rows.map(({ owed }) => (owed.place === undefined ? undefined : String(owed.place))),
					);
				}
			}),
		);
	});

	it("joins a row's two places with one straight line, and joins nothing else", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const scene = draw(given);
				const left = new Map(seenOn(scene, "from").map((one) => [one.key, one.y]));
				const right = seenOn(scene, "to").filter((one) => left.has(one.key));
				const [from] = of(scene, "from", "circle");
				const [to] = of(scene, "to", "circle");
				const lines = of(scene, "link", "line").map((l) => [l.key, l.x1, l.y1, l.x2, l.y2]);
				expect(lines.toSorted(inSortOrder)).toEqual(
					right
						.map((one) => [one.key, from?.cx, left.get(one.key), to?.cx, one.y])
						.toSorted(inSortOrder),
				);
			}),
		);
	});

	it("writes the places moved as the difference of the two places, for every row with both or for none", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const scene = draw(given);
				const places = placesOwed(given.rows, given.measure);
				const left = new Map(seenOn(scene, "from").map((one) => [one.key, one.place]));
				const { rows } = paired(scene, given, "to");
				const owed = rows.map(({ owed: due }) => movedOwed(places.get(due.row) ?? NO_PLACES));
				const written = rows.map(({ seen }) => seen.moved);
				const all = owed.map((moved) => (moved === undefined ? undefined : movedText(moved)));
				// Written for none, or as owed for every row.
				expect(written.some((text) => text !== undefined) ? written : all).toEqual(all);
				// What is written is also the difference of the two places as written.
				for (const { seen } of rows.filter((one) => one.seen.moved !== undefined))
					expect(movedIn(seen.moved ?? "")).toBe(Number(left.get(seen.key)) - Number(seen.place));
			}),
		);
	});

	it("colours a row its own colour only where its place changed, grey where not, never good or bad", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const scene = draw(given);
				const places = placesOwed(given.rows, given.measure);
				const at = { focus: focusOf(given), slot: given.slot };
				const owed = new Map(
					given.rows.map((r) => [
						keyOf(r),
						paintOwed(r, { ...at, places: places.get(r) ?? NO_PLACES }),
					]),
				);
				const worn = [
					...seenOn(scene, "from").map((one) => [one.key, one.paint]),
					...seenOn(scene, "to").map((one) => [one.key, one.paint]),
					...of(scene, "link", "line").map((l) => [l.key ?? "", l.stroke]),
					...stopsOf(scene).flatMap((stop) => stop.items.map((item) => [stop.key, item.color])),
				];
				expect(worn.filter(([key, paint]) => owed.get(key ?? "") !== paint)).toEqual([]);
				expect(tokensIn(scene).filter((token) => token === GOOD || token === BAD)).toEqual([]);
			}),
		);
	});

	it("draws a row with one value on its side only, hollow, and says where it is not in the column's own name", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const scene = draw(given);
				const byKey = new Map(given.rows.map((r) => [keyOf(r), r]));
				const lone = (key: string) => {
					const one = byKey.get(key);
					return one !== undefined && (settled(one.from) === null) !== (settled(one.to) === null);
				};
				for (const end of ["from", "to"] as const) {
					const { rows, astray } = paired(scene, given, end);
					expect(astray).toEqual([]);
					expect(rows.map(({ seen }) => seen.hollow)).toEqual(
						rows.map(({ seen }) => lone(seen.key)),
					);
				}
				const said = between(scene).filter((word) => {
					const one = byKey.get(word.key ?? "");
					const missing = one !== undefined && settled(one.from) === null ? "fromLabel" : "toLabel";
					return !(lone(word.key ?? "") && saysOrCut(word.text, `not in ${given[missing]}`));
				});
				expect(said).toEqual([]);
			}),
		);
	});

	it("keeps the top places of either side, counts the rest of each side where the cut is, and lists what it left out", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const scene = draw(given);
				const stops = stopsOf(scene).map((stop) => stop.key);
				if (stops.length === 0) return;
				expect(belowBoth(scene, given)).toEqual([]);
				expect([...cutOff(scene, given, "from"), ...cutOff(scene, given, "to")]).toEqual([]);
				const left = valuedKeys(given).filter((key) => !stops.includes(key));
				expect(sameKeys(leftKeys(scene), left)).toBe(true);
			}),
		);
	});

	it("keys every mark of a row by the row, and gives each row drawn one stop, read alone", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const scene = draw(given);
				const stops = stopsOf(scene);
				if (stops.length === 0) return;
				expect(scene.hover?.isolate).toBe(true);
				const drawn = [...seenOn(scene, "from"), ...seenOn(scene, "to")].map((one) => one.key);
				expect(stops.map((stop) => stop.key).toSorted()).toEqual([...new Set(drawn)].toSorted());
				const keys = new Set(drawn);
				const marks = [
					...of(scene, "link", "line"),
					...(["name", "tick", "value", "change"] as const).flatMap((p) => of(scene, p, "text")),
				];
				expect(marks.filter((mark) => !keys.has(mark.key ?? "")).map((m) => m.kind)).toEqual([]);
			}),
		);
	});

	it("keeps every mark of a row inside the plot, which is what the veil of a row read alone covers", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const scene = draw(given);
				const marks = flat(scene.nodes).filter((node) => node.key !== undefined);
				const boxes = allBounds({ ...scene, nodes: marks }, given.env.measure);
				expect(boxes.filter((box) => outsideOf(box, scene.plot, 0.5))).toEqual([]);
			}),
		);
	});

	it("gives a pointer each side's value at the row's dot there, keyed by its side", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const scene = draw(given);
				const dots = (["from", "to"] as const).flatMap((end) =>
					of(scene, end, "circle").map((dot) => [dot.key, end, dot.cx, dot.cy]),
				);
				const items = stopsOf(scene).flatMap((stop) =>
					stop.items.map((item) => [stop.key, item.key, item.x, item.y]),
				);
				expect(items.toSorted(inSortOrder)).toEqual(dots.toSorted(inSortOrder));
			}),
		);
	});

	it("gives up the value's change before the values and the values before the places moved, and cuts a name beside the values only to a fifth of the width or more", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const scene = draw(given);
				const right = seenOn(scene, "to");
				const changed = right.some((one) => one.change !== undefined);
				const valued = right.some((one) => one.value !== undefined);
				const moved = right.some((one) => one.moved !== undefined);
				const owesMoved = right.some((one) => one.place !== undefined && !one.hollow);
				const short = of(scene, "name", "text").filter(
					(name) =>
						name.full !== undefined &&
						given.env.measure(name.text, name) < KEPT * given.env.width - CUT_SHORT,
				);
				expect([changed && !valued, valued && owesMoved && !moved]).toEqual([false, false]);
				expect(valued ? short.map((name) => name.text) : []).toEqual([]);
			}),
		);
	});

	it("says who rose most and who fell most by places, with their two values, and how many did not move", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const { summary } = draw(given);
				const owed = riseOwed(given.rows, given.measure);
				for (const [opens, most] of [
					["Rose most: ", owed.rose],
					["Fell most: ", owed.fell],
				] as const) {
					expect(summary.split(opens).length - 1).toBe(most === undefined ? 0 : 1);
					if (most === undefined) continue;
					const { text } = given.measure;
					const ends = `${text(most.from)} to ${text(most.to)}`;
					const places = `${ordinal(most.places.from)} to ${ordinal(most.places.to)}`;
					expect(summary).toContain(`${opens}${most.label}, ${places} (${ends}).`);
				}
				const still = / (?<count>[\d,]+) rows? did not move\./u.exec(summary)?.groups?.count;
				expect(Number((still ?? "0").replaceAll(",", ""))).toBe(owed.still);
			}),
		);
	});

	it("counts the rows in one column only, by the name of the column they are not in, and those with no value", () => {
		fc.assert(
			fc.property(slopes, (given) => {
				const { summary } = draw(given);
				const rows = settledRows(given.rows);
				const only = (end: End) => rows.filter((r) => r[end] === null && r[otherEnd(end)] !== null);
				const owed = (["from", "to"] as const).flatMap((end) => {
					const count = only(end).length;
					const label = end === "from" ? given.fromLabel : given.toLabel;
					return count === 0
						? []
						: [`Not in ${label}: ${String(count)} row${count === 1 ? "" : "s"}.`];
				});
				expect(owed.filter((said) => !summary.includes(said))).toEqual([]);
				expect(summary.split(". Not in ").length - 1).toBe(owed.length);
				expect(noValueSaid(summary, "row")).toBe(
					rows.filter((r) => r.from === null && r.to === null).length,
				);
			}),
		);
	});
});

/** The other side of a side. */
const otherEnd = (end: End): End => (end === "from" ? "to" : "from");
