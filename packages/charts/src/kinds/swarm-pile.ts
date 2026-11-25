// How a swarm piles its dots, by rule and with no simulation: each dot in turn, in the order
// given (by value), takes the place nearest its row's middle line, above or below, where it
// touches no dot already placed. Its place across is its value's and never moves; only its
// height does. The pile is as tall as it comes out; how tall that is tells the layout how much
// of the plot's height the row needs. The same dots always pile the same way. The work is a
// window of the dots near each one across. On many points of one value those are a column as
// tall as the pile, so a pile asked only whether it fits stops once it is taller than it may
// be (`pileHeight`), and a pile is built whole only once it fits: a dot is compared with no
// more dots than fit in a dot's width and the plot's height, never every pair.

/** A dot to pile: its place across, its radius, and how far its stroke reaches past it. */
export type Across = { x: number; r: number; reach: number };

/** A row piled: each dot's height below the middle line (above is below zero), and how far the pile reaches above and below it. */
export type Piled = { ys: number[]; up: number; down: number };

/** A stretch of height a dot may not take: it would touch a dot already placed. */
type Span = { from: number; to: number };

/** How far two dots may cross and still be said to touch: float error only. */
const EPS = 1e-9;

/**
 * The height nearest the middle line that no span holds inside it: the middle itself when it is
 * free, else an end of the run of spans round it, the nearer end first, above on a tie.
 */
function nearestFree(spans: Span[]): number {
	const sorted = spans.toSorted((a, b) => a.from - b.from);
	let run: Span | undefined;
	for (const span of sorted) {
		if (run !== undefined && span.from < run.to - EPS) run.to = Math.max(run.to, span.to);
		else if (span.from < -EPS) run = { ...span };
		else break;
	}
	if (run === undefined || run.to <= EPS) return 0;
	return -run.from <= run.to ? run.from : run.to;
}

/**
 * The spans a dot may not take, from the dots placed before it near it across: those from
 * `from` on, each at its height in `ys`. Each dot looked at is read from the list piled, so
 * what a pile reads is the work it does.
 */
function spansNear(
	dot: Across,
	placed: { dots: readonly Across[]; ys: readonly number[] },
	from: number,
): Span[] {
	const spans: Span[] = [];
	for (let i = from; i < placed.ys.length; i++) {
		const other = placed.dots[i];
		const y = placed.ys[i];
		if (other === undefined || y === undefined) continue;
		const gap = dot.r + other.r;
		const dx = dot.x - other.x;
		if (Math.abs(dx) >= gap) continue;
		const half = Math.sqrt(gap * gap - dx * dx);
		spans.push({ from: y - half, to: y + half });
	}
	return spans;
}

/**
 * The dots piled in the order given, which must be by place across, until the pile is taller
 * than `most`: each dot's height, the pile's reach, and whether every dot was piled.
 */
function pileTo(dots: readonly Across[], most: number): Piled & { whole: boolean } {
	const widest = dots.reduce((wide, d) => Math.max(wide, d.r), 0);
	const ys: number[] = [];
	let start = 0;
	let up = 0;
	let down = 0;
	for (const dot of dots) {
		// Dots further left than any dot can reach are passed for good: places only grow.
		while ((dots[start]?.x ?? Number.POSITIVE_INFINITY) < dot.x - 2 * widest) start++;
		const y = nearestFree(spansNear(dot, { dots, ys }, start));
		ys.push(y);
		up = Math.max(up, dot.r + dot.reach - y);
		down = Math.max(down, y + dot.r + dot.reach);
		if (up + down > most) return { ys, up, down, whole: false };
	}
	return { ys, up, down, whole: true };
}

/** Each dot's height in its row, in the order given, which must be by place across, and the pile's reach. */
export function pile(dots: readonly Across[]): Piled {
	const { ys, up, down } = pileTo(dots, Number.POSITIVE_INFINITY);
	return { ys, up, down };
}

/**
 * How tall a row's dots pile, from the top of its reach to the bottom; endless once it is
 * taller than `most`, piled no further: a pile that is already too tall to fit needs no more.
 */
export function pileHeight(dots: readonly Across[], most: number): number {
	const piled = pileTo(dots, most);
	return piled.whole ? piled.up + piled.down : Number.POSITIVE_INFINITY;
}

/**
 * The largest of a span of sizes at which `fits` holds, found by halving the span, never by
 * trying every size: the most when it fits, else the least (which may not fit), else the size
 * where fitting stops, to a tenth of a pixel.
 */
export function largestFitting(
	span: { least: number; most: number },
	fits: (size: number) => boolean,
) {
	if (fits(span.most)) return span.most;
	let low = span.least;
	if (!fits(low)) return low;
	let high = span.most;
	while (high - low > STEP) {
		const middle = (low + high) / 2;
		if (fits(middle)) low = middle;
		else high = middle;
	}
	return low;
}

/** How near the search for a radius comes to the largest that fits: a tenth of a pixel. */
const STEP = 0.1;
