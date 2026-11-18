import {
	type Box,
	type HoverStop,
	type MultiplesOptions,
	pairKey,
	type Reference,
	type Scene,
	type SceneNode,
	type Series,
	type TextMeasurer,
	type TimeTable,
} from "../src/index";
import { settled } from "./arbitraries";
import { beforeAtStops, beforeKey, offItsLine, reach, valuesOf, withBefore } from "./drawn";
import { asRows, countsTheRest } from "./row-bars";
import { allBounds, asBounds, flat, of, overlap, stopsOf } from "./scene";
import { type Datum, offScale, PATH_SLACK, type Placed, runsOf } from "./scene-data";
import { type Tick, ticksUp } from "./scene-ticks";

// What the laws of small multiples read off a scene, worked out from the scene alone: which
// panel is which series, the scene as a chart of rows (a row a panel) for the shared law of what
// was left out, which series a chart with room for all of them left out, and the heights each
// panel draws its values, its comparison period and its levels at, against the numbers its axis
// writes; and whether the grid's boxes overlap or leave their room. A point that cannot be
// matched to its value is a fault, never left out.

/** The series groups a scene draws, one a panel, in drawing order. */
export const panelsIn = (scene: Scene) => of(scene, "series", "group");

/** The stops on a panel's points: those whose one item is of the panel's series. */
const stopsOn = (scene: Scene, key: string | undefined) =>
	stopsOf(scene).filter((stop) => stop.items.some((item) => item.key === key));

/**
 * The rows of a scene read as a chart of rows, one a panel: keyed by its series, as low as the
 * lowest thing it draws, so the shared law of what a chart left out can read it.
 */
const panelRows = (scene: Scene, measure: TextMeasurer) =>
	panelsIn(scene).map((group) => {
		const feet = [
			...stopsOn(scene, group.key).map((stop) => stop.y),
			...allBounds({ ...scene, nodes: [group] }, measure).map((b) => b.bottom),
		];
		return { key: group.key ?? "", y: Math.max(0, ...feet) };
	});

/**
 * Whether the chart says honestly which series it left out: the shared law of rows, over a row
 * for each panel; and, special to panels, the panels drawn are the first series (Other after
 * the rest, wherever it was given: it is drawn last, as in every chart), and the summary says
 * how many were shown exactly when some are left out and some drawn.
 */
export function countsHidden(scene: Scene, table: TimeTable, measure: TextMeasurer): boolean {
	const rest = table.series.filter((s) => s.other === true);
	const keys = [...table.series.filter((s) => s.other !== true), ...rest].map((s) => s.key);
	const drawn = panelsIn(scene).map((g) => g.key);
	const first = drawn.every((key, i) => key === keys[i]);
	const some = drawn.length > 0 && drawn.length < keys.length;
	const shown = scene.summary.includes(`, ${String(drawn.length)} shown`);
	return countsTheRest(asRows(scene, panelRows(scene, measure)), keys) && first && shown === some;
}

/** Whether a level line runs across a plot, inside it. */
const across = (line: { x1: number; x2: number; y1: number }, plot: Box) =>
	Math.min(line.x1, line.x2) >= plot.x - 0.5 &&
	Math.max(line.x1, line.x2) <= plot.x + plot.width + 0.5 &&
	line.y1 >= plot.y - 0.5 &&
	line.y1 <= plot.y + plot.height + 0.5;

/** A panel read: which series it is of and what lies in its plot. */
type Read = { key: string; plot: Box; references: readonly Reference[] };

/**
 * The levels a panel draws across its plot, each paired with its value, as heights above the
 * plot's top: every reference line, in the order the references were given, and the zero line
 * at zero. A reference with no line is a datum with no mark.
 */
function levelsIn(scene: Scene, { key, plot, references }: Read) {
	const lines = of(scene, "reference", "line").filter((line) => across(line, plot));
	const zero = of(scene, "zero", "line").filter((line) => across(line, plot));
	const level = (i: number) => pairKey(key, `level ${String(i)}`);
	const marks: Placed[] = [
		...lines.map((line, i) => ({ key: level(i), at: plot.y - line.y1 })),
		...zero.map((line) => ({ key: pairKey(key, "zero"), at: plot.y - line.y1 })),
	];
	const data: Datum[] = [
		...references.map((r, i) => ({ key: level(i), value: r.value })),
		...zero.map(() => ({ key: pairKey(key, "zero"), value: 0 })),
	];
	return { marks, data };
}

/** A panel's points as its stops place them: a stop is keyed by its series and bucket, as a value is. */
const pointsIn = (scene: Scene, key: string) =>
	stopsOn(scene, key).flatMap((stop) =>
		stop.items
			.filter((item) => item.key === key)
			.map((item) => ({ key: stop.key, x: item.x, y: item.y })),
	);

/** How many places across a group's dashed `before` path passes through: one a value it draws. */
const placesBefore = (group: SceneNode) =>
	new Set(
		flat([group])
			.flatMap((n) => (n.kind === "path" && n.part === "before" ? runsOf(n.d) : []))
			.flatMap((run) => run.vertices.map((p) => Math.round(p.x / PATH_SLACK))),
	).size;

/**
 * A panel's comparison period: its points, each paired by the stop at its x with the value of
 * that stop's bucket, as heights above the plot's top. A panel has a stop only where its own
 * series has a value, so a value of the period before is owed where the panel has a stop, and
 * a point at no stop is told apart from the rest only by number: the line passes through one
 * point for each value of the period, no more and no fewer.
 */
