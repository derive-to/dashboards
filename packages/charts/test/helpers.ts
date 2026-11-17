import { buckets } from "../gallery/time";
import {
	type Bucket,
	type Env,
	measure,
	type Scene,
	type SceneNode,
	type TimeTable,
	tableMeasure,
} from "../src/index";

// What the example tests share: a small table over time, and ways to pick marks out of a scene.

export const env: Env = { width: 640, height: 320, measure: tableMeasure, locale: "en-US" };
export const usd = measure("Revenue", { currency: "USD" });
export const rate = measure("Churn", { percent: true, better: "down" });

type How = { running?: boolean; rate?: boolean; grain?: "day" | "month"; skip?: readonly number[] };

/** Series over months (or days) from January 2026, one row of values each; `skip` leaves buckets out. */
export function table(values: readonly (readonly (number | null)[])[], how: How = {}): TimeTable {
	const count = values[0]?.length ?? 0;
	const x = buckets("2026-01-01", {
		grain: how.grain ?? "month",
		count,
		...(how.running === true ? { running: true } : {}),
	});
	const keep = (i: number) => !(how.skip ?? []).includes(i);
	return {
		x: { ...x, buckets: x.buckets.filter((_b, i) => keep(i)) },
		series: values.map((row, i) => ({
			key: `s${String(i)}`,
			label: `Series ${String(i + 1)}`,
			slot: i,
			values: row.filter((_v, at) => keep(at)),
			measure: how.rate === true ? rate : usd,
		})),
	};
}

/** The table with its first bucket marked as covered only from part of the way in. */
export function lateStart(given: TimeTable): TimeTable {
	const [head, ...rest] = given.x.buckets;
	const marked: Bucket[] = head === undefined ? [] : [{ ...head, partial: "start" }, ...rest];
	return { ...given, x: { ...given.x, buckets: marked } };
}

/** Every node of a scene with a part name, groups opened. */
const parts = (nodes: readonly SceneNode[], part: string): SceneNode[] =>
	nodes.flatMap((node) => [
		...(node.part === part ? [node] : []),
		...(node.kind === "group" ? parts(node.children, part) : []),
	]);

/** The parts of a scene that are of one kind of node, typed as it. */
export const of = <K extends SceneNode["kind"]>(scene: Scene, part: string, kind: K) =>
	parts(scene.nodes, part).filter((n): n is Extract<SceneNode, { kind: K }> => n.kind === kind);

/** How many marks of a part a scene holds. */
export const count = (scene: Scene, part: string) => parts(scene.nodes, part).length;

/** The first of a list that must not be empty. */
export function first<T>(list: readonly T[]): T {
	const [one] = list;
	if (one === undefined) throw new Error("Expected at least one.");
	return one;
}

/** The first id a picture's SVG defines. */
export const idOf = (svg: string) => first(/id="([^"]+)"/u.exec(svg)?.slice(1) ?? []);

/** How many times a path's text holds a command. */
export const times = (d: string, command: string) => d.split(command).length - 1;
