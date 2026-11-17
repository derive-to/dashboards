// How a funnel's people flow from step to step, as numbers before any of it is drawn: what each
// step is read against (the step before it and the first), and which step loses the most. A step
// with no value breaks the chain: nothing is worked out across it, so no rate is ever a guess.
// The words a funnel says of itself are made here too, from the same numbers as the picture.

export type FunnelFlow = {
	/** Each step's previous value, null for the first and next to a step with none. */
	before: readonly (number | null)[];
	/** Each step's value as a share of the first step's. */
	share: readonly (number | null)[];
	/** Each step's value as a share of the step before's: the share that went on. */
	rate: readonly (number | null)[];
	/** The step whose rate is lowest, when at least two rates are known. */
	leak: number | null;
};

/** A share of a whole, null when either is missing or the whole is not above zero. */
const ratio = (part: number | null, whole: number | null | undefined) =>
	part === null || whole === null || whole === undefined || whole <= 0 ? null : part / whole;

/** The flow through steps given as values in order. */
export function flowOf(values: readonly (number | null)[]): FunnelFlow {
	const first = values[0] ?? null;
	const before = values.map((_v, i) => (i === 0 ? null : (values[i - 1] ?? null)));
	const rate = values.map((v, i) => ratio(v, before[i]));
	const known = rate.flatMap((r, i) => (r === null ? [] : [{ r, i }]));
	// The first of equal rates is the one marked, so the same data always marks the same step.
	const lowest = known.reduce<{ r: number; i: number } | null>(
		(best, next) => (best === null || next.r < best.r ? next : best),
		null,
	);
	return {
		before,
		share: values.map((v) => ratio(v, first)),
		rate,
		leak: known.length >= 2 && lowest !== null ? lowest.i : null,
	};
}

/** A share as a percent in the reader's locale: whole above a tenth, one decimal below. */
export function percentOf(share: number, locale: string | undefined): string {
	const digits = Math.abs(share) < 0.1 ? 1 : 0;
	return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: digits }).format(
		share,
	);
}

/** "8% of Visited pricing reached Paid", or why that is not known. */
function reachOf(labels: readonly string[], flow: FunnelFlow, locale: string | undefined): string {
	const first = labels[0];
	const last = labels.at(-1);
	const overall = flow.share.at(-1) ?? null;
	if (first === undefined || last === undefined || labels.length < 2) return "";
	if (overall === null)
		return " The first or the last step has no value, so overall conversion is not known.";
	return ` ${percentOf(overall, locale)} of ${first} reached ${last}.`;
}

/** "The largest drop is from Started trial to Added a teammate: 23% continue." */
function dropOf(labels: readonly string[], flow: FunnelFlow, locale: string | undefined): string {
	if (flow.leak === null) return "";
	const rate = flow.rate[flow.leak] ?? null;
	const from = labels[flow.leak - 1];
	const to = labels[flow.leak];
	if (rate === null || from === undefined || to === undefined) return "";
	return ` The largest drop is from ${from} to ${to}: ${percentOf(rate, locale)} continue.`;
}

/**
 * The funnel in words: how many steps (and how many are drawn, when not all are), how many of
 * the first reached the last, and the leak. The words speak of every step, drawn or not. They
 * are English for now; the words drawn on the chart come from the host's `Words`.
 */
export function describeFunnel(
	labels: readonly string[],
	flow: FunnelFlow,
	at: { what: string; locale: string | undefined; shown: number },
): string {
	const all = String(labels.length);
	const shown = at.shown < labels.length ? `, ${String(at.shown)} of ${all} shown` : "";
	const head = `Funnel of ${at.what}, ${all} steps${shown}.`;
	return `${head}${reachOf(labels, flow, at.locale)}${dropOf(labels, flow, at.locale)}`;
}
