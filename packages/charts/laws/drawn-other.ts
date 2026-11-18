import { pairKey, type Scene, type TimeTable } from "../src/index";
import { zeroOf } from "./drawn";
import { of, stopsOf } from "./scene";
import { PATH_SLACK, verticesAt } from "./scene-data";

// Where Other is drawn among the series of a chart over time, read off the scene: Other is the
// rest of the whole, so it is drawn last wherever the host put it: on top of a stack (the far
// end from zero), and the last of the columns side by side.

/** How far two places may differ and be one: a path's numbers are written to a thousandth. */
const SLACK = PATH_SLACK;

/** The bar of a series at a bucket, by the key it carries. */
const barAt = (scene: Scene, series: string, bucket: string) =>
	of(scene, "bar", "rect").find((bar) => bar.key === pairKey(series, bucket));

/**
 * Whether a bar stands over the zero line, by its middle: the edge it has on the line is within
 * a rounding of it either way, so an edge cannot say which side a thin bar is on.
 */
const over = (bar: { y: number; height: number }, zero: number) => bar.y + bar.height / 2 < zero;

/**
 * Every bar drawn past Other's in its bucket: stacked, one further from zero on Other's side of
 * it (above it over zero, under it below); side by side, one to its right.
 */
function barsPast(scene: Scene, table: TimeTable, other: string, stacked: boolean): string[] {
	const zero = zeroOf(scene) ?? 0;
	const rest = table.series.filter((s) => s.key !== other);
	return table.x.buckets.flatMap((bucket) => {
		const mine = barAt(scene, other, bucket.label);
		if (mine === undefined) return [];
		const up = over(mine, zero);
		const past = (bar: typeof mine) => {
			if (!stacked) return bar.x > mine.x + SLACK;
			if (over(bar, zero) !== up) return false;
			return up ? bar.y < mine.y - SLACK : bar.y + bar.height > mine.y + mine.height + SLACK;
		};
		return rest.flatMap((s) => {
			const bar = barAt(scene, s.key, bucket.label);
			return bar !== undefined && past(bar) ? [`${s.key} past Other at ${bucket.label}`] : [];
		});
	});
}

/**
 * How far from zero some bands reach at a place across, above zero for a reach over the zero
 * line and below it for one under; nothing where none of them has a point.
 */
function farAt(scene: Scene, ds: readonly string[], x: number): number | undefined {
	const zero = zeroOf(scene) ?? 0;
	const reaches = ds.flatMap((d) => verticesAt(d, x)).map((y) => zero - y);
	return reaches.toSorted((a, b) => Math.abs(b) - Math.abs(a))[0];
}

/**
 * Every band whose far edge from zero lies past Other's at a stop, on Other's side of zero: a
 * band stacked on Other. Gains stack up from zero and losses down, so a band on the other side
 * is not past it. Where Other's band has no point (it has no value there), or lies flat on the
 * zero line (which side it is stacked on cannot be read), there is nothing to be past.
 */
function bandsPast(scene: Scene, other: string): string[] {
	const bands = of(scene, "band", "path");
	const mine = bands.filter((band) => band.key === other).map((band) => band.d);
	return stopsOf(scene).flatMap((stop) => {
		const top = farAt(scene, mine, stop.x);
		if (top === undefined || Math.abs(top) <= 2 * SLACK) return [];
		const past = (d: string) => {
			const far = farAt(scene, [d], stop.x) ?? 0;
			return Math.sign(far) === Math.sign(top) && Math.abs(far) > Math.abs(top) + 2 * SLACK;
		};
		return bands
			.filter((band) => band.key !== other && past(band.d))
			.map((band) => `${String(band.key)} past Other at ${stop.key}`);
	});
}

/**
 * Every series a chart draws past Other, whichever series the host made Other: nothing when
 * the table has none. `stacked` says whether its columns stack (bands always do).
 */
export function pastOther(scene: Scene, table: TimeTable, stacked: boolean): string[] {
	const other = table.series.find((s) => s.other === true)?.key;
	if (other === undefined) return [];
	return [...new Set([...barsPast(scene, table, other, stacked), ...bandsPast(scene, other)])];
}