function beforeIn(
	group: SceneNode,
	at: { series: Series; table: TimeTable; plot: Box },
	stops: readonly HoverStop[],
) {
	const { series, table, plot } = at;
	const given = table.x.buckets.flatMap((bucket, i) => {
		const value = settled(series.previous?.[i] ?? null);
		const key = pairKey(series.key, bucket.label);
		return value === null ? [] : [{ key, value }];
	});
	const marks: Placed[] = beforeAtStops(group, stops).map(({ stop, y }) => ({
		key: beforeKey(stop.key),
		at: plot.y - y,
	}));
	const data: Datum[] = given.flatMap(({ key, value }) =>
		stops.some((stop) => stop.key === key) ? [{ key: beforeKey(key), value }] : [],
	);
	const places = placesBefore(group);
	const counted =
		places === given.length
			? []
			: [`${series.key}: ${String(places)} points for ${String(given.length)} values before`];
	return { marks, data, counted };
}

/** What a panel with no plot reads: no marks, and no numbers up its side. */
const UNREAD = { marks: [] as Placed[], unlined: [] as string[], ticks: [] as Tick[] };

/**
 * A panel's marks as heights above its plot's top (read from the plot its stops are lit down),
 * each paired with the datum it stands for: its points with its series' values, bucket for
 * bucket, its comparison period's points with that period's values, and its levels. A value
 * with no point, a point of no value, a point its line does not pass through, and a point of
 * its line its values do not owe (a line is held between its values, by the curve asked for)
 * are each a failure. A panel with no stops has no plot to read.
 */
function panelOf(scene: Scene, group: SceneNode, table: TimeTable, options: MultiplesOptions) {
	const references = options.references ?? [];
	const series = table.series.filter((s) => s.key === group.key);
	const values = valuesOf({ x: table.x, series });
	const plot = stopsOn(scene, series[0]?.key)[0]?.plot;
	const [one] = series;
	if (one === undefined || plot === undefined)
		return { name: String(group.key), series, room: 0, data: values, ...UNREAD };
	const points = pointsIn(scene, one.key);
	const before = beforeIn(group, { series: one, table, plot }, stopsOn(scene, one.key));
	const levels = levelsIn(scene, { key: one.key, plot, references });
	return {
		name: one.key,
		series,
		room: plot.height,
		marks: [
			...points.map((p) => ({ key: p.key, at: plot.y - p.y })),
			...before.marks,
			...levels.marks,
		],
		data: [...values, ...before.data, ...levels.data],
		unlined: [...offItsLine(group, points, options.curve), ...before.counted],
		// The numbers up its side, when it names its ticks, as heights above its plot's top too.
		ticks: ticksUp([group], plot.y),
	};
}

/**
 * The panels whose line is not at its values' heights: on one scale for all when shared, else
 * each its own. A scale is made for its series' values and their comparison periods', drawn
 * or not, and the levels marked; and every number a panel writes up its side sits where that
 * scale puts it (shared, the left column's numbers hold every panel).
 */
export function misplaced(scene: Scene, table: TimeTable, options: MultiplesOptions): string[] {
	const references = options.references ?? [];
	const panels = panelsIn(scene).map((group) => panelOf(scene, group, table, options));
	// The comparison period is read off its path, whose numbers are written to a thousandth.
	const ruleOf = (series: readonly Series[], ticks: readonly Tick[]) => {
		const reads = series[0]?.measure;
		const span = reach([...withBefore(series), ...references.map((r) => r.value)], {
			zero: false,
			reads,
		});
		return { span, slack: PATH_SLACK, ...(reads === undefined ? {} : { axis: { ticks, reads } }) };
	};
	const outside = panels.flatMap((p) =>
		p.marks.some((m) => m.at > 0.01 || m.at < -p.room - 0.01) ? [`${p.name}: off its plot`] : [],
	);
	const pools =
		options.shared === false
			? panels.map((p) => ({ marks: p.marks, data: p.data, rule: ruleOf(p.series, p.ticks) }))
			: [
					{
						marks: panels.flatMap((p) => p.marks),
						data: panels.flatMap((p) => p.data),
						rule: ruleOf(
							table.series,
							panels.flatMap((p) => p.ticks),
						),
					},
				];
	const off = pools.flatMap((pool) => offScale(pool.marks, pool.data, pool.rule));
	return [...panels.flatMap((p) => p.unlined), ...outside, ...off];
}

/**
 * What a chart with room for every series left out: each series with no panel, and each line
 * that counts series as more. A few series, each with a value, in a picture with room for them
 * all, are all drawn (as a chart of rows draws a few rows), whatever was counted.
 */
export function unpanelled(scene: Scene, table: TimeTable): string[] {
	const drawn = new Set(panelsIn(scene).map((group) => group.key));
	return [
		...table.series.flatMap((s) => (drawn.has(s.key) ? [] : [`${s.key}: no panel`])),
		...of(scene, "more", "text").map((more) => `counted as more: ${more.text}`),
	];
}

/** Whether no two of some boxes share more than a hair of area. */
export const noneOverlap = (boxes: readonly Box[]) =>
	boxes.every((a, i) => boxes.slice(i + 1).every((b) => !overlap(asBounds(a), asBounds(b))));

/** Whether every box lies inside the room, across and down. */
export const inRoom = (boxes: readonly Box[], room: Box) =>
	boxes.every(
		(b) =>
			b.x >= room.x - 0.001 &&
			b.x + b.width <= room.x + room.width + 0.001 &&
			b.y >= room.y - 0.001 &&
			b.y + b.height <= room.y + room.height + 0.001,
	);
