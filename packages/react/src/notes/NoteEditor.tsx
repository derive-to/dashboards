import { NOTE_MAX_LENGTH, type Note } from "@derive-to/dashboards-core";
import {
	type KeyboardEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { agoText } from "../ago";
import { ConfirmButton } from "../ConfirmButton";
import type { NotePlace } from "../client";
import { useDashboards } from "../context";
import { Textarea } from "../primitives";
import type { NoteWriter, WriteOutcome } from "./write";

// One note at one place, in the flow of what it is under (a drill's value, a tile's foot): read,
// and where the client can write, written, changed or taken away in place. Never an overlay: it
// sits inside whatever opened it, a drill's sheet included.

/**
 * What the editor is doing: reading, writing, or showing someone else's note that got in the way.
 * `base`: the note the writer started from (its `updatedAt`, null for none), taken when writing
 * began, so a note that changes under the box while it is written comes back as a conflict.
 */
type Mode =
	| { kind: "read"; failed?: boolean }
	| { kind: "write"; text: string; base: string | null; failed?: boolean }
	| { kind: "conflict"; text: string; theirs: Note | null; deleting?: boolean };

/** Who wrote a note and how long ago, quietly; an agent's is said by its badge. */
function NoteMeta({ note }: { note: Note }) {
	const { authorName, locale } = useDashboards();
	const name = note.author.kind === "agent" ? undefined : authorName?.(note.author);
	const at = Date.parse(note.updatedAt);
	// Past a week, a date says more than how long ago.
	const when =
		agoText(at, Date.now(), locale) ??
		new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(at);
	const said = [name, when].filter((part) => part !== undefined).join(" · ");
	return said === "" ? null : <span className="dd-note-meta">{said}</span>;
}

/** A note's words, an agent's said so first, then who wrote it and when. */
function NoteText({ note, before }: { note: Note; before?: ReactNode }) {
	const { messages } = useDashboards();
	return (
		<p className="dd-note-text">
			{before}
			{note.author.kind === "agent" ? (
				<span className="dd-badge dd-note-agent">{messages.agentNote}</span>
			) : null}
			<span className="dd-note-words">{note.text}</span>
			<NoteMeta note={note} />
		</p>
	);
}

/** How near a note is to its longest, said once it is close. */
function Counter({ text }: { text: string }) {
	if (text.length < NOTE_MAX_LENGTH * 0.8) return null;
	return (
		<span className="dd-note-count" aria-live="polite">
			{`${String(text.length)}/${String(NOTE_MAX_LENGTH)}`}
		</span>
	);
}

/** Cmd or Ctrl with Enter saves; Escape stops writing, and goes no further (a drill stays open). */
function keysOf(save: () => void, cancel: () => void) {
	return (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			save();
		} else if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			cancel();
		}
	};
}

/** The mode a write leaves the editor in. */
function after(text: string, base: string | null, outcome: WriteOutcome): Mode {
	if ("done" in outcome) return { kind: "read" };
	if ("conflict" in outcome) return { kind: "conflict", text, theirs: outcome.conflict };
	return { kind: "write", text, base, failed: true };
}

/**
 * The editor's state and its writes: one write at a time. `opened`: it starts with its box open
 * (a new note on a span); `onDone`: told when that box is closed, saved or not.
 */
