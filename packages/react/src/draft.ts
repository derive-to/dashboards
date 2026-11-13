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

/**
 * Runs one draft request at a time and keeps its failure to show. A refusal because the draft
 * moved on (another tab of the same person) reloads it. Resolves to whether the request worked.
 */
function useRun(dashboardId: string, setDraft: (draft: DraftResponse) => void) {
	const { client, messages } = useDashboards();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const run = async (work: () => Promise<void>): Promise<boolean> => {
		setBusy(true);
		setError(undefined);
		try {
			await work();
			return true;
		} catch (failure) {
			if (failure instanceof DashboardsError && failure.code === "DRAFT_CONFLICT")
				setDraft(await client.startDraft(dashboardId));
			setError(failureText(failure, messages));
			return false;
		} finally {
			setBusy(false);
		}
	};
	return { busy, error, run };
}

/** A removed widget, kept so the editor can put it back where it was. */
type Removed = { title: string; restore: CommandBody };

/** Removing a widget, and putting the last one removed back on its tab, in its place. */
function useRemoval(
	draft: DraftResponse | undefined,
	apply: (bodies: readonly CommandBody[]) => Promise<boolean>,
) {
	const [removed, setRemoved] = useState<Removed>();
	const remove = async (widgetId: string) => {
		const doc = draft?.doc;
		const widget = doc?.widgets[widgetId];
		const tab = doc?.tabs.find((t) => t.layout.some((item) => item.widget === widgetId));
		const place = tab?.layout.find((item) => item.widget === widgetId);
		if (widget === undefined || tab === undefined || place === undefined) return;
		const { widget: _id, ...at } = place;
		const restore: CommandBody = { type: "widget.add", tab: tab.id, id: widgetId, widget, at };
		if (await apply([{ type: "widget.remove", id: widgetId }]))
			setRemoved({ title: widget.title, restore });
	};
	const undo = async () => {
		if (removed !== undefined && (await apply([removed.restore]))) setRemoved(undefined);
	};
	// A closed draft has nothing to undo.
	return { removed: draft === undefined ? undefined : removed, remove, undo };
}

/**
 * The viewer's draft of one dashboard: start it, apply edits, publish or discard. Edits apply
 * against the draft's revision; if the draft moved on, it is reloaded and the edit is
 * reported, never silently applied to a different draft. Removing a widget can be undone.
 */
/** How a draft closed: published (with the new version), or discarded (and whether the dashboard went with it). */
export type DraftClosed =
	| { published: PublishResponse; removed: false }
	| { published?: undefined; removed: boolean };

export function useDraft(dashboardId: string, onClosed: (closed: DraftClosed) => void) {
	const { client } = useDashboards();
	const [draft, setDraft] = useState<DraftResponse>();
	const { busy, error, run } = useRun(dashboardId, setDraft);
	const close = (closed: DraftClosed) => {
		setDraft(undefined);
		onClosed(closed);
	};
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
	return {
		draft,
		busy,
		error,
		apply,
		start: () =>
			run(async () => {
				setDraft(await client.startDraft(dashboardId));
			}),
		...useRemoval(draft, apply),
		/** The request id names this draft at this revision, so a retried publish makes one version. */
		publish: () =>
			run(async () => {
				if (draft === undefined) return;
				const published = await client.publishDraft({
					dashboardId,
					expectedRevision: draft.revision,
					requestId: `${draft.authorId}:${String(draft.generation)}:${String(draft.revision)}`,
				});
				close({ published, removed: false });
			}),
		discard: () =>
			run(async () => {
				if (draft === undefined) return;
				const { removed } = await client.discardDraft({
					dashboardId,
					expectedRevision: draft.revision,
				});
				close({ removed });
			}),
	};
}

export type DraftEditor = ReturnType<typeof useDraft>;
