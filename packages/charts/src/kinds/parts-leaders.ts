import { firmly, INSET, middle, type Spot, type Want } from "./parts-labels";

// How a label beside a parts bar is tied to its segment, when it does not sit over it: by a
// leader that leaves the label's foot (its edge next to the bar) and ends on the segment. A
// label next to the bar that still stands over enough of its segment is tied by a straight
// tick; any other turns across to its segment's middle in the band between its line and the
// bar, and runs on to it. On the line next to the bar, when any label is tied, every label
// there is, so ticks are all or none. Two leaders that would cross turn at different heights,
// so each can be followed alone. The rule is the same with the labels over the bar and under
// it: every height is given from the bar's edge the labels are next to (`Lines`).

/** A leader as the points it runs through, from its label's foot to the edge of its segment. */
export type Leader = readonly (readonly [number, number])[];

/**
 * Whether a leader turns across: its label had to move away from its segment, so it is drawn
 * to be followed back to it. One that does not runs straight from its label to its segment.
 */
export const turns = (leader: Leader) => leader.length > 2;

/**
 * How the leaders are drawn, on whichever side of the bar the labels are: the edge of the bar
 * they end on, and for each line of labels the height a leader leaves a label at (clear of its
 * text, on the bar's side) and the end, nearest the bar, of the band its leaders turn in.
 */
export type Lines = {
	edge: number;
	foot: (line: 0 | 1) => number;
	band: (line: 0 | 1) => number;
};

/** Room between a label's text and the start of its leader. */
export const CLEAR = 2;

/** Whether a label sits over its own segment: its text inside the segment's two ends, needing no leader. */
export const over = (want: Want, centre: number) =>
	centre - want.width / 2 >= want.left - 0.5 && centre + want.width / 2 <= want.right + 0.5;

/** Where a leader leaves its label's foot: in line with the segment's middle when the foot is over it, else the foot's nearest point to it. */
const startOf = (want: Want, centre: number) =>
	Math.min(Math.max(middle(want), centre - want.foot / 2 + INSET), centre + want.foot / 2 - INSET);

/**
 * Where a leader runs across, from its label to its segment. A label on the line next to the
 * bar that still stands over enough of its segment is tied by a straight tick through the
 * middle of what they share; any other turns across to its segment's middle. A leader from the
 * line past it always ends on the middle, where no label on the line next to the bar stands.
 */
function runOf(want: Want, spot: Spot, i: number): Run {
	const left = Math.max(want.left, spot.centre - want.foot / 2);
	const right = Math.min(want.right, spot.centre + want.foot / 2);
	if (spot.line === 0 && firmly(want, spot.centre)) {
		const x = (left + right) / 2;
		return { i, line: 0, from: x, to: x };
	}
	return { i, line: spot.line, from: startOf(want, spot.centre), to: middle(want) };
}

/**
 * The leaders of the labels not over their own segment, by index, and of every label on the
 * line next to the bar when any one there is not over its own. A leader leaves its label
 * where it is nearest its segment's middle, turns across in the band between its line and the
 * bar, and runs on to the middle. Two leaders turning the same way whose runs across would
 * cross are set at different heights in the band, so no two cross: leaders from labels moved
 * right turn nearer the bar the further right they are, those from labels moved left nearer
 * their labels.
 */
export function leadersOf(
	wants: readonly Want[],
	spots: readonly (Spot | undefined)[],
	lines: Lines,
): (Leader | undefined)[] {
	// On the line next to the bar, ticks are drawn for every label or for none: one label tied
	// beside another standing loose would read as two kinds of label.
	const ticked = spots.some((spot, i) => {
		const want = wants[i];
		return spot?.line === 0 && want !== undefined && !over(want, spot.centre);
	});
	const runs = wants.map((want, i) => {
		const spot = spots[i];
		if (spot === undefined) return null;
		const loose = over(want, spot.centre) && !(ticked && spot.line === 0);
		return loose ? null : runOf(want, spot, i);
	});
	const levels = levelsOf(runs.flatMap((run) => (run === null ? [] : [run])));
	return runs.map((run) =>
		run === null ? undefined : leaderOf(run, { lines, level: levels.get(run.i) }),
	);
}

/** A run's leader: straight to the bar, or towards it, across at its height in the band, and on to it. */
function leaderOf(run: Run, at: { lines: Lines; level: Level | undefined }): Leader {
	const { lines } = at;
	const foot = lines.foot(run.line);
	if (wayOf(run) === 0)
		return [
			[run.to, foot],
			[run.to, lines.edge],
		];
	const { level, of } = at.level ?? { level: 0, of: 1 };
	const turn = foot + ((lines.band(run.line) - foot) * (level + 1)) / (of + 1);
	return [
		[run.from, foot],
		[run.from, turn],
		[run.to, turn],
		[run.to, lines.edge],
	];
}

type Run = { i: number; line: 0 | 1; from: number; to: number };

/** Which way a run goes across: 1 right, -1 left, 0 straight to the bar. */
const wayOf = (run: Run) => (Math.abs(run.to - run.from) < 0.5 ? 0 : Math.sign(run.to - run.from));

