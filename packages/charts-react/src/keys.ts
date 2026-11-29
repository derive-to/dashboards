import type { Hover, HoverStop } from "@derive-to/dashboards-charts";

// What a key finds on a scene's hover stops: the next stop, with the keys along the way the
// stops run, and the next value within a stop, with the keys across it.
// Plain functions over the scene's data, so the component only keeps which stop is lit. Which
// stop a pointer finds, and which value in it, are the charts package's rules (`nearestStop`,
// `nearestItem`), held by its own laws; where the tooltip goes is the charts package's `tipPlace`.

/** The keys that step forward and back: across for stops along x, up and down for stops along y. */
const STEPS: Record<Hover["snap"], { back: string; on: string }> = {
	x: { back: "ArrowLeft", on: "ArrowRight" },
	nearest: { back: "ArrowLeft", on: "ArrowRight" },
	y: { back: "ArrowUp", on: "ArrowDown" },
};

/**
 * The stop a key moves to from `at` (none lit yet when undefined) among `count`; undefined for
 * a key that does not move. The first step forward lights the first stop, the first back the last.
 */
function cellStep(key: string, at: number | undefined, count: number, across: number) {
	if (at === undefined) {
		if (key === "ArrowLeft" || key === "ArrowUp") return count - 1;
		return key === "ArrowDown" || key === "ArrowRight" ? 0 : undefined;
	}
	const row = Math.floor(at / across) * across;
	const moves: Record<string, number> = {
		ArrowLeft: Math.max(row, at - 1),
		ArrowRight: Math.min(count - 1, row + across - 1, at + 1),
		ArrowUp: at < across ? at : at - across,
		ArrowDown: at + across >= count ? at : at + across,
	};
	return moves[key];
}

/** Up and down on small multiples keep the period when moving between panels. If a panel
 * has a gap on that date, use its closest reading. The stops are ordered by panel, then time. */
function stepPanel(key: string, stops: readonly HoverStop[], index: number | undefined) {
	if (key !== "ArrowUp" && key !== "ArrowDown") return;
	const step = key === "ArrowUp" ? -1 : 1;
	if (index === undefined) return step === 1 ? 0 : stops.length - 1;
	const cell = stops[index]?.cell;
	if (cell === undefined) return;
	return nearestPanelPeriod(stops, { index, step, cell });
}

/** Inspect only the neighbouring panel, stopping as soon as dates grow farther away. */
function nearestPanelPeriod(
	stops: readonly HoverStop[],
	at: { index: number; step: number; cell: NonNullable<HoverStop["cell"]> },
) {
	const end = at.step > 0 ? stops.length : -1;
	let nearest = at.index;
	let distance = Infinity;
	let panel: number | undefined;
	for (let i = at.index + at.step; i !== end; i += at.step) {
		const next = stops[i]?.cell;
		if (next === undefined || next[1] === at.cell[1]) continue;
		panel ??= next[1];
		if (next[1] !== panel) break;
		const gap = Math.abs(next[0] - at.cell[0]);
		if (gap >= distance) break;
		nearest = i;
		distance = gap;
	}
	return nearest;
}

/** Whether a count of stops is a whole number of them, as `Hover.stride` and `Hover.across` must be. */
const strides = (stride: number | undefined): stride is number =>
	stride !== undefined && Number.isInteger(stride) && stride > 0;

/** How far the arrow keys move where stops run in rows: up and down, and left and right. */
type Moves = { down: number; side: number };

/**
 * How far the arrow keys move by a scene's `stride` (up and down) and `across` (left and right),
 * each one where left out; undefined where neither is a whole number of stops, so the stops are
 * not in rows and the keys step as they always did.
 */
function movesOf(stride: number | undefined, across: number | undefined): Moves | undefined {
	if (!strides(stride) && !strides(across)) return undefined;
	return { down: strides(stride) ? stride : 1, side: strides(across) ? across : 1 };
}

/**
 * The stop a key moves to where stops run in rows (a calendar's days, `Hover.stride` and
 * `Hover.across`): left and right move `side` stops, up and down `down`, staying put where that
 * would leave the stops. The first step forward lights the first stop, the first back the last.
 */
function strideStep(key: string, at: number | undefined, count: number, by: Moves) {
	if (at === undefined) {
		if (key === "ArrowLeft" || key === "ArrowUp") return count - 1;
		return key === "ArrowDown" || key === "ArrowRight" ? 0 : undefined;
	}
	const step = (n: number) => (at + n < 0 || at + n >= count ? at : at + n);
	const moves: Record<string, number> = {
		ArrowLeft: step(-by.side),
		ArrowRight: step(by.side),
		ArrowUp: step(-by.down),
		ArrowDown: step(by.down),
	};
	return moves[key];
}

/**
 * Where the keyboard is among a chart's stops: the stop lit (none yet when undefined), how many
 * there are, and how they run in rows, when they do: a grid's cells `across` in a row, or a
 * calendar's days a `stride` apart up and down and `sideways` apart left and right.
 */
type Among = {
	index: number | undefined;
	count: number;
	across?: number | undefined;
	stride?: number | undefined;
	sideways?: number | undefined;
};

