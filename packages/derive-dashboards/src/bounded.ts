import type { RunOptions } from "@derive-to/dashboards-core";
import { HttpError } from "./http";

export const pastDeadline = () =>
	new HttpError(504, "QUERY_TIMEOUT", "The query ran past its deadline.");

/** Work's result, or QUERY_TIMEOUT at the deadline and the abort's reason on abort. */
export async function bounded<T>(
	work: Promise<T>,
	options: Pick<RunOptions, "signal" | "deadline">,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let onAbort: (() => void) | undefined;
	const stop = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => {
				reject(pastDeadline());
			},
			Math.max(0, options.deadline - Date.now()),
		);
		onAbort = () => {
			const reason: unknown = options.signal.reason;
			reject(reason instanceof Error ? reason : new Error("The request was aborted."));
		};
		options.signal.addEventListener("abort", onAbort, { once: true });
	});
	try {
		return await Promise.race([work, stop]);
	} finally {
		clearTimeout(timer);
		if (onAbort !== undefined) options.signal.removeEventListener("abort", onAbort);
	}
}

/** Starts `work` only when the request is still wanted and inside its deadline, and bounds it. */
export function boundedCall<T>(
	options: Pick<RunOptions, "signal" | "deadline">,
	work: () => Promise<T>,
): Promise<T> {
	options.signal.throwIfAborted();
	if (Date.now() >= options.deadline) throw pastDeadline();
	return bounded(work(), options);
}
