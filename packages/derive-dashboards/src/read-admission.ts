import { type RunOptions, StartError } from "@derive-to/dashboards-core";
import { pastDeadline } from "./bounded";

type Context = Pick<RunOptions, "signal" | "deadline">;
type Release = () => void;
type Waiter = (release: Release) => void;

export function readAdmission(width: number | undefined) {
	if (width === undefined) return;
	if (!Number.isSafeInteger(width) || width < 1)
		throw new StartError("OPTIONS_INVALID", [
			{ path: ["concurrency"], message: "Set connection concurrency to a positive integer." },
		]);
	let active = 0;
	const waiting = new Set<Waiter>();
	const release = () => {
		const next = waiting.values().next().value;
		if (next === undefined) active--;
		else next(release);
	};
	const acquire = (context: Context): Promise<Release> => {
		context.signal.throwIfAborted();
		if (Date.now() >= context.deadline) throw pastDeadline();
		if (active < width) {
			active++;
			return Promise.resolve(release);
		}
		return new Promise((resolve, reject) => {
			const clean = () => {
				waiting.delete(ready);
				context.signal.removeEventListener("abort", abort);
				clearTimeout(timer);
			};
			const ready: Waiter = (give) => {
				clean();
				resolve(give);
			};
			const abort = () => {
				clean();
				const reason: unknown = context.signal.reason;
				reject(reason instanceof Error ? reason : new Error("The request was aborted."));
			};
			const timer = setTimeout(() => {
				clean();
				reject(pastDeadline());
			}, context.deadline - Date.now());
			waiting.add(ready);
			context.signal.addEventListener("abort", abort, { once: true });
		});
	};
	return async <T>(context: Context, read: () => Promise<T>): Promise<T> => {
		const done = await acquire(context);
		try {
			context.signal.throwIfAborted();
			if (Date.now() >= context.deadline) throw pastDeadline();
			// Keep the permit until the adapter settles, even if the caller has stopped waiting.
			return await read();
		} finally {
			done();
		}
	};
}