/** Where a key moves among stops in rows (`across`, `stride`, `sideways`); `false` where they are not in rows. */
function rowStep(key: string, at: Among): number | undefined | false {
	if (at.across !== undefined && at.across > 0) return cellStep(key, at.index, at.count, at.across);
	const by = movesOf(at.stride, at.sideways);
	return by === undefined ? false : strideStep(key, at.index, at.count, by);
}

export function stepStop(key: string, snap: Hover["snap"], at: Among): number | undefined {
	const last = at.count - 1;
	if (at.count === 0) return undefined;
	if (key === "Home") return 0;
	if (key === "End") return last;
	const rows = rowStep(key, at);
	if (rows !== false) return rows;
	if (key === STEPS[snap].on) return at.index === undefined ? 0 : Math.min(at.index + 1, last);
	if (key === STEPS[snap].back) return at.index === undefined ? last : Math.max(at.index - 1, 0);
	return undefined;
}

/** The coordinates and direction of travel for a calendar arrow. */
const DIRECTIONS: Record<string, { axis: "x" | "y"; other: "x" | "y"; sign: number }> = {
	ArrowLeft: { axis: "x", other: "y", sign: -1 },
	ArrowRight: { axis: "x", other: "y", sign: 1 },
	ArrowUp: { axis: "y", other: "x", sign: -1 },
	ArrowDown: { axis: "y", other: "x", sign: 1 },
};

/** A stride that crosses a week or panel can wrap against the arrow. In that case
 * find the next square on the same visual row or column, or stay at its edge. */
function calendarStep(key: string, hover: Hover, from: number | undefined, to: number | undefined) {
	const direction = DIRECTIONS[key];
	if (
		hover.stride === undefined ||
		from === undefined ||
		to === undefined ||
		direction === undefined
	)
		return to;
	const origin = hover.stops[from];
	const target = hover.stops[to];
	if (origin?.band === undefined || target === undefined) return to;
	const { axis, other, sign } = direction;
	const distance = (stop: HoverStop) =>
		stop[other] === origin[other] ? sign * (stop[axis] - origin[axis]) : 0;
	return distance(target) > 0 ? to : nearestAhead(hover.stops, distance, from);
}

function nearestAhead(
	stops: readonly HoverStop[],
	distance: (stop: HoverStop) => number,
	from: number,
) {
	let nearest = from;
	let least = Infinity;
	for (const [i, stop] of stops.entries()) {
		const gap = distance(stop);
		if (gap > 0 && gap < least) {
			nearest = i;
			least = gap;
		}
	}
	return nearest;
}

/** The next reading in a grid, across panels or along a chart's primary axis. */
export function stepHover(key: string, hover: Hover, index: number | undefined) {
	const { matrix, stops } = hover;
	if (matrix !== undefined && matrix.rowMajor !== true && stops.length > 0) {
		const panel = stepPanel(key, stops, index);
		if (panel !== undefined) return panel;
	}
	const next = stepStop(key, hover.snap, {
		index,
		count: stops.length,
		across: matrix?.rowMajor === true ? matrix.columns.length : undefined,
		stride: hover.stride,
		sideways: hover.across,
	});
	return calendarStep(key, hover, index, next);
}

/**
 * The keys that choose among a stop's values: across the way the stops run, so they never step
 * to another stop. Where stops run down the chart (bars, a dumbbell's rows), left and right;
 * where they run across it or lie anywhere, up and down.
 */
const CHOOSE: Record<Hover["snap"], { back: string; on: string }> = {
	x: { back: "ArrowUp", on: "ArrowDown" },
	nearest: { back: "ArrowUp", on: "ArrowDown" },
	y: { back: "ArrowLeft", on: "ArrowRight" },
};

/**
 * The item a key moves to within a stop of `count` items, from `at`, by the stop's own values: a
 * stop of one value has nothing to choose, so no key does anything there. A dumbbell's row holds
 * two values, where it was and where it is; a ranked bar's row one. Undefined for any other key,
 * and for every key where stops run in rows (`stride`, `sideways`): each arrow key there steps
 * to a stop.
 */
export function stepItem(
	key: string,
	snap: Hover["snap"],
	at: { index: number; count: number; stride?: number | undefined; sideways?: number | undefined },
): number | undefined {
	if (at.count < 2 || movesOf(at.stride, at.sideways) !== undefined) return undefined;
	if (key === CHOOSE[snap].on) return Math.min(at.index + 1, at.count - 1);
	if (key === CHOOSE[snap].back) return Math.max(at.index - 1, 0);
	return undefined;
}

/**
 * The item of a stop a key moves to from item `at` (`stepItem`), among the stop's values only:
 * an item that says what the stop is (`describes`, a swarm point's group) is read with the stop
 * and is no step of its own. Undefined for a key that chooses no other value.
 */
export function stepValue(
	key: string,
	snap: Hover["snap"],
	at: { stop: HoverStop; item: number },
): number | undefined {
	const values = at.stop.items.flatMap((item, i) => (item.describes === true ? [] : [i]));
	const next = stepItem(key, snap, {
		index: Math.max(0, values.indexOf(at.item)),
		count: values.length,
	});
	return next === undefined ? undefined : values[next];
}
