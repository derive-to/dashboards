import { firmly, INSET, middle, type Spot, type Want } from "./parts-labels";

// How a label over a parts bar is tied to its segment, when it does not sit over it: by a thin
// leader that leaves the label's foot and ends on the segment. A label next to the bar that
// still stands over enough of its segment is tied by a straight tick; any other turns across
// to its segment's middle in the band under its line, and drops onto it. On the line next to
// the bar, when any label is tied, every label there is, so ticks are all or none. Two leaders
// that would cross turn at different heights, so each can be followed alone.

/** A leader as the points it runs through, from under its label down to the top of its segment. */
export type Leader = readonly (readonly [number, number])[];

/** How the leaders are drawn: the top of the bar, and for each line its middle, the half of a label's height, and the bottom of the band its leaders turn in. */
export type Lines = {
	top: number;
	centre: (line: 0 | 1) => number;
	half: number;
	band: (line: 0 | 1) => number;
};

/** Room between a label's text and the start of its leader. */
const CLEAR = 2;

/** Whether a label sits over its own segment: its text inside the segment's two ends, needing no leader. */
export const over = (want: Want, centre: number) =>
	centre - want.width / 2 >= want.left - 0.5 && centre + want.width / 2 <= want.right + 0.5;

/** Where a leader leaves its label's foot: straight down over the segment's middle when the foot is over it, else the foot's nearest point to it. */
const startOf = (want: Want, centre: number) =>
	Math.min(Math.max(middle(want), centre - want.foot / 2 + INSET), centre + want.foot / 2 - INSET);

/**
 * Where a leader runs across, from its label to its segment. A label on the line next to the
 * bar that still stands over enough of its segment is tied by a straight tick down the middle
 * of what they share; any other turns across to its segment's middle. A leader from the line
 * above always drops onto the middle, where no label on the line under it stands.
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
 * where it is nearest its segment's middle, turns across in the band under its line, and
 * drops onto the middle. Two leaders turning the same way whose runs across would cross are
 * set at different heights in the band, so no two cross: leaders from labels moved right turn
 * lower the further right they are, those from labels moved left higher.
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

/** A run's leader: a straight drop, or down, across at its height in the band, and down. */
function leaderOf(run: Run, at: { lines: Lines; level: Level | undefined }): Leader {
	const { lines } = at;
	const top = lines.centre(run.line) + lines.half + CLEAR;
	if (wayOf(run) === 0)
		return [
			[run.to, top],
			[run.to, lines.top],
		];
	const { level, of } = at.level ?? { level: 0, of: 1 };
	const turn = top + ((lines.band(run.line) - top) * (level + 1)) / (of + 1);
	return [
		[run.from, top],
		[run.from, turn],
		[run.to, turn],
		[run.to, lines.top],
	];
}

type Run = { i: number; line: 0 | 1; from: number; to: number };

/** Which way a run goes across: 1 right, -1 left, 0 straight down. */
const wayOf = (run: Run) => (Math.abs(run.to - run.from) < 0.5 ? 0 : Math.sign(run.to - run.from));

/** A turning leader's height among those of its cluster, from the top, and how many it has. */
type Level = { level: number; of: number };

/**
 * Each turning leader's height among those it could cross: runs on one line turning the same
 * way whose spans meet are a cluster, and within one the order of heights keeps them apart.
 */
function levelsOf(runs: readonly Run[]): Map<number, Level> {
	const clusters: Run[][] = [];
	for (const run of runs) {
		const last = clusters.at(-1);
		const prev = last?.at(-1);
		const meets =
			prev !== undefined &&
			prev.line === run.line &&
			wayOf(prev) === wayOf(run) &&
			Math.min(run.from, run.to) <= Math.max(prev.from, prev.to);
		if (meets && last !== undefined) last.push(run);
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
