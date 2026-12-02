import { type CustomSource, canonical, type HostRows } from "@derive-to/dashboards-core";
import { boundedCall } from "./bounded";
import { HttpError } from "./http";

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

export function sharedReads() {
	const connections = new Map<CustomSource, Map<number, CustomSource>>();
	let entries = 0;
	let bytes = 0;
	const forSource = (source: CustomSource, maxRows: number): CustomSource => {
		const byLimit = connections.get(source) ?? new Map<number, CustomSource>();
		const wrapped = byLimit.get(maxRows);
		if (wrapped !== undefined) return wrapped;
		const reads = new Map<string, { result: Promise<HostRows>; deadline: number }>();
		const result: CustomSource = {
			...source,
			answer(request, context) {
				const key = canonical(request);
				const pending = reads.get(key);
				if (pending !== undefined) {
					if (pending.deadline >= context.deadline) return pending.result;
					// A later tile keeps its own budget if the earlier read expires.
					return pending.result.catch((error: unknown) => {
						if (!(error instanceof HttpError) || error.code !== "QUERY_TIMEOUT") throw error;
						return boundedCall(context, () => source.answer(request, context));
					});
				}
				if (entries >= MOST_READS || bytes + key.length * 2 > MOST_BYTES)
					return source.answer(request, context);
				bytes += key.length * 2;
				entries++;
				const forget = () => {
					reads.delete(key);
					bytes -= key.length * 2;
					entries--;
				};
				// Each caller bounds its own wait. Keep the actual read available to later callers.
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
				reads.set(key, { result: work, deadline: context.deadline });
				return work;
			},
		};
		byLimit.set(maxRows, result);
		connections.set(source, byLimit);
		return result;
	};
	return { forSource };
}

export type SharedReads = ReturnType<typeof sharedReads>;