function useEditor(
	place: NotePlace,
	writer: NoteWriter | undefined,
	open: { opened?: boolean | undefined; onDone?: (() => void) | undefined },
	note: Note | undefined,
) {
	// Opened on a place that has a note, it starts from that note's words, to change them.
	const [mode, setMode] = useState<Mode>(
		open.opened === true
			? { kind: "write", text: note?.text ?? "", base: note?.updatedAt ?? null }
			: { kind: "read" },
	);
	const [busy, setBusy] = useState(false);
	const save = async (text: string, expected: string | null) => {
		if (writer === undefined || busy || text.trim() === "") return;
		setBusy(true);
		const outcome = await writer.save(place, text.trim(), expected);
		setBusy(false);
		setMode(after(text, expected, outcome));
		if ("done" in outcome) open.onDone?.();
	};
	const remove = async (seen: Note) => {
		if (writer === undefined || busy) return;
		setBusy(true);
		const outcome = await writer.remove(place, seen.updatedAt);
		setBusy(false);
		// A note someone else already took away is gone, as asked: nothing is in the way.
		if ("conflict" in outcome && outcome.conflict === null) setMode({ kind: "read" });
		else if ("conflict" in outcome)
			setMode({ kind: "conflict", text: "", theirs: outcome.conflict, deleting: true });
		else setMode("failed" in outcome ? { kind: "read", failed: true } : { kind: "read" });
	};
	return {
		mode,
		setMode,
		busy,
		save,
		remove,
		read: () => {
			setMode({ kind: "read" });
			open.onDone?.();
		},
	};
}

type Editor = ReturnType<typeof useEditor>;

/**
 * Someone else's note, saved while this one was written (or its going), beside this writer's own
 * words, still open to change, and the two ways on. A delete that met a newer note has no words
 * of its own: keeping theirs is then the one way on.
 */
function Conflict({ e, mode }: { e: Editor; mode: Extract<Mode, { kind: "conflict" }> }) {
	const { messages } = useDashboards();
	const { theirs } = mode;
	// A save that met another note keeps the writer's box, even emptied; a delete has no words.
	const mine = mode.deleting !== true;
	return (
		<div className="dd-note" data-conflict="">
			<p className="dd-tile-note" role="status">
				{theirs === null
					? messages.noteGone
					: mode.deleting === true
						? messages.noteConflictDelete
						: messages.noteConflict}
			</p>
			{theirs === null ? null : <NoteText note={theirs} />}
			{mine ? (
				<Textarea
					className="dd-search dd-note-box"
					aria-label={messages.noteYours}
					maxLength={NOTE_MAX_LENGTH}
					rows={3}
					value={mode.text}
					onChange={(event) => {
						e.setMode({ ...mode, text: event.target.value });
					}}
					onKeyDown={keysOf(() => {
						if (mode.text.trim() !== "") void e.save(mode.text, theirs?.updatedAt ?? null);
					}, e.read)}
				/>
			) : null}
			{mine ? <Counter text={mode.text} /> : null}
			<div className="dd-note-actions">
				{mine ? (
					<button
						type="button"
						className="dd-button dd-primary"
						disabled={e.busy || mode.text.trim() === ""}
						onClick={() => void e.save(mode.text, theirs?.updatedAt ?? null)}
					>
						{messages.noteOverwrite}
					</button>
				) : null}
				<button type="button" className="dd-button dd-quiet" onClick={e.read}>
					{messages.noteKeepTheirs}
				</button>
			</div>
		</div>
	);
}

/** The box a note is written in, with Save and Cancel. */
function Writing(props: {
	e: Editor;
	mode: Extract<Mode, { kind: "write" }>;
	note: Note | undefined;
	before?: ReactNode;
}) {
	const { messages } = useDashboards();
	const { e, mode } = props;
	const commit = () => void e.save(mode.text, mode.base);
	return (
		<div className="dd-note" data-writing="">
			{props.before === undefined ? null : <p className="dd-note-text">{props.before}</p>}
			<Textarea
				className="dd-search dd-note-box"
				aria-label={messages.notePlaceholder}
				placeholder={messages.notePlaceholder}
				maxLength={NOTE_MAX_LENGTH}
				rows={3}
				value={mode.text}
				autoFocus
				onChange={(event) => {
					e.setMode({ kind: "write", text: event.target.value, base: mode.base });
				}}
				onKeyDown={keysOf(commit, e.read)}
			/>
			<Counter text={mode.text} />
			{mode.failed === true ? (
				<p className="dd-tile-note" role="alert">
					{messages.noteFailed}
				</p>
			) : null}
			<div className="dd-note-actions">
				<button
					type="button"
					className="dd-button dd-primary"
					disabled={e.busy || mode.text.trim() === ""}
					aria-keyshortcuts="Meta+Enter Control+Enter"
					onClick={commit}
				>
					{messages.noteSave}
				</button>
				<button type="button" className="dd-button dd-quiet" onClick={e.read}>
					{messages.noteCancel}
				</button>
			</div>
		</div>
	);
}

