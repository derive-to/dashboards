import { fromJanuary, revenue } from "../laws/every-kind-cases";
import { flat, of } from "../laws/scene";
import { measure, type Part, type Scene, type TimeTable } from "../src/index";

// What the example tests share: a small table over time, and ways to pick marks out of a scene.
// The room, the measure and the series are the laws' own (`laws/every-kind-cases.ts`), and marks
// of one part are picked the way the laws pick them, so each is written once.

export { env, sized } from "../laws/every-kind-cases";
export {
	apart,
	inSortOrder,
	of,
	overlappingTexts,
	stopsOf,
	strengthIn,
	texts,
} from "../laws/scene";

export const usd = revenue;
const rate = measure("Churn", { percent: true, better: "down" });

type How = {
	running?: boolean;
	late?: boolean;
	rate?: boolean;
	grain?: "day" | "month";
	skip?: readonly number[];
};

/**
 * Series over months (or days) from January 2026, one row of values each; `skip` leaves buckets
 * out, `late` starts the data part of the way into the first bucket, `running` stops it part of
 * the way through the last.
 */
export function table(values: readonly (readonly (number | null)[])[], how: How = {}): TimeTable {
	const given = fromJanuary(values, {
		grain: how.grain ?? "month",
		running: how.running === true,
		late: how.late === true,
		measure: how.rate === true ? rate : usd,
	});
	const keep = (i: number) => !(how.skip ?? []).includes(i);
	return {
		x: { ...given.x, buckets: given.x.buckets.filter((_b, i) => keep(i)) },
		series: given.series.map((s) => ({ ...s, values: s.values.filter((_v, at) => keep(at)) })),
	};
}

/** The table with its series named anew, in order; a series past the names keeps its own. */
export const renamed = (given: TimeTable, labels: readonly string[]): TimeTable => ({
	...given,
	series: given.series.map((s, i) => ({ ...s, label: labels[i] ?? s.label })),
});

/** How many marks of a part a scene holds, of any kind. */
export const count = (scene: Scene, part: Part) =>
	flat(scene.nodes).filter((n) => n.part === part).length;

/** The runs a part's first text is set in: its words, each with its own colour and weight. */
export const textRuns = (scene: Scene, part: Part) => first(of(scene, part, "text")).runs ?? [];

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

/** A seeded stream of numbers from 0 to 1, the same on every run. */
export function stream(seed: number): () => number {
	let s = seed;
	return () => {
		s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
		return s / 2_147_483_648;
	};
}
