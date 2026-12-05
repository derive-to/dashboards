import type { CommandBody, DraftResponse, PublishResponse } from "@derive-to/dashboards-core";
import { useRef, useState } from "react";
import { DashboardsError } from "./client";
import { useDashboards } from "./context";
import { failureWords } from "./failure-words";
import { isShifted } from "./marks";
import type { Messages } from "./messages";
import { uncertainWrite } from "./write-retry";

/** What to tell the editor when a draft request is refused: the common cases in their words. */
function failureText(failure: unknown, messages: Messages): string {
	// A connection failure can happen after a write commits.
	if (failure instanceof TypeError) return messages.unreachable;
	if (!(failure instanceof DashboardsError)) return failureWords(failure, messages);
	if (failure.code === "DRAFT_CONFLICT") return messages.draftChanged;
	if (failure.code === "DRAFT_CLOSED") return messages.draftClosed;
	if (failure.code === "REPLAY_REFUSED") return messages.replayRefused(failure.message);
	return failureWords(failure, messages);
}

/** How a draft request is going: running, or failed with what to tell the editor. */
export type DraftStatus = { busy: boolean; saved: boolean; error?: string };

/** How a draft request ended: it worked, or it failed with the error the server gave. */
export type Attempt = { ok: true } | { ok: false; failure: unknown };

/**
 * State that requests read when they run, not when they were asked for: a value for drawing,
 * and `current()` for the request that runs after the one before it finished.
 */
function useLatest<T>(initial: T) {
	const [value, setValue] = useState(initial);
	const ref = useRef(value);
	const set = (next: T) => {
		ref.current = next;
		setValue(() => next);
	};
	return { value, set, current: () => ref.current };
}

/** A failure already shown elsewhere (the status line), so nothing more to do with it here. */
const ignore = (): void => {
	// Intentionally empty.
};

/**
 * Runs draft requests one after another, in the order they were asked for, and keeps the last
 * failure to show. An Undo pressed while a save is on its way runs after it, against the draft
 * the save returned, so quick edits never collide with each other. A refusal because the draft
 * moved on elsewhere (another tab of the same person) reloads it.
 */
function useRun(dashboardId: string, setDraft: (draft: DraftResponse) => void) {
	const { client, messages } = useDashboards();
	const [status, setStatus] = useState<DraftStatus>({ busy: false, saved: false });
	const queue = useRef<Promise<unknown>>(Promise.resolve());
	const pending = useLatest<(() => Promise<void>) | null>(null);
	const perform = async (work: () => Promise<void>): Promise<Attempt> => {
		setStatus({ busy: true, saved: false });
		try {
			await work();
			setStatus({ busy: false, saved: true });
			return { ok: true };
		} catch (failure) {
			const code = failure instanceof DashboardsError ? failure.code : undefined;
			if (code === "DRAFT_CONFLICT") await client.startDraft(dashboardId).then(setDraft, ignore);
			// A newer version during a review is news, not a failure: the review shows it in place.
			setStatus(
				code === "HEAD_MOVED"
					? { busy: false, saved: false }
					: { busy: false, saved: false, error: failureText(failure, messages) },
			);
			return { ok: false, failure };
		}
	};
	const enqueue = (work: () => Promise<Attempt>): Promise<Attempt> => {
		const next = queue.current.then(work);
		// The queue goes on whatever one request does, so a later edit is never stranded.
		queue.current = next.catch(ignore);
		return next;
	};
	const attempt = (work: () => Promise<void>): Promise<Attempt> =>
		enqueue(() =>
			pending.current() === null
				? perform(work)
				: Promise.resolve({ ok: false, failure: undefined }),
		);
	const retain = async (work: () => Promise<void>) => {
		try {
			await work();
			pending.set(null);
		} catch (failure) {
			pending.set(uncertainWrite(failure) ? work : null);
			throw failure;
		}
	};
	const retry = () =>
		enqueue(() => {
			const work = pending.current();
			return work === null
				? Promise.resolve({ ok: false, failure: undefined })
				: perform(() => retain(work));
		});
	/** Resolves to whether the request worked. */
	const run = async (work: () => Promise<void>) => (await attempt(work)).ok;
	return { status, attempt, run, retain, retry, retrying: pending.value !== null };
}

/** How a draft closed: published (with the new version), or discarded or deleted (and whether the dashboard went with it). */
export type DraftClosed =
	| { published: PublishResponse; removed: false; changes: number }
	| { published?: undefined; removed: boolean };

type Latest<T> = { value: T; set: (next: T) => void; current: () => T };

/**
 * Undo and redo over the whole draft. Undo asks the server to step back the last edit, which
 * hands its commands back; Redo applies them again. A new edit clears what Redo could bring back.
 */
