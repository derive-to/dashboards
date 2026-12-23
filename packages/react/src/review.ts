import type { Preview } from "@derive-to/dashboards-core";
import { useRef, useState } from "react";
import { useChoices } from "./clash-choices";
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
		...(over.preview.clashes === undefined ? {} : { clashes: over.preview.clashes }),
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
	const choices = useChoices(preview?.clashes ?? [], preview?.head);
	// The draft is on the newer version: what was picked is written, and there is no clash left.
	const settled = loaded !== undefined && loaded.head === loaded.base;
	const hasPicks = () => !settled && choices.theirs.length > 0;
	// The draft revision the review last read, so following the draft reads it once: a decision
	// reads the draft it left itself, and the panel's follow then has nothing more to read.
	const readFor = useRef<string | undefined>(undefined);
	const draftVersion = () => {
		const draft = edit.current();
		return draft === undefined
			? undefined
			: `${String(draft.generation)}:${String(draft.revision)}`;
	};
	const read = async () => {
		// What was just typed is part of what is reviewed.
		await edit.flush();
		readFor.current = draftVersion();
		return load();
	};
	const decided = async (
		decision: { drop?: string[]; restore?: string[] },
		shown: Preview,
	): Promise<Preview | null> => {
		const ok = await edit.run(async () => {
			const draft = edit.current();
			if (draft === undefined) return;
			const rebased = await client.rebaseDraft({
				dashboardId,
				expectedRevision: shown.generation === undefined ? draft.revision : shown.revision,
				...(shown.generation === undefined ? {} : { expectedGeneration: shown.generation }),
				head: shown.head,
				...decision,
				...(hasPicks() ? { theirs: choices.theirs } : {}),
			});
			edit.replace(rebased);
		});
		if (!ok) return null;
		if (over !== undefined)
			setOver({ ...over, dropped: [...over.dropped, ...(decision.drop ?? [])] });
		return read();
	};
	// A decision is in flight from the press until the review has read the draft it left: a
	// second one pressed sooner would be made on the review before it, so it is not sent. The
	// ref holds it at once, between presses that come before the page draws again.
	const inFlight = useRef(false);
	const [deciding, setDeciding] = useState(false);
	const decide = async (decision: { drop?: string[]; restore?: string[] }) => {
		if (preview === undefined || inFlight.current) return null;
		inFlight.current = true;
		setDeciding(true);
		try {
			return await decided(decision, preview);
		} finally {
			inFlight.current = false;
			setDeciding(false);
		}
	};
	/** Whether the review shows every edit. One typed since is sent, and reviewed before it is published. */
	const isWhole = async () => {
		if (!(await edit.flush())) return false;
		if (readFor.current === draftVersion()) return true;
		await read();
		return false;
	};
	const publish = async () => {
		if (preview === undefined) return;
		if (!(await isWhole())) return;
		// The picks are written first; what they make is what is published.
		const shown = hasPicks() ? await decide({}) : preview;
		if (shown === null) return;
		const done = await edit.publish(shown);
		const refusal = !done.ok && done.failure instanceof DashboardsError ? done.failure : null;
		if (refusal?.code !== "HEAD_MOVED") return;
		const fresh = await read();
		if (fresh !== null) setMoved({ from: shown.head, to: fresh.head });
	};
	/**
	 * Publishes the draft as it is, without the review on screen: only on the version it was made
	 * from, with every change still applying, so there is nothing in the review to decide.
	 */
	const publishAsIs = async () => {
		const shown = await read();
		if (shown === null || shown.head !== shown.base) return false;
		if (shown.changes.length === 0 || shown.refused.length > 0) return false;
		return (await edit.publish(shown)).ok;
	};
	return {
		preview,
		moved,
		/** Whose value stays, of each one both changed: picked here, written on the next decision or Publish. */
		choices,
		settled,
		/** True while a decision is on its way and the review has not yet read what it left. */
		deciding,
		loading,
		error: failed ?? edit.error,
		open: read,
		/**
		 * Reads the review again for the draft as it is now (after Undo, say), unless it has
		 * already read that revision: once a decision has read the draft it left, not again.
		 */
		follow: async () => {
			if (readFor.current !== draftVersion()) await read();
		},
		close: () => {
			setPreview(undefined);
			setMoved(undefined);
		},
		drop: (...commandIds: string[]) => decide({ drop: commandIds }),
		putBack: (widgetId: string) => decide({ restore: [widgetId] }),
		publish,
		publishAsIs,
	};
}

export type Review = ReturnType<typeof useReview>;
