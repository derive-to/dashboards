import { useEffect } from "react";
import { useDashboards } from "./context";
import { type Failure, forSetup, mayPass, setupWords, tellSetup } from "./failure-words";
import type { Messages } from "./messages";

// A dashboard that could not be read, said to the person looking at it in words they can act
// on (`failure-words.ts` has the rule).

/** Tells setup advice where its reader looks, the console, and says whether there was any. */
function useSetupAdvice(failure: Failure | undefined) {
	const advice = failure !== undefined && forSetup(failure) ? failure.message : undefined;
	useEffect(() => {
		if (advice !== undefined) tellSetup(advice);
	}, [advice]);
	return advice !== undefined;
}

/**
 * What follows "This dashboard could not be loaded.", and whether asking again may help. A
 * refusal that will not pass on a retry (403, 400) says why in the handler's own words; where
 * something in front of the handler turned the viewer away, a way to sign in again; where
 * nothing is mounted at the path, that the page is not set up. A failure that may pass offers
 * to try again, and says whether waiting helps: the server is busy, or failed. With nothing
 * known of it (the network), the offer alone.
 */
function reasonOf(
	failure: Failure | undefined,
	setup: boolean,
	messages: Messages,
): { words: string | undefined; retry: boolean } {
	if (failure === undefined || failure.status < 400) return { words: undefined, retry: true };
	if (BUSY.has(failure.status)) return { words: messages.dashboardBusy, retry: true };
	if (mayPass(failure)) return { words: messages.dashboardServerFailed, retry: true };
	const words = setup ? setupWords(failure, messages) : `${failure.message} (${failure.code})`;
	return { words, retry: false };
}

/** Statuses that say to wait and ask again: asked too often, too early, too slowly, or a server not ready. */
const BUSY: ReadonlySet<number> = new Set([408, 425, 429, 503]);

/** The dashboard could not be read and there is nothing to show: say so, and why, and offer to try again where that may help. */
export function LoadFailed({
	onRetry,
	failure,
}: {
	onRetry: () => void;
	failure: Failure | undefined;
}) {
	const { messages } = useDashboards();
	const { words, retry } = reasonOf(failure, useSetupAdvice(failure), messages);
	return (
		<div className="dd-tile-error" role="alert">
			{messages.dashboardFailed}{" "}
			{words === undefined ? null : <span className="dd-tile-note">{words} </span>}
			{retry ? (
				<button type="button" className="dd-button dd-quiet" onClick={onRetry}>
					{messages.drillRetry}
				</button>
			) : null}
		</div>
	);
}