function useSteps(
	dashboardId: string,
	draft: Latest<DraftResponse | undefined>,
	work: {
		run: (work: () => Promise<void>) => Promise<boolean>;
		retain: (work: () => Promise<void>) => Promise<void>;
	},
) {
	const { client } = useDashboards();
	const redo = useLatest<(readonly CommandBody[])[]>([]);
	// The last step taken, so the bar can say what it was: "Undid: …" or "Redid: …".
	const [last, setLast] = useState<{ undone: readonly CommandBody[]; redone?: true }>();
	const send = async (bodies: readonly CommandBody[], confirmed: () => void) => {
		const base = draft.current();
		if (base === undefined) return;
		const commands = bodies.map((body) => ({ ...body, commandId: crypto.randomUUID() }));
		const request = {
			dashboardId,
			expectedRevision: base.revision,
			...(base.guardedDraftWrites === true ? { expectedGeneration: base.generation } : {}),
			commands,
		};
		await work.retain(async () => {
			const applied = await client.applyDraft(request);
			draft.set(applied.draft);
			confirmed();
		});
	};
	return {
		send,
		canRedo: draft.value !== undefined && redo.value.length > 0,
		lastStep:
			draft.value === undefined || last === undefined
				? undefined
				: { commands: last.undone, redone: last.redone === true },
		forget: () => {
			redo.set([]);
			setLast(undefined);
		},
		undo: () =>
			work.run(async () => {
				const now = draft.current();
				if (now === undefined || now.steps === 0) return;
				const back = await client.undoDraft({
					dashboardId,
					expectedRevision: now.revision,
					...(now.guardedDraftWrites === true ? { expectedGeneration: now.generation } : {}),
				});
				draft.set(back.draft);
				redo.set([...redo.current(), back.undone]);
				setLast({ undone: back.undone });
			}),
		redo: () =>
			work.run(async () => {
				const next = redo.current().at(-1);
				if (next === undefined) return;
				await send(next, () => {
					redo.set(redo.current().slice(0, -1));
					setLast({ undone: next, redone: true });
				});
			}),
	};
}

/** Publishing, discarding or deleting the dashboard, which closes the draft. */
function useClose(
	dashboardId: string,
	draft: Latest<DraftResponse | undefined>,
	work: {
		attempt: (w: () => Promise<void>) => Promise<Attempt>;
		close: (closed: DraftClosed) => void;
	},
) {
	const { client } = useDashboards();
	return {
		/**
		 * Publishes exactly what a review showed: the draft at its revision, on top of its head.
		 * The request id names this draft at that revision, so a retried publish makes one version.
		 */
		publish: (reviewed: { head: number; revision: number; generation?: number }) =>
			work.attempt(async () => {
				const now = draft.current();
				if (now === undefined) return;
				// The revision the review showed: an edit made after it refuses the publish, so it is reviewed too.
				const published = await client.publishDraft({
					dashboardId,
					expectedRevision: reviewed.revision,
					...(reviewed.generation === undefined ? {} : { expectedGeneration: reviewed.generation }),
					requestId: `${now.authorId}:${String(reviewed.generation ?? now.generation)}:${String(reviewed.revision)}`,
					head: reviewed.head,
				});
				// Room made for a change is part of that change, as the bar counts it.
				const changes = now.changes.filter((c) => !isShifted(c)).length;
				work.close({ published, removed: false, changes });
			}),
		discard: async () =>
			(
				await work.attempt(async () => {
					const now = draft.current();
					if (now === undefined) return;
					const { removed } = await client.discardDraft({
						dashboardId,
						expectedRevision: now.revision,
						...(now.guardedDraftWrites === true ? { expectedGeneration: now.generation } : {}),
					});
					work.close({ removed });
				})
			).ok,
		/** Deletes the dashboard for everyone (`manage`), which closes the draft with it. */
		archive: async () =>
			(
				await work.attempt(async () => {
					if (client.archiveDashboard === undefined) return;
					await client.archiveDashboard(dashboardId);
					work.close({ removed: true });
				})
			).ok,
	};
}

/**
 * The viewer's draft of one dashboard: start it, apply edits, step back and forward through
 * them, publish on top of the version a review showed, or discard. Requests run one after
 * another, each against the draft the one before returned; if the draft moved on elsewhere, it
 * is reloaded and the edit is reported, never silently applied to a different draft.
 */
/** Before Edit, and after a publish or discard: no draft. */
const NO_DRAFT: DraftResponse | undefined = undefined;

export function useDraft(dashboardId: string, onClosed: (closed: DraftClosed) => void) {
	const { client } = useDashboards();
	const draft = useLatest<DraftResponse | undefined>(NO_DRAFT);
	const requests = useRun(dashboardId, replace);
	// A review decision or a conflict reload replaces the draft under the editor.
	// Redo belongs to the old draft state and must not carry over.
	function replace(next: DraftResponse): void {
		draft.set(next);
		steps.forget();
	}
	const { status, attempt, run } = requests;
	const opening = useLatest<Promise<boolean> | null>(null);
	const start = () => {
		const active = opening.current();
		if (active !== null) return active;
		if (draft.current() !== undefined) return Promise.resolve(true);
		const next = run(async () => {
			draft.set(await client.startDraft(dashboardId));
		}).finally(() => {
			opening.set(null);
		});
		opening.set(next);
		return next;
	};
	const steps = useSteps(dashboardId, draft, requests);
	const close = (closed: DraftClosed) => {
		draft.set(undefined);
		steps.forget();
		onClosed(closed);
	};
	const closing = useClose(dashboardId, draft, { attempt, close });
	return {
		...closing,
		draft: draft.value,
		/** The draft as the latest answer left it, for a request that runs after others. */
		current: draft.current,
		/** Replaces the draft with one the server returned (after a review decision). */
		replace,
		/** Runs a draft request of the caller's own, in turn, its failure shown like any other. */
		run,
		status,
		busy: status.busy,
		retrying: requests.retrying,
		retryApply: requests.retry,
		error: status.error,
		apply: (bodies: readonly CommandBody[], confirmed?: () => void) =>
			run(() =>
				steps.send(bodies, () => {
					steps.forget();
					confirmed?.();
				}),
			),
		undo: steps.undo,
		redo: steps.redo,
		canUndo: draft.value !== undefined && draft.value.steps > 0,
		canRedo: steps.canRedo,
		lastStep: steps.lastStep,
		opening: opening.value !== null,
		start,
	};
}

export type DraftEditor = ReturnType<typeof useDraft>;
