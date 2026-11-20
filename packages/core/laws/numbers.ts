import { describe, expect, it } from "vitest";
import { MOST_MOVED } from "../src/format/digits";
import { MINUS } from "../src/index";

// The laws of how the library writes a number, for every writer in it: core's own, the React
// kit's (a cell, a tick, a headline) and the charts' (a measure's text and tick, a share). Each
// kit runs `numberLaws` over its writers, so a writer added to either kit is held to the same
// rule as the rest, and a second rule cannot creep back in beside the first.
//
// 1. Rounding never moves a number that is not zero by more than `MOST_MOVED` (a tenth) of
//    itself, and never writes it as zero.
// 2. A larger number never reads as the smaller one, and two numbers never read further apart,
//    by their ratio, than rounding each by a tenth can make them: 0.0051 is not "0.01" beside
//    0.0049's "0.0049".
// 3. One sign: every negative is written with a true minus (U+2212), never a hyphen.

/** A way the library writes a number, and how to read one back from what it wrote. */
export type NumberLawWriter = {
	name: string;
	write: (value: number) => string;
	read: (text: string) => number;
};

/** A seeded generator of numbers in [0, 1) (mulberry32), so every run checks the same cases. */
function seeded(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const below = (random: () => number, n: number) => Math.floor(random() * n);

/**
 * A float of any size a page shows: a mantissa from 1 to 10 at a power of ten from 10^-9 to
 * 10^15, with a sign, and often one close to a rounding line (0.0049, 0.0051).
 */
function floatOf(random: () => number): number {
	const power = below(random, 25) - 9;
	const mantissa = random() < 0.3 ? 5 + (random() - 0.5) * 0.4 : 1 + random() * 9;
	const sign = random() < 0.3 ? -1 : 1;
	return sign * Number((mantissa * 10 ** power).toPrecision(6));
}

/** A number back from how it is written in en-US: a true minus, groups, a unit or a currency, a short scale, a power of ten. */
export function readBack(text: string): number {
	const scales: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
	const bare = text
		.replaceAll(MINUS, "-")
		.replace(/\b[A-Z]{3}\b/u, "")
		.replaceAll(/[$¥€£,%+\s ]/gu, "");
	const scale = scales[bare.at(-1) ?? ""];
	return scale === undefined ? Number(bare) : Number(bare.slice(0, -1)) * scale;
}

/** A percent read back as the fraction it was written from. */
export const readFraction = (text: string): number => readBack(text) / 100;

/** Pairs of neighbours, the larger first: each value and one within a few percent of it, either side of any rounding line near it. */
function neighbours(of: readonly number[]): [number, number][] {
	const random = seeded(11);
	return of.map((value) => {
		const one = Math.abs(value);
		const other = Number(
			(one * (1 + (random() - 0.5) * 0.1 * (1 + below(random, 3)))).toPrecision(6),
		);
		return one >= other ? [one, other] : [other, one];
	});
}

/** The values every writer is tried on. */
export const LAW_VALUES: readonly number[] = (() => {
	const random = seeded(7);
	return Array.from({ length: 1500 }, () => floatOf(random));
})();

/** Every law of writing a number, over each writer given. */
export function numberLaws(writers: readonly NumberLawWriter[], values = LAW_VALUES): void {
	describe.each(writers)("$name", ({ write, read }) => {
		it("is never moved by rounding by more than a tenth of itself, nor written as zero", () => {
			for (const v of values) {
				const written = read(write(v));
				expect(Math.abs(written - v), `${v} written ${write(v)}`).toBeLessThanOrEqual(
					MOST_MOVED * Math.abs(v) * (1 + 1e-9),
				);
			}
		});

		it("keeps order, and never writes two numbers further apart than they are by more than rounding allows", () => {
			const most = (1 + MOST_MOVED) / (1 - MOST_MOVED);
			for (const [a, b] of neighbours(values)) {
				const [x, y] = [read(write(a)), read(write(b))];
				expect(x, `${a} ${write(a)} vs ${b} ${write(b)}`).toBeGreaterThanOrEqual(y);
				expect(x / y, `${a} ${write(a)} vs ${b} ${write(b)}`).toBeLessThanOrEqual((a / b) * most);
			}
		});

		it("writes every negative with a true minus, never a hyphen", () => {
			for (const v of values.filter((value) => value < 0)) {
				expect(write(v), `${v}`).not.toContain("-");
				expect(write(v), `${v}`).toContain(MINUS);
			}
		});
	});
}

/** The locales the sign law is tried in: each writes its sign in its own place, with its own marks. */
const SIGN_LOCALES = ["en-US", "de-DE", "fr-FR", "sv-SE", "ar-EG", "hi-IN", "ja-JP", "he-IL"];

/** Negatives of every size, from one past a float's grouping to one under a millionth. */
const NEGATIVES = [-0.0049, -1.5, -205.35, -1487340.03, -5e-9, -1e21];

/** Every negative, in every locale, written with a true minus and no hyphen, by each writer a locale makes. */
export function signLaw(
	writersIn: (locale: string) => readonly ((value: number) => string)[],
): void {
	it.each(SIGN_LOCALES)(
		"writes every negative with a true minus in %s, never a hyphen",
		(locale) => {
			for (const [i, write] of writersIn(locale).entries())
				for (const v of NEGATIVES) {
					expect(write(v), `writer ${i}: ${v} in ${locale}`).not.toContain("-");
					expect(write(v), `writer ${i}: ${v} in ${locale}`).toContain(MINUS);
				}
		},
	);
}