/**
 * Where focus goes when the box a note is written in closes (Escape, Cancel, Save) and nothing
 * else took it: back to what the box opened from, Add note or the note's own first button.
 */
function useFocusBack(kind: Mode["kind"]): (element: HTMLElement | null) => void {
	const at = useRef<HTMLElement | null>(null);
	const was = useRef(kind);
	useEffect(() => {
		const before = was.current;
		was.current = kind;
		if (before === "read" || kind !== "read") return;
		const now = document.activeElement;
		if (now !== null && now !== document.body) return;
		const shown = at.current;
		(shown instanceof HTMLButtonElement ? shown : shown?.querySelector("button"))?.focus();
	}, [kind]);
	return useCallback((element: HTMLElement | null) => {
		at.current = element;
	}, []);
}

/** A note as it reads, with Edit and Delete where it can be written. */
function Reading(props: {
	/** Where focus goes back to once the box closes. */
	at: (element: HTMLElement | null) => void;
	e: Editor;
	note: Note;
	writes: boolean;
	failed: boolean;
	before?: ReactNode;
}) {
	const { messages } = useDashboards();
	const { e, note } = props;
	return (
		<div className="dd-note" ref={props.at}>
			<NoteText note={note} before={props.before} />
			{props.failed ? (
				<p className="dd-tile-note" role="alert">
					{messages.noteFailed}
				</p>
			) : null}
			{props.writes ? (
				<div className="dd-note-actions">
					<button
						type="button"
						className="dd-button dd-quiet"
						onClick={() => {
							e.setMode({ kind: "write", text: note.text, base: note.updatedAt });
						}}
					>
						{messages.noteEdit}
					</button>
					<ConfirmButton
						label={messages.noteDelete}
						confirm={messages.noteDeleteConfirm}
						busy={e.busy}
						onConfirm={() => void e.remove(note)}
					/>
				</div>
			) : null}
		</div>
	);
}

/**
 * The note at `place`, or the way to add one. `before`: what the note is of, said first (a range
 * note's dates). `adds`: whether to offer Add where there is no note (a tile's foot offers it once,
 * not for each of its ranges).
 */
export function NoteEditor(props: {
	place: NotePlace;
	note: Note | undefined;
	writer: NoteWriter | undefined;
	before?: ReactNode;
	adds?: boolean;
	/** Starts with the box open, for a note at a place just picked. */
	opened?: boolean;
	/** Told when an opened box closes. */
	onDone?: () => void;
}) {
	const { messages } = useDashboards();
	const { note, writer } = props;
	const e = useEditor(
		props.place,
		writer,
		{ opened: props.opened, onDone: props.onDone },
		props.note,
	);
	const { mode } = e;
	const back = useFocusBack(mode.kind);
	if (mode.kind === "conflict") return <Conflict e={e} mode={mode} />;
	if (mode.kind === "write") return <Writing e={e} mode={mode} note={note} before={props.before} />;
	if (note !== undefined)
		return (
			<Reading
				at={back}
				e={e}
				note={note}
				writes={writer !== undefined}
				failed={mode.failed === true}
				before={props.before}
			/>
		);
	if (writer === undefined || props.adds === false) return null;
	return (
		<button
			ref={back}
			type="button"
			className="dd-button dd-quiet dd-note-add"
			onClick={() => {
				e.setMode({ kind: "write", text: "", base: null });
			}}
		>
			{messages.noteAdd}
		</button>
	);
}
