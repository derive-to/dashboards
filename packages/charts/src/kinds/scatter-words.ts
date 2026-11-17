import type { Measure } from "../data/types";
import type { ScatterPoint } from "./scatter-dots";

// A scatter in words: how many things, which two measures, and how they move together, said
// only when the data says it plainly. The correlation coefficient is computed from the points; a
// strength under a half, or too few points to judge, says nothing about a direction.

/** Fewer points than this say nothing about how two measures move together. */
const FEWEST = 5;
const STRONG = 0.5;

/** The correlation coefficient of the points' x and y; nothing when either does not vary. */
function correlation(points: readonly ScatterPoint[]): number | undefined {
	const n = points.length;
	if (n < 2) return undefined;
	const mx = points.reduce((sum, p) => sum + p.x, 0) / n;
	const my = points.reduce((sum, p) => sum + p.y, 0) / n;
	let sxy = 0;
	let sxx = 0;
	let syy = 0;
	for (const p of points) {
		sxy += (p.x - mx) * (p.y - my);
		sxx += (p.x - mx) ** 2;
		syy += (p.y - my) ** 2;
	}
	const r = sxy / Math.sqrt(sxx * syy);
	return Number.isFinite(r) ? r : undefined;
}

/** "Revenue tends to rise with Seats", when the correlation is strong enough to say. */
function direction(points: readonly ScatterPoint[], at: { x: Measure; y: Measure }): string {
	const r = points.length < FEWEST ? undefined : correlation(points);
	if (r === undefined || Math.abs(r) <= STRONG) return "";
	const way = r > 0 ? "tends to rise with" : "tends to fall as";
	const tail = r > 0 ? at.x.label : `${at.x.label} rises`;
	return ` ${at.y.label} ${way} ${tail}.`;
}

/** What a scatter shows, in words: English for now; the words drawn come from the host's `Words`. */
export function describeScatter(
	points: readonly ScatterPoint[],
	at: { x: Measure; y: Measure; size?: Measure },
): string {
	const count = `${String(points.length)} ${points.length === 1 ? "point" : "points"}`;
	const sized = at.size === undefined ? "" : `, sized by ${at.size.label}`;
	return `Scatter of ${at.y.label} against ${at.x.label}, ${count}${sized}.${direction(points, at)}`;
}
