import {
	type CommandBody,
	commandWidget,
	type Doc,
	placementOf,
	type Tab,
} from "@derive-to/dashboards-core";
import { BoardMenu, type BoardMenuOpens } from "./BoardMenu";
import { useDashboards } from "./context";
import { DeleteIfAllowed, DiscardButton } from "./Discard";
import type { DraftEditor } from "./draft";
import { arranged, isShifted } from "./marks";

/** Whether an undone move had moved its widget, resized it, or both: from where Undo put it back. */
const howMoved = (first: CommandBody, doc: Doc) =>
	first.type === "widget.move"
		? arranged(placementOf(doc, first.id), { tab: first.tab, at: first.at })
		: undefined;

/** The title an edit is of: its widget's, or the dashboard's new one, none where that did not change. */
function titleIn(command: CommandBody, doc: Doc) {
	if (command.type === "meta.set") return command.title;
	const widget = commandWidget(command);
	const added = command.type === "widget.add" ? command.widget.title : undefined;
	return widget === undefined ? undefined : (doc.widgets[widget]?.title ?? added);
}

/** A step's edits in words, from the first of them: "moved “Hours”". */
export function stepWords(
	commands: readonly CommandBody[],
	doc: Doc,
	words: ReturnType<typeof useDashboards>["messages"],
) {
	const [first] = commands;
	if (first === undefined) return "";
	const title = titleIn(first, doc);
	const alike = commands.filter((c) => c.type === first.type).map((c) => commandWidget(c));
	const tiles = new Set(alike.filter((id) => id !== undefined)).size;
	return tiles > 1
		? words.changeCount(tiles)
		: words.undone(first.type, title, howMoved(first, doc));
}

/** What the last Undo stepped back, or Redo brought back. */
function stepText(
	step: { commands: readonly CommandBody[]; redone: boolean },
	doc: Doc,
	words: ReturnType<typeof useDashboards>["messages"],
) {
	const what = stepWords(step.commands, doc, words);
	if (what === "") return "";
	return step.redone ? words.redid(what) : words.undid(what);
}

/** The draft's state in a word or two: saving, saved, or what Undo or Redo just did. */
function SaveState({ edit, doc }: { edit: DraftEditor; doc: Doc }) {
	const { messages } = useDashboards();
	const text =
		edit.busy || (edit.unsent && !edit.retrying)
			? messages.saving
			: edit.lastStep === undefined
				? edit.status.saved && (edit.draft?.steps ?? 0) > 0
					? messages.draftSaved
					: ""
				: stepText(edit.lastStep, doc, messages);
	return (
		<span className="dd-save-state" role="status">
			{text}
		</span>
	);
}

/**
 * After a step, focus stays on the button pressed; when that one has nothing left to step
 * (the last change undone), it moves to the other, never to the page.
 */
function keepFocus(pressed: "undo" | "redo") {
	requestAnimationFrame(() => {
		const button = document.querySelector<HTMLButtonElement>(`[data-step-draft="${pressed}"]`);
		if (button?.disabled !== true) return;
		const other = pressed === "undo" ? "redo" : "undo";
		document.querySelector<HTMLElement>(`[data-step-draft="${other}"]:not(:disabled)`)?.focus();
	});
}

/** Undo and Redo across the whole draft, by button and keyboard; busy, they keep focus. */
function Steps({ edit }: { edit: DraftEditor }) {
	const { messages } = useDashboards();
	const step = (which: "undo" | "redo") => {
		// While an edit is saving a step waits its turn: it is never a press that did nothing.
		if (edit.retrying) return;
		const run = async () => {
			await (which === "undo" ? edit.undo() : edit.redo());
			keepFocus(which);
		};
		void run();
	};
	return (
		<span className="dd-steps">
			<button
				type="button"
				className="dd-button dd-quiet"
				data-step-draft="undo"
				aria-keyshortcuts="Meta+Z Control+Z"
				disabled={!edit.canUndo}
				aria-disabled={edit.retrying}
				onClick={() => {
					step("undo");
				}}
			>
				{messages.undo}
			</button>
			<button
				type="button"
				className="dd-button dd-quiet"
				data-step-draft="redo"
				aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
				disabled={!edit.canRedo}
				aria-disabled={edit.retrying}
				onClick={() => {
					step("redo");
				}}
			>
				{messages.redo}
			</button>
		</span>
	);
}

