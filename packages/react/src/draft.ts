import type { CommandBody, DraftResponse } from "@derive-dashboards/core";
import { useState } from "react";
import { DashboardsError } from "./client";
import { useDashboards } from "./context";

/** Runs one draft request at a time, keeping its failure to show; a conflict reloads the draft. */
function useRun(dashboardId: string, setDraft: (draft: DraftResponse) => void) {
	const { client } = useDashboards();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const run = async (work: () => Promise<void>) => {
		setBusy(true);
		setError(undefined);
		try {
			await work();
		} catch (failure) {
			if (failure instanceof DashboardsError && failure.code === "DRAFT_CONFLICT")
				setDraft(await client.startDraft(dashboardId));
			setError(failure instanceof Error ? failure.message : String(failure));
		} finally {
			setBusy(false);
		}
	};
	return { busy, error, run };
}

/**
 * The viewer's draft of one dashboard: start it, apply edits, publish or discard. Edits apply
 * against the draft's revision; if the draft moved on (another tab of the same person), it is
 * reloaded and the edit is reported, never silently applied to a different draft.
 */
export function useDraft(dashboardId: string, onClosed: () => void) {
	const { client } = useDashboards();
	const [draft, setDraft] = useState<DraftResponse>();
	const { busy, error, run } = useRun(dashboardId, setDraft);

	const start = () =>
		run(async () => {
			setDraft(await client.startDraft(dashboardId));
		});

	const apply = (bodies: readonly CommandBody[]) =>
		run(async () => {
			if (draft === undefined) return;
			const commands = bodies.map((body) => ({ ...body, commandId: crypto.randomUUID() }));
			const applied = await client.applyDraft({
				dashboardId,
				baseRevision: draft.revision,
				commands,
			});
			setDraft(applied.draft);
		});

	/** The request id names this draft at this revision, so a retried publish makes one version. */
	const publish = () =>
		run(async () => {
			if (draft === undefined) return;
			await client.publishDraft({
				dashboardId,
				expectedRevision: draft.revision,
				requestId: `${draft.authorId}:${String(draft.generation)}:${String(draft.revision)}`,
			});
			setDraft(undefined);
			onClosed();
		});

	const discard = () =>
		run(async () => {
			if (draft === undefined) return;
			await client.discardDraft({ dashboardId, expectedRevision: draft.revision });
			setDraft(undefined);
			onClosed();
		});

	return { draft, busy, error, start, apply, publish, discard };
}

export type DraftEditor = ReturnType<typeof useDraft>;
