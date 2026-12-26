/**
 * Several streams read as one: each line as it comes, whichever stream it is from, until all of
 * them end. One that throws ends the rest, and so does a reader that stops.
 */
export async function* together<T>(streams: readonly AsyncGenerator<T>[]): AsyncGenerator<T> {
	const next = async (from: AsyncGenerator<T>) => ({ from, came: await from.next() });
	const due = new Map(streams.map((stream) => [stream, next(stream)]));
	try {
		while (due.size > 0) {
			// oxlint-disable-next-line no-await-in-loop -- whichever line comes next
			const { from, came } = await Promise.race(due.values());
			due.delete(from);
			if (came.done === true) continue;
			yield came.value;
			due.set(from, next(from));
		}
	} finally {
		await Promise.all(streams.map((stream) => stream.return(null)));
	}
}
