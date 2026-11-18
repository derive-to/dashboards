import type { Scene, TimeTable } from "../src/index";
import { settled } from "./arbitraries";
import { reach } from "./drawn";
import { flat, of, stopsOf } from "./scene";
import { offPaths, offScale, strays } from "./scene-data";

// A stat's course read off its scene and paired with the values it stands for, for `offScale`.
// A stat writes no numbers up the side of its course (it has no value axis), so its course is
// held to one scale among its own points alone.

/** A table's buckets that are whole: not one the data starts part of the way into, nor one still running. */
const wholeAt = (table: TimeTable | undefined, i: number) =>
	table?.x.buckets[i]?.partial === undefined;

/**
 * A stat's course: each whole period's value, read from the table given, owed a stop and a dot
 * at its height on one scale, on the course's line, which runs straight between them. A stat with no room for a course draws none
 * (no line, no stop) and owes nothing; a course drawn owes every whole period's value.
 */
export function courseOffData(scene: Scene, table: TimeTable | undefined): string[] {
	const stops = stopsOf(scene);
	const values = table?.series[0]?.values ?? [];
	const ds = of(scene, "line", "path").map((path) => path.d);
	const whole = (table?.x.buckets ?? []).flatMap((bucket, i) => {
		const value = settled(values[i] ?? null);
		return value === null || !wholeAt(table, i) ? [] : [{ key: bucket.label, value }];
	});
	const data = stops.length === 0 && ds.length === 0 ? [] : whole;
	const items = stops.flatMap((stop) => stop.items.map((item) => ({ key: stop.key, item })));
	const dots = flat(scene.nodes).flatMap((n) =>
		n.kind === "circle" ? [{ x: n.cx, y: n.cy }] : [],
	);
	return [
		...offScale(
			items.map(({ key, item }) => ({ key, at: -item.y })),
			data,
			{
				span: reach(
					whole.map((d) => d.value),
					{ zero: false },
				),
			},
		),
		...offPaths(
			items.map(({ item }) => item),
			{ ds, dots },
		).map((p) => `no line through ${String(p.x)}, ${String(p.y)}`),
		// A course runs straight from value to value: no point of it is anywhere else.
		...strays(
			ds,
			items.map(({ item }) => item),
			"straight",
		).map((p) => `the course strays to ${String(p.x)}, ${String(p.y)}`),
	];
}
