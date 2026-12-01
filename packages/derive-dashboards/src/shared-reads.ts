import { type CustomSource, canonical, type HostRows } from "@derive-to/dashboards-core";

// Bounds apply to a single request. Size is estimated from the result's primitive wire cells.
const MOST_READS = 128;
const MOST_BYTES = 1024 * 1024;

function sizeOf(rows: HostRows): number {
	let bytes = 0;
	for (const row of rows) {
		bytes += 32;
		for (const cell of row) bytes += typeof cell === "string" ? cell.length * 2 + 16 : 32;
		if (bytes > MOST_BYTES) break;
	}
	return bytes;
}

export function sharedReads(deadline: number) {
	const connections = new Map<CustomSource, Map<number, CustomSource>>();
	let entries = 0;
	let bytes = 0;
	const forSource = (source: CustomSource, maxRows: number): CustomSource => {
		const byLimit = connections.get(source) ?? new Map<number, CustomSource>();
		const wrapped = byLimit.get(maxRows);
		if (wrapped !== undefined) return wrapped;
		const reads = new Map<string, Promise<HostRows>>();
		const result: CustomSource = {
			...source,
			answer(request, context) {
				const key = canonical(request);
				const pending = reads.get(key);
				if (pending !== undefined) return pending;
				if (entries >= MOST_READS || bytes + key.length * 2 > MOST_BYTES)
					return source.answer(request, context);
				bytes += key.length * 2;
				entries++;
				const forget = () => {
					reads.delete(key);
					bytes -= key.length * 2;
					entries--;
				};
				const work = Promise.resolve()
					.then(() => source.answer(request, context))
					.then(
						(rows) => {
							const size = sizeOf(rows);
							if (bytes + size <= MOST_BYTES) bytes += size;
							else forget();
							return rows;
						},
						(error: unknown) => {
							forget();
							throw error;
						},
					);
				reads.set(key, work);
				return work;
			},
		};
		byLimit.set(maxRows, result);
		connections.set(source, byLimit);
		return result;
	};
	return { deadline, forSource };
}

export type SharedReads = ReturnType<typeof sharedReads>;
