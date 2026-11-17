import type { Bucket, Grain, TimeX } from "../src/index";

// Time buckets for the gallery's sample data: plain UTC calendar steps, named as a semantic
// layer names them (the local date a bucket starts on).

const DAY = 86_400_000;

const label = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The first instant of the bucket `steps` after `start`. */
function step(start: number, grain: Exclude<Grain, "hour">, steps: number): number {
	const date = new Date(start);
	if (grain === "day") return start + steps * DAY;
	if (grain === "week") return start + steps * 7 * DAY;
	const months = { month: 1, quarter: 3, year: 12 }[grain] * steps;
	return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate());
}

/**
 * `count` buckets of a grain from a date (`2025-01-01`). With `running`, the last one's data
 * stops part of the way through it.
 */
export function buckets(
	from: string,
	how: { grain: Exclude<Grain, "hour">; count: number; running?: boolean },
): TimeX {
	const start = Date.parse(`${from}T00:00:00Z`);
	const list = Array.from({ length: how.count }, (_v, i): Bucket => {
		const at = step(start, how.grain, i);
		const last = how.running === true && i === how.count - 1;
		return {
			label: label(at),
			from: at,
			to: step(start, how.grain, i + 1),
			...(last ? { partial: "end" as const } : {}),
		};
	});
	return { kind: "time", grain: how.grain, buckets: list };
}

/** A repeatable stream of numbers from 0 to 1: the gallery draws the same data every time. */
export function stream(seed: number): () => number {
	let state = seed % 2_147_483_647;
	return () => {
		state = (state * 48_271) % 2_147_483_647;
		return state / 2_147_483_647;
	};
}

/** A wandering series: it starts at `from`, grows by `growth` a step, and wobbles by `noise`. */
export function walk(
	count: number,
	how: { from: number; growth: number; noise: number; seed: number },
): number[] {
	const next = stream(how.seed);
	let value = how.from;
	return Array.from({ length: count }, () => {
		value *= 1 + how.growth + (next() - 0.5) * how.noise;
		return Math.round(value);
	});
}
