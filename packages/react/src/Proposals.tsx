import type { DraftResponse } from "@derive-dashboards/core";
import { useState } from "react";
import useSWR from "swr";
import { useDashboards } from "./context";

/**
 * An agent's proposal for this dashboard, waiting for the person it acts for: who proposes how
 * many changes, Review (which makes it the person's own draft and opens the review) and
 * Decline. Violet, so it is never mistaken for the person's own draft.
 */
/** The first proposal waiting on this dashboard, and acting on it one request at a time. */
function useProposal(dashboardId: string, enabled: boolean) {
	const { client } = useDashboards();
	const list = useSWR(enabled ? ["dd-proposals", dashboardId] : null, () =>
		client.proposals({ dashboardId }),
	);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const act = async (work: () => Promise<void>) => {
		setBusy(true);
		setError(undefined);
		try {
			await work();
			await list.mutate();
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : String(failure));
		} finally {
			setBusy(false);
		}
	};
	return { proposal: list.data?.proposals[0], busy, error, act };
}

export function ProposalBar(props: {
	dashboardId: string;
	enabled: boolean;
	onAdopted: (draft: DraftResponse) => void;
}) {
	const { client, messages, authorName } = useDashboards();
	const { proposal, busy, error, act } = useProposal(props.dashboardId, props.enabled);
	if (proposal === undefined) return null;
	const agentId = proposal.agent.id;
	const body = { dashboardId: props.dashboardId, agentId };
	// Adopt exactly the proposal shown: if the agent changed it since, the server says so.
	const adopt = { ...body, revision: proposal.revision };
	return (
		<div className="dd-proposal-bar" role="status">
			<span>
				{messages.proposes(authorName?.(proposal.agent) ?? agentId, proposal.changes.length)}
			</span>
			{error === undefined ? null : (
				<span className="dd-draft-error" role="alert">
					{error}
				</span>
			)}
			<button
				type="button"
				className="dd-button dd-quiet"
				disabled={busy}
				onClick={() => void act(async () => void (await client.declineProposal(body)))}
			>
				{messages.decline}
			</button>
			<button
				type="button"
				className="dd-button dd-primary"
				disabled={busy}
				onClick={() =>
					void act(async () => {
						props.onAdopted(await client.adoptProposal(adopt));
					})
				}
			>
				{messages.reviewProposal}
			</button>
		</div>
	);
}
