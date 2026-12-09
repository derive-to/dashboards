import type { RunOptions } from "@derive-to/dashboards-core";
import { HttpError } from "./http";

export const pastDeadline = () =>
	new HttpError(504, "QUERY_TIMEOUT", "The query ran past its deadline.");

/** The longest wait a timer holds: past it, `setTimeout` fires at once instead. */
const LONGEST_WAIT = 2_147_483_647;

/**
 * A timer that fires at `deadline`, or none when there is no deadline to speak of: `Infinity`,
 * `NaN`, or one further away than any timer can wait (about 24.8 days), which is not enforced.
 */
export function atDeadline(
	deadline: number,
	fire: () => void,
): ReturnType<typeof setTimeout> | undefined {
	const left = deadline - Date.now();
	return left <= LONGEST_WAIT ? setTimeout(fire, Math.max(0, left)) : undefined;
}

/** Why a request's reads stopped, always as an Error: a reason that is not one is its cause. */
export function abortReason(signal: AbortSignal): Error {
	const reason: unknown = signal.reason;
	return reason instanceof Error
		? reason
		: new Error("The request was aborted.", { cause: reason });
}

/** Work's result, or QUERY_TIMEOUT at the deadline and the abort's reason on abort. */
export async function bounded<T>(
	work: Promise<T>,
	options: Pick<RunOptions, "signal" | "deadline">,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let onAbort: (() => void) | undefined;
	const stop = new Promise<never>((_, reject) => {
		timer = atDeadline(options.deadline, () => {
			reject(pastDeadline());
		});
		onAbort = () => {
			reject(abortReason(options.signal));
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
	if (options.signal.aborted) throw abortReason(options.signal);
	if (Date.now() >= options.deadline) throw pastDeadline();
	return bounded(work(), options);
}
