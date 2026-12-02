import { NOTE_MAX_LENGTH, type Note } from "@derive-to/dashboards-core";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { ConfirmButton } from "../ConfirmButton";
import type { NotePlace } from "../client";
import { useDashboards } from "../context";
import type { NoteWriter, WriteOutcome } from "./write";

// One note at one place, in the flow of what it is under (a drill's value, a tile's foot): read,
// and where the client can write, written, changed or taken away in place. Never an overlay: it
// sits inside whatever opened it, a drill's sheet included.

/** What the editor is doing: reading, writing, or showing someone else's note that got in the way. */
type Mode =
	| { kind: "read"; failed?: boolean }
	| { kind: "write"; text: string; failed?: boolean }
	| { kind: "conflict"; text: string; theirs: Note | null };

/** A note's words, an agent's said so first. */
function NoteText({ note, before }: { note: Note; before?: ReactNode }) {
	const { messages } = useDashboards();
	return (
		<p className="dd-note-text">
			{before}
			{note.author.kind === "agent" ? (
				<span className="dd-badge dd-note-agent">{messages.agentNote}</span>
			) : null}
			<span className="dd-note-words">{note.text}</span>
		</p>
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
function after(text: string, outcome: WriteOutcome): Mode {
	if ("done" in outcome) return { kind: "read" };
	if ("conflict" in outcome) return { kind: "conflict", text, theirs: outcome.conflict };
	return { kind: "write", text, failed: true };
}

/** The editor's state and its writes: one write at a time. */
function useEditor(place: NotePlace, writer: NoteWriter | undefined) {
	const [mode, setMode] = useState<Mode>({ kind: "read" });
	const [busy, setBusy] = useState(false);
	const save = async (text: string, expected: string | undefined) => {
		if (writer === undefined || busy || text.trim() === "") return;
		setBusy(true);
		const outcome = await writer.save(place, text.trim(), expected);
		setBusy(false);
		setMode(after(text, outcome));
	};
	const remove = async () => {
		if (writer === undefined || busy) return;
		setBusy(true);
		const outcome = await writer.remove(place);
		setBusy(false);
		setMode("failed" in outcome ? { kind: "read", failed: true } : { kind: "read" });
	};
	return {
		mode,
		setMode,
		busy,
		save,
		remove,
		read: () => {
			setMode({ kind: "read" });
		},
	};
}

type Editor = ReturnType<typeof useEditor>;

/** Someone else's note, saved while this one was written (or its going), and the two ways on. */
function Conflict({ e, mode }: { e: Editor; mode: Extract<Mode, { kind: "conflict" }> }) {
	const { messages } = useDashboards();
	const { theirs } = mode;
	return (
		<div className="dd-note" data-conflict="">
			<p className="dd-tile-note" role="status">
				{theirs === null ? messages.noteGone : messages.noteConflict}
			</p>
			{theirs === null ? null : <NoteText note={theirs} />}
			<div className="dd-note-actions">
				<button
					type="button"
					className="dd-button dd-primary"
					disabled={e.busy}
					onClick={() => void e.save(mode.text, theirs?.updatedAt)}
				>
					{messages.noteOverwrite}
				</button>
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
	const commit = () => void e.save(mode.text, props.note?.updatedAt);
	return (
		<div className="dd-note" data-writing="">
			{props.before === undefined ? null : <p className="dd-note-text">{props.before}</p>}
			<textarea
				className="dd-search dd-note-box"
				aria-label={messages.notePlaceholder}
				placeholder={messages.notePlaceholder}
				maxLength={NOTE_MAX_LENGTH}
				rows={3}
				value={mode.text}
				// biome-ignore lint/a11y/noAutofocus: the box was opened by its own button, to be written in.
				autoFocus
				onChange={(event) => {
					e.setMode({ kind: "write", text: event.target.value });
				}}
				onKeyDown={keysOf(commit, e.read)}
			/>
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

/** A note as it reads, with Edit and Delete where it can be written. */
function Reading(props: {
	e: Editor;
	note: Note;
	writes: boolean;
	failed: boolean;
	before?: ReactNode;
}) {
	const { messages } = useDashboards();
	const { e, note } = props;
	return (
		<div className="dd-note">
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
							e.setMode({ kind: "write", text: note.text });
						}}
					>
						{messages.noteEdit}
					</button>
					<ConfirmButton
						label={messages.noteDelete}
						confirm={messages.noteDeleteConfirm}
						busy={e.busy}
						onConfirm={() => void e.remove()}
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
}) {
	const { messages } = useDashboards();
	const { note, writer } = props;
	const e = useEditor(props.place, writer);
	const { mode } = e;
	if (mode.kind === "conflict") return <Conflict e={e} mode={mode} />;
	if (mode.kind === "write") return <Writing e={e} mode={mode} note={note} before={props.before} />;
	if (note !== undefined)
		return (
			<Reading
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
			type="button"
			className="dd-button dd-quiet dd-note-add"
			onClick={() => {
				e.setMode({ kind: "write", text: "" });
			}}
		>
			{messages.noteAdd}
		</button>
	);
}
