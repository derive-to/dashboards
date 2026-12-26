/** The tiles of a request's second part that start together: few, and near enough to share a read. */
const TOGETHER = 3;

/** Where a stream in two parts stands: its jobs in order, the first `first` of them the first part. */
export type Stage = {
	first: number;
	jobs: number;
	/** The most jobs at once (`query.concurrency`). */
	width: number;
	/** How many have started, and how many of those have still to answer. */
	started: number;
	running: number;
};

/**
 * How many of a stream's jobs start now, next in order. The first part (what a person looks at)
 * takes every place there is until all of it has started. The second then goes a few at a time,
 * once one of the first has answered and there is room for them: so it never holds up a tile on
 * screen, and one slow tile on screen does not hold up the rest.
 */
export function startNow({ first, jobs, width, started, running }: Stage): number {
	if (started < first) return Math.max(0, Math.min(first - started, width - running));
	const group = Math.min(TOGETHER, width, jobs - started);
	const answered = started - running;
	return (first === 0 || answered > 0) && running + group <= width ? group : 0;
}
