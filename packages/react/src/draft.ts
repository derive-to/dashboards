import type { CommandBody, DraftResponse, PublishResponse } from "@derive-dashboards/core";
import { useState } from "react";
import { DashboardsError } from "./client";
import { useDashboards } from "./context";
import type { Messages } from "./messages";

/** What to tell the editor when a draft request is refused: the common cases in their words. */
function failureText(failure: unknown, messages: Messages): string {
	if (!(failure instanceof DashboardsError))
		return failure instanceof Error ? failure.message : String(failure);
	if (failure.code === "DRAFT_CONFLICT") return messages.draftChanged;
	if (failure.code === "DRAFT_CLOSED") return messages.draftClosed;
	if (failure.code === "REPLAY_REFUSED") return messages.replayRefused(failure.message);
	return failure.message;
}

/** How a draft request is going: running, or failed with what to tell the editor. */
export type DraftStatus = { busy: boolean; saved: boolean; error?: string };

/** How a draft request ended: it worked, or it failed with the error the server gave. */
export type Attempt = { ok: true } | { ok: false; failure: unknown };

/**
 * Runs one draft request at a time and keeps its failure to show. A refusal because the draft
 * moved on (another tab of the same person) reloads it.
 */
function useRun(dashboardId: string, setDraft: (draft: DraftResponse) => void) {
	const { client, messages } = useDashboards();
	const [status, setStatus] = useState<DraftStatus>({ busy: false, saved: false });
	const attempt = async (work: () => Promise<void>): Promise<Attempt> => {
		setStatus({ busy: true, saved: false });
		try {
			await work();
			setStatus({ busy: false, saved: true });
			return { ok: true };
		} catch (failure) {
			if (failure instanceof DashboardsError && failure.code === "DRAFT_CONFLICT")
				setDraft(await client.startDraft(dashboardId));
			setStatus({ busy: false, saved: false, error: failureText(failure, messages) });
			return { ok: false, failure };
		}
	};
	/** Resolves to whether the request worked. */
	const run = async (work: () => Promise<void>) => (await attempt(work)).ok;
	return { status, attempt, run };
}

/** How a draft closed: published (with the new version), or discarded (and whether the dashboard went with it). */
export type DraftClosed =
	| { published: PublishResponse; removed: false; changes: number }
	| { published?: undefined; removed: boolean };

/**
 * Undo and redo over the whole draft. Undo asks the server to step back the last edit, which
 * hands its commands back; Redo applies them again. A new edit clears what Redo could bring back.
 */
function useSteps(
	dashboardId: string,
	draft: DraftResponse | undefined,
	set: (draft: DraftResponse) => void,
	run: (work: () => Promise<void>) => Promise<boolean>,
) {
	const { client } = useDashboards();
	const [redo, setRedo] = useState<(readonly CommandBody[])[]>([]);
	const [last, setLast] = useState<{ undone: readonly CommandBody[] }>();
	const send = async (bodies: readonly CommandBody[], base: DraftResponse) => {
		const commands = bodies.map((body) => ({ ...body, commandId: crypto.randomUUID() }));
		const applied = await client.applyDraft({ dashboardId, baseRevision: base.revision, commands });
		set(applied.draft);
	};
	return {
		send,
		canRedo: draft !== undefined && redo.length > 0,
		lastUndone: draft === undefined ? undefined : last?.undone,
		forget: () => {
			setRedo([]);
			setLast(undefined);
		},
		undo: () =>
			run(async () => {
				if (draft === undefined || draft.steps === 0) return;
				const back = await client.undoDraft({ dashboardId, expectedRevision: draft.revision });
				set(back.draft);
				setRedo([...redo, back.undone]);
				setLast({ undone: back.undone });
			}),
		redo: () =>
			run(async () => {
				const next = redo.at(-1);
				if (draft === undefined || next === undefined) return;
				await send(next, draft);
				setRedo(redo.slice(0, -1));
				setLast(undefined);
			}),
	};
}

/** Publishing or discarding the draft, which closes it. */
function useClose(
	dashboardId: string,
	draft: DraftResponse | undefined,
	work: {
		attempt: (w: () => Promise<void>) => Promise<Attempt>;
		close: (closed: DraftClosed) => void;
	},
) {
	const { client } = useDashboards();
	return {
		/**
		 * Publishes on top of `head`, the version the review showed. The request id names this
		 * draft at this revision, so a retried publish makes one version.
		 */
		publish: (head: number) =>
			work.attempt(async () => {
				if (draft === undefined) return;
				const published = await client.publishDraft({
					dashboardId,
					expectedRevision: draft.revision,
					requestId: `${draft.authorId}:${String(draft.generation)}:${String(draft.revision)}`,
					head,
				});
				work.close({ published, removed: false, changes: draft.changes.length });
			}),
		discard: async () =>
			(
				await work.attempt(async () => {
					if (draft === undefined) return;
					const { removed } = await client.discardDraft({
						dashboardId,
						expectedRevision: draft.revision,
					});
					work.close({ removed });
				})
			).ok,
	};
}

/**
 * The viewer's draft of one dashboard: start it, apply edits, step back and forward through
 * them, publish on top of the version a review showed, or discard. Edits apply against the
 * draft's revision; if the draft moved on, it is reloaded and the edit is reported, never
 * silently applied to a different draft.
 */
export function useDraft(dashboardId: string, onClosed: (closed: DraftClosed) => void) {
	const { client } = useDashboards();
	const [draft, setDraft] = useState<DraftResponse>();
	const { status, attempt, run } = useRun(dashboardId, setDraft);
	const steps = useSteps(dashboardId, draft, setDraft, run);
	const close = (closed: DraftClosed) => {
		setDraft(undefined);
		steps.forget();
		onClosed(closed);
	};
	const closing = useClose(dashboardId, draft, { attempt, close });
	return {
		...closing,
		draft,
		/** Replaces the draft with one the server returned (after a review decision or an adoption). */
		replace: (next: DraftResponse) => {
			setDraft(next);
			steps.forget();
		},
		/** Runs a draft request of the caller's own, one at a time, its failure shown like any other. */
		run,
		status,
		busy: status.busy,
		error: status.error,
		apply: (bodies: readonly CommandBody[]) =>
			run(async () => {
				if (draft === undefined) return;
				await steps.send(bodies, draft);
				steps.forget();
			}),
		undo: steps.undo,
		redo: steps.redo,
		canUndo: draft !== undefined && draft.steps > 0,
		canRedo: steps.canRedo,
		lastUndone: steps.lastUndone,
		start: () =>
			run(async () => {
				setDraft(await client.startDraft(dashboardId));
			}),
	};
}

export type DraftEditor = ReturnType<typeof useDraft>;
