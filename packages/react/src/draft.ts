import {
	type Change,
	type Command,
	type CommandBody,
	commandsBetween,
	type DashboardResponse,
	type Doc,
	type DraftResponse,
	type PublishResponse,
} from "@derive-to/dashboards-core";
import { useEffect, useMemo, useRef, useState } from "react";
import { DashboardsError } from "./client";
import { useDashboards } from "./context";
import { failureWords } from "./failure-words";
import { isShifted } from "./marks";
import type { Messages } from "./messages";
import {
	added,
	type Batch,
	madeWith,
	marked,
	type Outbox,
	shownWith,
	stillMeant,
	without,
} from "./outbox";
import { type Kept, keptEdits, type Redo } from "./outbox-store";
import { timedOut, uncertainWrite } from "./write-retry";

/** What to tell the editor when a draft request is refused: the common cases in their words. */
function failureText(failure: unknown, messages: Messages): string {
	// A connection failure, or an answer that never came, can happen after a write commits.
	if (failure instanceof TypeError || timedOut(failure)) return messages.unreachable;
	if (!(failure instanceof DashboardsError)) return failureWords(failure, messages);
	if (failure.code === "DRAFT_CONFLICT") return messages.draftChanged;
	if (failure.code === "DRAFT_CLOSED") return messages.draftClosed;
	if (failure.code === "REPLAY_REFUSED") return messages.replayRefused(failure.message);
	return failureWords(failure, messages);
}

/** How a draft request is going: running, or failed with what to tell the editor. */
export type DraftStatus = {
	busy: boolean;
	saved: boolean;
	error?: string;
	/** The server's code for it, where it gave one. */
	code?: string | undefined;
};

/** How a draft request ended: it worked, or it failed with the error the server gave. */
export type Attempt = { ok: true } | { ok: false; failure: unknown };

/**
 * State that requests read when they run, not when they were asked for: a value for drawing,
 * and `current()` for the request that runs after the one before it finished.
 */