/**
 * The bar over a dashboard being edited: who sees the changes, how many there are (which opens
 * the review), Undo and Redo across the whole draft, Discard, and Review and publish. Every
 * action has a keyboard shortcut.
 */
export function EditBar(props: {
	edit: DraftEditor;
	doc: Doc;
	/** Nothing is published yet: publishing makes the first version, changed or not. */
	firstPublish: boolean;
	/** Never published: Discard deletes the dashboard, and says so. */
	unpublished?: boolean;
	/** Published, and the viewer may delete it for everyone: Delete, asked once in the bar. */
	deletable?: boolean;
	onReview: () => void;
	/** The tab shown, for what arranges it, and what the bar's menu opens. */
	tab?: Tab | undefined;
	opens?: BoardMenuOpens;
}) {
	const { messages } = useDashboards();
	const { edit, onReview } = props;
	const saved = edit.draft?.changes.filter((c) => !isShifted(c)).length ?? 0;
	// A first edit that is not saved yet is a change too.
	const count = saved === 0 && edit.unsent ? 1 : saved;
	return (
		<div className="dd-draft-bar" role="toolbar" aria-label={messages.editing}>
			<span className="dd-draft-who">{messages.editing}</span>
			<button
				type="button"
				className="dd-count"
				disabled={count === 0 || edit.retrying}
				onClick={onReview}
			>
				{count === 0 ? messages.noChangesYet : messages.changeCount(count)}
			</button>
			<SaveState edit={edit} doc={props.doc} />
			<Steps edit={edit} />
			{props.opens === undefined ? null : (
				<BoardMenu {...props.opens} edit={edit} tab={props.tab} />
			)}
			<Unsaved edit={edit} />
			<DeleteIfAllowed edit={edit} allowed={props.deletable === true} />
			<DiscardButton edit={edit} isNew={props.unpublished === true} />
			<ReviewButton
				// A first publish needs something to show: an empty new dashboard waits for a widget.
				ready={count > 0 || (props.firstPublish && Object.keys(props.doc.widgets).length > 0)}
				// Saving is no wait: the review saves what is typed before it reads.
				busy={edit.retrying}
				onReview={onReview}
			/>
		</div>
	);
}

/** Why an edit is not saved, and what can be done: send it again, or choose between two of the same thing. */
function Unsaved({ edit }: { edit: DraftEditor }) {
	const { messages } = useDashboards();
	const { asking, busy, error } = edit;
	const said =
		asking === undefined ? error : asking === "both" ? messages.draftBoth : messages.draftGone;
	return (
		<>
			{said === undefined ? null : (
				<span className="dd-draft-error" role="alert">
					{said}
				</span>
			)}
			{edit.retrying ? (
				<button
					type="button"
					className="dd-button dd-primary"
					disabled={busy}
					onClick={() => void edit.retryApply()}
				>
					{asking === undefined
						? messages.retrySave
						: asking === "both"
							? messages.keepThis
							: messages.startNewDraft}
				</button>
			) : null}
			{asking === undefined ? null : (
				<button type="button" className="dd-button" disabled={busy} onClick={edit.giveUp}>
					{asking === "both" ? messages.keepOther : messages.stopEditing}
				</button>
			)}
		</>
	);
}

/** The same, alone in a bar: under a header of the host's own, while an edit needs an answer. */
export function UnsavedBar({ edit }: { edit: DraftEditor }) {
	return edit.error === undefined && !edit.retrying ? null : (
		<div className="dd-draft-bar">
			<Unsaved edit={edit} />
		</div>
	);
}

/** Review and publish, which opens the review; nothing to review keeps it disabled. */
function ReviewButton(props: { ready: boolean; busy: boolean; onReview: () => void }) {
	const { messages } = useDashboards();
	return (
		<button
			type="button"
			className="dd-button dd-primary"
			aria-keyshortcuts="Meta+Enter Control+Enter"
			disabled={!props.ready}
			aria-disabled={props.busy}
			title={props.ready ? undefined : messages.nothingToPublish}
			onClick={props.busy ? undefined : props.onReview}
		>
			{messages.reviewAndPublish}
		</button>
	);
}
