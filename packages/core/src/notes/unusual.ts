// Which points of a series over time stand out from the rest: a pure rule on the values a chart
// already holds, so marking them costs no query. A value stands out when it is far from the
// series' middle, measured in the series' own spread (the median absolute deviation): a robust
// rule, so one spike does not hide another by widening the spread it is measured in.

/** A point that stands out: its place in the series and how far out it is, in spreads. */
export type Unusual = { index: number; score: number; direction: "up" | "down" };

export type UnusualOptions = {
	/** How many spreads from the middle a value must be. Default 3.5. */
	threshold?: number;
	/** The most points marked, the furthest out first. Default 3. */
	most?: number;
	/** The fewest values a series needs before any is called unusual. Default 7. */
	fewest?: number;
};

const median = (sorted: readonly number[]): number => {
	const mid = Math.floor(sorted.length / 2);
	const upper = sorted[mid] ?? 0;
	return sorted.length % 2 === 0 ? ((sorted[mid - 1] ?? upper) + upper) / 2 : upper;
};

/** The scale of a median absolute deviation that matches a standard deviation on normal data. */
const MAD_SCALE = 1.4826;

/**
 * The points of `values` that stand out, the furthest out first. A missing value is never one
 * and is not counted. A series of fewer than `fewest` values, or with no spread at all, has none.
 */
export function unusualPoints(
	values: readonly (number | null)[],
	options: UnusualOptions = {},
): Unusual[] {
	const { threshold = 3.5, most = 3, fewest = 7 } = options;
	const present = values.flatMap((v, index) =>
		v === null || !Number.isFinite(v) ? [] : [{ v, index }],
	);
	if (present.length < fewest || most <= 0) return [];
	const middle = median(present.map((p) => p.v).toSorted((a, b) => a - b));
	const spread =
		median(present.map((p) => Math.abs(p.v - middle)).toSorted((a, b) => a - b)) * MAD_SCALE;
	if (spread === 0) return [];
	return present
		.map(({ v, index }): Unusual => {
			const direction = v >= middle ? "up" : "down";
			return { index, score: Math.abs(v - middle) / spread, direction };
		})
		.filter((u) => u.score >= threshold)
		.toSorted((a, b) => b.score - a.score || a.index - b.index)
		.slice(0, most);
}
