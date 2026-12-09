import type { RunOptions } from "@derive-to/dashboards-core";
import { HttpError } from "./http";

export const pastDeadline = () =>
	new HttpError(504, "QUERY_TIMEOUT", "The query ran past its deadline.");

/** The longest wait a timer holds: past it, `setTimeout` fires at once instead. */
const LONGEST_WAIT = 2_147_483_647;

/**
 * Fires `fire` at `deadline`, and gives what stops it. No timer when there is no deadline to
 * speak of (`Infinity` or `NaN`); one further away than a timer can wait (about 24.8 days) waits
 * in steps, so it is still kept.
 */
export function atDeadline(deadline: number, fire: () => void): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const arm = (): void => {
		const left = deadline - Date.now();
		if (!Number.isFinite(left)) return;
		timer = setTimeout(
			() => {
				if (Date.now() >= deadline) fire();
				else arm();
			},
			Math.min(Math.max(0, left), LONGEST_WAIT),
		);
	};
	arm();
	return () => {
		clearTimeout(timer);
	};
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
	let stopTimer: (() => void) | undefined;
	let onAbort: (() => void) | undefined;
	const stop = new Promise<never>((_, reject) => {
		stopTimer = atDeadline(options.deadline, () => {
			reject(pastDeadline());
		});
		onAbort = () => {
			reject(abortReason(options.signal));
		};
		options.signal.addEventListener("abort", onAbort, { once: true });
		// A host that aborted while it started the work did so before anyone listened.
		if (options.signal.aborted) onAbort();
	});
	try {
		// The stop first: a host that aborted while it started the work and answered at once is stopped.
		return await Promise.race([stop, work]);
	} finally {
		stopTimer?.();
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
