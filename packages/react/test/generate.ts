// Generated inputs for the laws: a small seeded generator, so every run checks the same cases
// and a failure names one that can be run again.

/** A seeded generator of numbers in [0, 1) (mulberry32). */
export function seeded(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** A whole number from 0 up to, not including, `n`. */
const below = (random: () => number, n: number) => Math.floor(random() * n);

/** Decimal text as Postgres writes `numeric`: a sign, up to 30 whole digits, up to 6 places. */
export function decimalText(random: () => number): string {
	const digits = (n: number) => Array.from({ length: n }, () => String(below(random, 10))).join("");
	const whole = digits(1 + below(random, 30)).replace(/^0+(?=\d)/u, "");
	const places = below(random, 7);
	const sign = random() < 0.4 ? "-" : "";
	return `${sign}${whole}${places === 0 ? "" : `.${digits(places)}`}`;
}