/** A turning leader's height among those of its cluster, from its label's side, and how many it has. */
type Level = { level: number; of: number };

/**
 * How near two runs across may come and still be apart: a pixel, more than a leader's stroke and
 * the tenth of a pixel a drawn path is rounded to. Runs nearer than this are one cluster.
 */
const APART = 1;

/** The span across a run takes, its least and its most. */
const spanOf = (run: Run) => [Math.min(run.from, run.to), Math.max(run.from, run.to)] as const;

/** Whether a run joins a cluster: on its line, turning its way, and coming within `APART` of it. */
function joins(cluster: readonly Run[], run: Run): boolean {
	const [first] = cluster;
	if (first === undefined || first.line !== run.line || wayOf(first) !== wayOf(run)) return false;
	const reach = Math.max(...cluster.map((one) => spanOf(one)[1]));
	return spanOf(run)[0] <= reach + APART;
}

/**
 * Each turning leader's height among those it could cross: runs on one line turning the same
 * way whose spans meet, or come within a pixel, are a cluster, and within one the order of
 * heights keeps them apart. Ends that meet a float apart (one leader starting where another
 * ends) are a cluster too, so the two are never set at one height.
 */
function levelsOf(runs: readonly Run[]): Map<number, Level> {
	const clusters: Run[][] = [];
	for (const run of runs) {
		const last = clusters.at(-1);
		if (last !== undefined && joins(last, run)) last.push(run);
		else clusters.push([run]);
	}
	return new Map(
		clusters.flatMap((cluster) =>
			cluster.map((run, k): [number, Level] => [
				run.i,
				{ level: wayOf(run) < 0 ? k : cluster.length - 1 - k, of: cluster.length },
			]),
		),
	);
}

/** The box a straight piece of a leader takes, from one of its points to the next. */
const pieceBox = (a: readonly [number, number], b: readonly [number, number]) => ({
	left: Math.min(a[0], b[0]),
	right: Math.max(a[0], b[0]),
	top: Math.min(a[1], b[1]),
	bottom: Math.max(a[1], b[1]),
});

/** Every straight piece of a leader. */
const piecesOf = (leader: Leader) =>
	leader.slice(1).flatMap((point, i) => {
		const before = leader[i];
		return before === undefined ? [] : [pieceBox(before, point)];
	});

/** How near two leaders may come: half a pixel, so two strokes never touch. */
const NEAREST = 0.5;

/**
 * Whether any two leaders come nearer than half a pixel: two that touch cannot each be followed
 * alone, so a plan that would draw them is not drawn, and the chart falls back to the next.
 */
export function leadersMeet(leaders: readonly (Leader | undefined)[]): boolean {
	const all = leaders.flatMap((leader) => (leader === undefined ? [] : [piecesOf(leader)]));
	return all.some((a, i) =>
		all
			.slice(i + 1)
			.some((b) =>
				a.some((p) =>
					b.some(
						(q) =>
							Math.max(p.left - q.right, q.left - p.right) < NEAREST &&
							Math.max(p.top - q.bottom, q.top - p.bottom) < NEAREST,
					),
				),
			),
	);
}

/** The box a label's text takes. */
export type TextBox = { left: number; right: number; top: number; bottom: number };

/**
 * Whether a leader runs through another label's text: a leader turning across a name reads as
 * part of it ("Open" turning into "Closed"), so a plan that would draw it is not drawn.
 */
export function leadersCrossText(
	leaders: readonly (Leader | undefined)[],
	texts: readonly (TextBox | null)[],
): boolean {
	return leaders.some((leader, i) =>
		leader === undefined
			? false
			: piecesOf(leader).some((p) =>
					texts.some(
						(t, j) =>
							t !== null &&
							j !== i &&
							p.left < t.right &&
							t.left < p.right &&
							p.top < t.bottom &&
							t.top < p.bottom,
					),
				),
	);
}

/**
 * Whether a leader from the line past the bar turns across over a name on the line next to it,
 * or ends its run within `CLEAR` of one: it turns in the few pixels between the two lines, so
 * over a name it reads as part of it ("Open" turning into "Closed"), and a plan that would draw
 * it is not drawn. The room also covers the tenth of a pixel a drawn path is rounded to, so a
 * run that ends where a name starts is not drawn a hair over it.
 */
export function leadersTurnOverNames(
	leaders: readonly (Leader | undefined)[],
	lines: readonly (0 | 1 | undefined)[],
	texts: readonly (TextBox | null)[],
): boolean {
	return leaders.some((leader, i) => {
		const across = leader?.[2];
		const turn = leader?.[1];
		if (lines[i] !== 1 || leader === undefined || !turns(leader) || !across || !turn) return false;
		const left = Math.min(turn[0], across[0]);
		const right = Math.max(turn[0], across[0]);
		return texts.some(
			(t, j) => t !== null && lines[j] === 0 && left < t.right + CLEAR && t.left - CLEAR < right,
		);
	});
}