function useLatest<T>(): Latest<T | undefined>;
function useLatest<T>(initial: T): Latest<T>;
function useLatest<T>(initial?: T): Latest<T | undefined> {
	const [value, setValue] = useState(initial);
	const ref = useRef(value);
	const set = (next: T | undefined) => {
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
 * the save returned, so quick edits never collide with each other.
 */
function useRun() {
	const { messages } = useDashboards();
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
			// A newer version during a review is news, not a failure: the review shows it in place.
			setStatus(
				code === "HEAD_MOVED"
					? { busy: false, saved: false }
					: { busy: false, saved: false, error: failureText(failure, messages), code },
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
	/** Runs a write that stays to be sent again when its answer never came, or `keeps` says so. */
	const retain = async (work: () => Promise<void>, keeps = uncertainWrite) => {
		try {
			await work();
			pending.set(null);
		} catch (failure) {
			pending.set(keeps(failure) ? work : null);
			throw failure;
		}
	};
	/** Gives up the write that waits to be sent again. */
	const forgo = () => {
		pending.set(null);
		setStatus({ busy: false, saved: false });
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
	return {
		status,
		attempt,
		run,
		retain,
		retry,
		forgo,
		holds: () => pending.current() !== null,
		retrying: pending.value !== null,
	};
}

/**
 * How a draft closed: published (with the new version, and the dashboard as it reads now, when it
 * could be read), or discarded or deleted (and whether the dashboard went with it).
 */
export type DraftClosed =
	| {
			published: PublishResponse;
			removed: false;
			changes: number;
			live: DashboardResponse | null;
	  }
	| { published?: undefined; removed: boolean };

type Latest<T> = { value: T; set: (next: T) => void; current: () => T };

/** What names the draft a request is made on: its revision, and which draft it is where the server says. */
const madeOn = (dashboardId: string, draft: DraftResponse) => ({
	dashboardId,
	expectedRevision: draft.revision,
	...(draft.guardedDraftWrites === true ? { expectedGeneration: draft.generation } : {}),
});

/** What an edit that waits asks its maker: two edits of one thing, or a draft that is gone. */
type Asking = "both" | "closed";

const coded = (failure: unknown, code: string) =>
	failure instanceof DashboardsError && failure.code === code;

/**
 * Whether the dashboard is gone, or no longer theirs to edit: there is no draft to hold on to, and
 * the dashboard read again says which.
 */
const shut = (failure: unknown) => coded(failure, "NOT_FOUND") || coded(failure, "FORBIDDEN");

const conflicted = (failure: unknown) => coded(failure, "DRAFT_CONFLICT");

const askingOf = (failure: unknown): Asking | undefined =>
	conflicted(failure) ? "both" : coded(failure, "DRAFT_CLOSED") ? "closed" : undefined;

/** Whether an edit that failed is kept, to be sent again. */
const waits = (failure: unknown) => uncertainWrite(failure) || askingOf(failure) !== undefined;

/** How long typing pauses before it is sent. */
const TYPING_PAUSE_MS = 600;

/**
 * Sends edits, one batch at a time in the order they were made, and holds each until the server
 * has it. One the draft moved on under (another tab of the same person) is made again on the
 * draft as it is now, unless both changed the same thing: then its maker is asked.
 */
function useSending(
	dashboardId: string,
	draft: Latest<DraftResponse | undefined>,
	requests: ReturnType<typeof useRun>,
	kept: Kept,
) {
	const { client } = useDashboards();
	const outbox = useLatest<Outbox>([]);
	const asking = useLatest<Asking>();
	const confirmed = useRef(new Map<string, () => void>());
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	/** The edits whose turn to be sent is asked for: asked again, the answer is the same one. */
	const sending = useRef(new Map<string, Promise<boolean>>());
	const hold = (next: Outbox) => {
		outbox.set(next);
		const now = draft.current();
		if (now !== undefined) kept.put(now.generation, next);
	};
	const post = async (commands: readonly Command[]) => {
		const base = draft.current();
		if (base === undefined) return;
		draft.set((await client.applyDraft({ ...madeOn(dashboardId, base), commands })).draft);
	};
	const send = async (batch: Batch) => {
		const base = draft.current();
		if (base === undefined) return;
		// Asked again as it was: a write whose answer was lost is known by its ids.
		const again = async () => {
			const now = await client.startDraft(dashboardId);
			draft.set(now);
			return stillMeant(batch.commands, base.doc, now.doc);
		};
		try {
			await post(batch.commands);
		} catch (failure) {
			if (!conflicted(failure) || !(await again())) throw failure;
			await post(batch.commands);
		}
	};
	const settle = (id: string) => {
		hold(without(outbox.current(), id));
		confirmed.current.get(id)?.();
		confirmed.current.delete(id);
	};
	const deliver = (id: string): Promise<boolean> => {
		const already = sending.current.get(id);
		if (already !== undefined) return already;
		const turn = requests.run(async () => {
			const batch = outbox.current().find((b) => b.id === id);
			if (batch === undefined) return;
			hold(marked(outbox.current(), id, "sent"));
			// Left unanswered by a page since closed, it is asked about again before it is sent.
			let unanswered = batch.asked === true;
			await requests.retain(async () => {
				try {
					if (unanswered) {
						unanswered = false;
						throw new DashboardsError(409, { code: "DRAFT_CONFLICT", message: "unanswered" });
					}
					// Made while its draft was published, or sent again after it closed: it starts the next one.
					if (draft.current() === undefined || asking.current() === "closed")
						draft.set(await client.startDraft(dashboardId));
					await send(batch);
				} catch (failure) {
					// Refused for what it says, it can never be saved; anything else is sent again.
					if (!waits(failure)) drop(id);
					if (conflicted(failure)) hold(marked(outbox.current(), id, "asked"));
					asking.set(askingOf(failure));
					throw failure;
				}
				asking.set(undefined);
				settle(id);
			}, waits);
		});
		sending.current.set(id, turn);
		return turn.finally(() => {
			sending.current.delete(id);
		});
	};
	const drop = (id: string) => {
		hold(without(outbox.current(), id));
		confirmed.current.delete(id);
	};
	/** Sends every edit that waits; resolves to whether the server has them all. */
	const flush = async (): Promise<boolean> => {
		clearTimeout(timer.current);
		// One on its way is waited for; one the server refused waits for the person's answer.
		const answers = await Promise.all(
			outbox
				.current()
				.map(({ id, sent }) =>
					sent === true ? (sending.current.get(id) ?? Promise.resolve(false)) : deliver(id),
				),
		);
		return answers.every(Boolean);
	};
	const make = (bodies: readonly CommandBody[], step?: string): Batch => ({
		id: crypto.randomUUID(),
		commands: bodies.map((body) => ({ ...body, commandId: crypto.randomUUID() })),
		...(step === undefined ? {} : { step }),
	});
	return {
		outbox: outbox.value,
		asking: asking.value,
		flush,
		/** Sends edits now, after any that wait. No edits are done as they are: nothing is sent. */
		apply: (bodies: readonly CommandBody[], done?: () => void): Promise<boolean> => {
			if (bodies.length === 0) {
				done?.();
				return flush();
			}
			const batch = make(bodies);
			if (done !== undefined) confirmed.current.set(batch.id, done);
			hold(added(outbox.current(), batch));
			return flush();
		},
		/** Keeps edits of a run of typing, and sends them once it pauses. */
		type: (bodies: readonly CommandBody[], step: string) => {
			hold(added(outbox.current(), make(bodies, step)));
			clearTimeout(timer.current);
			timer.current = setTimeout(() => void flush(), TYPING_PAUSE_MS);
		},
		/** A document with every edit that waits for the server. */
		made: (doc: Doc): Doc => madeWith(doc, outbox.current()),
		retry: async () => {
			const { ok } = await requests.retry();
			// What was typed while it waited goes after it.
			return ok ? { ok: await flush() } : { ok };
		},
		/** Leaves the draft as it is there, without the edit it was asked about. */
		giveUp: () => {
			const asked = outbox.current().find((batch) => batch.sent === true);
			if (asked !== undefined) drop(asked.id);
			asking.set(undefined);
			requests.forgo();
			void flush();
		},
		/** Takes in the edits an earlier page left for this draft, and sends them; whether there were any. */
		resume: (): boolean => {
			const now = draft.current();
			const left = now === undefined ? [] : kept.take(now.generation);
			if (left.length === 0) return false;
			hold([...left.map(({ sent: _sent, ...batch }) => batch), ...outbox.current()]);
			void flush();
			return true;
		},
		/** The draft is gone, and with it what waited for it. */
		clear: () => {
			clearTimeout(timer.current);
			confirmed.current.clear();
			asking.set(undefined);
			hold([]);
		},
	};
}

/** Reads the draft again when a request found it had moved on elsewhere, and says so. */
function useCaughtUp(dashboardId: string, replace: (draft: DraftResponse) => void) {
	const { client } = useDashboards();
	return (work: () => Promise<void>) => async () => {
		try {
			await work();
		} catch (failure) {
			if (conflicted(failure)) await client.startDraft(dashboardId).then(replace, ignore);
			throw failure;
		}
	};
}

/** Whether a draft is an earlier one with steps taken back, and nothing else done to it since. */
const isStepBack = (before: DraftResponse, now: DraftResponse) =>
	now.generation === before.generation &&
	now.revision === before.revision + 1 &&
	now.steps < before.steps;

/**
 * Undo and redo over the whole draft. Undo asks the server to step back the last edit, which
 * hands its commands back; Redo applies them again. A new edit clears what Redo could bring back.
 */
function useSteps(
	dashboardId: string,
	draft: Latest<DraftResponse | undefined>,
	work: {
		run: (work: () => Promise<void>) => Promise<boolean>;
		/** Runs a step that is sent again when its answer never came. */
		retain: (work: () => Promise<void>) => Promise<void>;
		sending: ReturnType<typeof useSending>;
		/** Whether a write waits to be sent again. */
		holds: () => boolean;
		kept: Kept;
	},
) {
	const { client } = useDashboards();
	const redo = useLatest<Redo>([]);
	/** The steps being taken back: Redo waits for them, so a press right after Undo counts. */
	const undoing = useLatest(0);
	const undone = useRef<Promise<unknown>>(Promise.resolve());
	/** A new edit ends what could be redone, a step still being taken back too. */
	const line = useRef(0);
	/** Redo is of the draft as it is: kept with its revision, it is there after a reload too. */
	const keep = () => {
		const now = draft.current();
		if (now !== undefined) work.kept.putRedo(now, redo.current());
	};
	// The last step taken, so the bar can say what it was: "Undid: …" or "Redid: …".
	const [last, setLast] = useState<{ undone: readonly CommandBody[]; redone?: true }>();
	/** Keeps a step taken back, for Redo and for the words that say what it was. */
	const tookBack = (commands: readonly CommandBody[], redoable = true) => {
		if (redoable) redo.set([...redo.current(), commands]);
		keep();
		setLast({ undone: commands });
	};
	return {
		tookBack,
		canRedo: draft.value !== undefined && (redo.value.length > 0 || undoing.value > 0),
		lastStep:
			draft.value === undefined || last === undefined
				? undefined
				: { commands: last.undone, redone: last.redone === true },
		forget: () => {
			line.current += 1;
			redo.set([]);
			keep();
			setLast(undefined);
		},
		/** Takes in what an earlier page could redo on this draft. */
		resume: () => {
			const now = draft.current();
			if (now !== undefined) redo.set(work.kept.takeRedo(now));
		},
		undo: (count = 1) => {
			// What was just typed is the last step, so it is there before it is taken back.
			void work.sending.flush();
			const from = line.current;
			undoing.set(undoing.current() + 1);
			const step = work.run(async () => {
				const now = draft.current();
				if (now === undefined || now.steps === 0) return;
				let unanswered = false;
				await work.retain(async () => {
					// Its answer lost, the step may be back already: taken back again, it would be two.
					const there = unanswered ? await client.startDraft(dashboardId) : now;
					unanswered = true;
					const back = isStepBack(now, there)
						? { draft: there, undone: commandsBetween(there.doc, now.doc) }
						: await client.undoDraft({
								...madeOn(dashboardId, now),
								...(count === 1 ? {} : { count }),
							});
					draft.set(back.draft);
					tookBack(back.undone, line.current === from);
				});
			});
			undone.current = step.finally(() => {
				undoing.set(undoing.current() - 1);
			});
			return step;
		},
		redo: async () => {
			await undone.current;
			const next = redo.current().at(-1);
			if (next === undefined) return true;
			// Taken at once, so pressing it twice brings back two steps, not one twice.
			redo.set(redo.current().slice(0, -1));
			const ok = await work.sending.apply(next, () => {
				setLast({ undone: next, redone: true });
				keep();
			});
			if (!ok && !work.holds()) redo.set([...redo.current(), next]);
			return ok;
		},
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
		publish: (reviewed: {
			head: number;
			revision: number;
			generation?: number;
			changes: readonly Change[];
		}) =>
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
				const changes = reviewed.changes.filter((c) => !isShifted(c)).length;
				// The draft stays on screen until the version it became is read, so the page never
				// shows the one before it in between.
				const live = await client.getDashboard(dashboardId).catch(() => null);
				work.close({ published, removed: false, changes, live });
			}),
		discard: async () => {
			const done = await work.attempt(async () => {
				const now = draft.current();
				if (now === undefined) return;
				const { removed } = await client.discardDraft(madeOn(dashboardId, now));
				work.close({ removed });
			});
			if (done.ok || !shut(done.failure)) return done.ok;
			work.close({ removed: false });
			return true;
		},
		/** Deletes the dashboard for everyone (`manage`), which closes the draft with it. */
		archive: async () =>
			(
				await work.attempt(async () => {
					if (client.archive === undefined) return;
					await client.archive(dashboardId);
					work.close({ removed: true });
				})
			).ok,
	};
}

/** Before Edit, and after a publish or discard: no draft. */
const NO_DRAFT: DraftResponse | undefined = undefined;

/** Sends what waits as soon as the browser is back online, whichever page asked. */
function useBackOnline(retry: () => void) {
	const latest = useRef(retry);
	latest.current = retry;
	useEffect(() => {
		const again = () => {
			latest.current();
		};
		globalThis.addEventListener("online", again);
		return () => {
			globalThis.removeEventListener("online", again);
		};
	}, []);
}

/**
 * The viewer's draft of one dashboard: start it, apply edits, step back and forward through
 * them, publish on top of the version a review showed, or discard. Requests run one after
 * another, each against the draft the one before returned. An edit is kept until the server has
 * it: through a lost connection, and with a `viewerKey` through a reload. Where the draft moved
 * on elsewhere it is made again on the draft as it is now, and the editor is asked only when
 * both changed the same thing (`asking`).
 */
export function useDraft(dashboardId: string, onClosed: (closed: DraftClosed) => void) {
	const { client, viewerKey } = useDashboards();
	const kept = useMemo(() => keptEdits(viewerKey, dashboardId), [viewerKey, dashboardId]);
	const draft = useLatest<DraftResponse | undefined>(NO_DRAFT);
	const requests = useRun();
	const caughtUp = useCaughtUp(dashboardId, replace);
	const attempt = (work: () => Promise<void>) => requests.attempt(caughtUp(work));
	const run = (work: () => Promise<void>) => requests.run(caughtUp(work));
	const retain = (work: () => Promise<void>) => requests.retain(caughtUp(work));
	// A review decision or a conflict reload replaces the draft under the editor.
	// Redo belongs to the old draft state and must not carry over.
	function replace(next: DraftResponse): void {
		draft.set(next);
		steps.forget();
	}
	const sending = useSending(dashboardId, draft, requests, kept);
	const steps = useSteps(dashboardId, draft, {
		run,
		retain,
		sending,
		holds: requests.holds,
		kept,
	});
	// What this editor published last: taking its last step back opens a draft without it.
	const published = useLatest<number>();
	const undoPublished = (version: number, count = 1) =>
		run(async () => {
			const body = { dashboardId, expectedRevision: 0, published: version, count };
			let unanswered = false;
			await retain(async () => {
				// Its answer lost, the draft it opens may be there already.
				const open = unanswered && (await client.draftSteps?.(dashboardId))?.draft !== undefined;
				unanswered = true;
				const back = open
					? { draft: await client.startDraft(dashboardId), undone: [] }
					: await client.undoDraft(body);
				draft.set(back.draft);
				steps.tookBack(back.undone, back.undone.length > 0);
				published.set(undefined);
			});
		});
	const opening = useLatest<Promise<boolean> | null>(null);
	const start = () => {
		const active = opening.current();
		if (active !== null) return active;
		if (draft.current() !== undefined) return Promise.resolve(true);
		const next = attempt(async () => {
			draft.set(await client.startDraft(dashboardId));
			published.set(undefined);
			// An edit sent now is a new one, after which there is nothing to redo.
			if (!sending.resume()) steps.resume();
		})
			.then((done) => {
				if (!done.ok && shut(done.failure)) close({ removed: false });
				return done.ok;
			})
			.finally(() => {
				opening.set(null);
			});
		opening.set(next);
		return next;
	};
	const close = (closed: DraftClosed) => {
		// What was made while a publish was on its way is not in it: it is sent to the next draft.
		if (closed.published === undefined) sending.clear();
		draft.set(undefined);
		steps.forget();
		const { version = 0 } = closed.published ?? {};
		// The first version has none before it to go back to.
		published.set(version > 1 ? version : undefined);
		onClosed(closed);
	};
	const closing = useClose(dashboardId, draft, { attempt, close });
	useBackOnline(() => {
		if (requests.retrying && sending.asking === undefined) void sending.retry();
	});
	const apply = (bodies: readonly CommandBody[], confirmed?: () => void) =>
		sending.apply(bodies, () => {
			steps.forget();
			confirmed?.();
		});
	const { value } = draft;
	const shown = useMemo(
		() =>
			value === undefined || sending.outbox.length === 0
				? value
				: { ...value, doc: shownWith(value.doc, sending.outbox) },
		[value, sending.outbox],
	);
	const made = useMemo(
		() => (value === undefined ? undefined : madeWith(value.doc, sending.outbox)),
		[value, sending.outbox],
	);
	const { status } = requests;
	return {
		...closing,
		/** The draft as its editor sees it: with the edits the server does not have yet. */
		draft: shown,
		/** The document with every edit made, those no tile is drawn with yet too. */
		made,
		/** The draft as the latest answer left it, for a request that runs after others. */
		current: draft.current,
		/** Replaces the draft with one the server returned (after a review decision). */
		replace,
		/** Runs a draft request of the caller's own, in turn, its failure shown like any other. */
		run,
		status,
		busy: status.busy,
		/** An edit waits to be sent: typing that has not paused, or a write not yet answered. */
		unsent: sending.outbox.length > 0,
		retrying: requests.retrying,
		/** The kept draft is in a form the server cannot read (`BrokenDraft`). */
		unreadable: value === undefined && status.code === "DRAFT_UNREADABLE",
		/** Why the edit that waits needs an answer: send it, or give it up. */
		asking: sending.asking,
		retryApply: sending.retry,
		giveUp: () => {
			if (sending.asking !== "closed") {
				sending.giveUp();
				return;
			}
			requests.forgo();
			close({ removed: false });
		},
		error: status.error,
		apply,
		/** The document with every edit made by now, before it is drawn. */
		read: () => {
			const now = draft.current();
			return now === undefined ? undefined : sending.made(now.doc);
		},
		/** Edits of a run of typing: drawn at once, sent when it pauses, and one step to undo. */
		type: (bodies: readonly CommandBody[], step: string) => {
			sending.type(bodies, step);
			steps.forget();
		},
		/** Sends what waits now: on leaving a tile, and before a review reads the draft. */
		flush: sending.flush,
		undo: (count?: number) => {
			const version = published.current();
			return draft.current() === undefined && version !== undefined
				? undoPublished(version, count)
				: steps.undo(count);
		},
		redo: steps.redo,
		canUndo:
			value === undefined
				? published.value !== undefined
				: value.steps > 0 || sending.outbox.length > 0,
		canRedo: steps.canRedo,
		lastStep: steps.lastStep,
		opening: opening.value !== null,
		start,
	};
}

export type DraftEditor = ReturnType<typeof useDraft>;
