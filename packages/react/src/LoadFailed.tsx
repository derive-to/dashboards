import { useEffect } from "react";
import { useDashboards } from "./context";
import { forSetup, mayPass, setupWords, tellSetup } from "./failure-words";
import type { Messages } from "./messages";

// A dashboard that could not be read, said to the person looking at it in words they can act
// on (`failure-words.ts` has the rule).

type Failure = { status: number; code: string; message: string };

/** Tells setup advice where its reader looks, the console, and says whether there was any. */
function useSetupAdvice(failure: Failure | undefined) {
	const advice = failure !== undefined && forSetup(failure) ? failure.message : undefined;
	useEffect(() => {
		if (advice !== undefined) tellSetup(advice);
	}, [advice]);
	return advice !== undefined;
}

/**
 * What follows "This dashboard could not be loaded.": why, in the handler's own words, for a
 * refusal that will not pass on a retry (403, 400); a way to sign in again where something in
 * front of the handler turned the viewer away; that the page is not set up where nothing is
 * mounted at the path; else nothing, and the page offers to try again.
 */
function reasonOf(
	failure: Failure | undefined,
	setup: boolean,
	messages: Messages,
): string | undefined {
	if (failure === undefined || mayPass(failure)) return undefined;
	return setup ? setupWords(failure, messages) : `${failure.message} (${failure.code})`;
}

/** The dashboard could not be read and there is nothing to show: say so, and why or offer to try again. */
export function LoadFailed({
	onRetry,
	failure,
}: {
	onRetry: () => void;
	failure: Failure | undefined;
}) {
	const { messages } = useDashboards();
	const reason = reasonOf(failure, useSetupAdvice(failure), messages);
	return (
		<div className="dd-tile-error" role="alert">
			{messages.dashboardFailed}{" "}
			{reason === undefined ? (
				<button type="button" className="dd-button dd-quiet" onClick={onRetry}>
					{messages.drillRetry}
				</button>
			) : (
				<span className="dd-tile-note">{reason}</span>
			)}
		</div>
	);
}
