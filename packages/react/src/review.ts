import type { Preview } from "@derive-to/dashboards-core";
import { useState } from "react";
import { DashboardsError } from "./client";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { failureWords } from "./failure-words";

/** Why the review is showing a fresh result: someone published while the person was reviewing. */
export type Moved = { from: number; to: number };

/** The preview of what publishing would do, loaded on request, with its failure kept to show. */
function usePreview(dashboardId: string) {
	const { client, messages } = useDashboards();
	const [preview, setPreview] = useState<Preview>();
	const [loading, setLoading] = useState(false);
	const [failed, setFailed] = useState<string>();
	const load = async (): Promise<Preview | null> => {
		setLoading(true);
		setFailed(undefined);
		try {
			const next = await client.previewDraft(dashboardId);
			setPreview(next);
			return next;
		} catch (failure) {
			// fetch itself failed (offline): plain words, never the browser's own. Any other
			// failure by the one rule for the page: setup advice goes to the console.
			setFailed(
				failure instanceof TypeError ? messages.unreachable : failureWords(failure, messages),
			);
			return null;
		} finally {
			setLoading(false);
		}
	};
	return { preview, setPreview, loading, failed, load };
}

/**
 * The preview to show: once a decision has moved the draft onto the version the review was
 * over, that version's news and the changes both made still show, until the review closes.
 */
type Over = { preview: Preview; dropped: readonly string[] };

function overThen(loaded: Preview | undefined, over: Over | undefined): Preview | undefined {
	if (loaded === undefined || over === undefined || loaded.head !== over.preview.head)
		return loaded;
	const overlaps = over.preview.overlaps.filter((o) => !over.dropped.includes(o.commandId));
	if (loaded.head !== loaded.base) return { ...loaded, overlaps };
	const { base, since, publishedBy } = over.preview;
	return {
		...loaded,
		base,
		since,
		overlaps,
		...(publishedBy === undefined ? {} : { publishedBy }),
	};
}

/**
 * The review of a draft before it goes live, for the review panel or a host's own: what
 * publishing would change, what others published since the draft started, and each change
 * that no longer applies or changes a widget someone also changed. `drop` and `putBack` decide those; `publish` sends the version the
 * review was on top of, so nothing goes live that was not shown. If another version came in
 * the meantime, the review refreshes in place instead of publishing (`moved` says so).
 */
export function useReview(dashboardId: string, edit: DraftEditor) {
	const { client } = useDashboards();
	const { preview: loaded, setPreview, loading, failed, load } = usePreview(dashboardId);
	const [moved, setMoved] = useState<Moved>();
	const [over, setOver] = useState<Over>();
	// Who published and what, and the changes both made, as the review first showed them over
	// that version: deciding one change moves the draft onto it, and the rest stay in view.
	if (loaded !== undefined && loaded.head !== loaded.base && over?.preview !== loaded)
		setOver({ preview: loaded, dropped: [] });
	const preview = overThen(loaded, over);
	const decide = async (decision: { drop?: string[]; restore?: string[] }) => {
		if (preview === undefined) return;
		const ok = await edit.run(async () => {
			const draft = edit.current();
			if (draft === undefined) return;
			const rebased = await client.rebaseDraft({
				dashboardId,
				expectedRevision: draft.revision,
				head: preview.head,
				...decision,
			});
			edit.replace(rebased);
		});
		if (!ok) return;
		if (over !== undefined)
			setOver({ ...over, dropped: [...over.dropped, ...(decision.drop ?? [])] });
		await load();
	};
	const publish = async () => {
		if (preview === undefined) return;
		const done = await edit.publish(preview);
		const refusal = !done.ok && done.failure instanceof DashboardsError ? done.failure : null;
		if (refusal?.code !== "HEAD_MOVED") return;
		const fresh = await load();
		if (fresh !== null) setMoved({ from: preview.head, to: fresh.head });
	};
	return {
		preview,
		moved,
		loading,
		error: failed ?? edit.error,
		open: load,
		close: () => {
			setPreview(undefined);
			setMoved(undefined);
		},
		drop: (...commandIds: string[]) => decide({ drop: commandIds }),
		putBack: (widgetId: string) => decide({ restore: [widgetId] }),
		publish,
	};
}

export type Review = ReturnType<typeof useReview>;
