import { useRef, useState } from "react";
import { useDashboards } from "./context";
import { DashboardsError } from "./errors";
import { failureWords, mayPass } from "./failure-words";

/** An interrupted write may have committed before the response reached the editor. */
export const uncertainWrite = (failure: unknown): boolean =>
	failure instanceof DashboardsError ? mayPass(failure) : failure instanceof Error;

/** Whether a request was given up because no answer came in time (a host's `AbortSignal.timeout`). */
export const timedOut = (failure: unknown): boolean =>
	failure instanceof Error && failure.name === "TimeoutError";

/** Keep the original action, including its request ID and inputs, until the answer is known. */
export function useWriteRetry() {
	const { messages } = useDashboards();
	const [state, setState] = useState<{ busy: boolean; error?: string; retry?: true }>({
		busy: false,
	});
	const pending = useRef<(() => Promise<void>) | undefined>(undefined);
	const active = useRef(false);
	const send = async (work: () => Promise<void>) => {
		if (active.current) return;
		active.current = true;
		setState({ busy: true });
		try {
			await work();
			pending.current = undefined;
			setState({ busy: false });
		} catch (failure) {
			pending.current = uncertainWrite(failure) ? work : undefined;
			setState({
				busy: false,
				error:
					pending.current !== undefined && !(failure instanceof DashboardsError)
						? messages.unreachable
						: failureWords(failure, messages),
				...(pending.current === undefined ? {} : { retry: true }),
			});
		} finally {
			active.current = false;
		}
	};
	return {
		...state,
		start: (work: () => Promise<void>) => {
			if (pending.current === undefined) void send(work);
		},
		retryWrite: () => {
			if (pending.current !== undefined) void send(pending.current);
		},
	};
}
