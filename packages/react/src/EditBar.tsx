import { type CommandBody, commandWidget, type Doc, placementOf } from "@derive-dashboards/core";
import { useDashboards } from "./context";
import { DiscardButton } from "./Discard";
import type { DraftEditor } from "./draft";
import { arranged, isShifted } from "./marks";

/** Whether an undone move had moved its widget, resized it, or both: from where Undo put it back. */
const howMoved = (first: CommandBody, doc: Doc) =>
	first.type === "widget.move"
		? arranged(placementOf(doc, first.id), { tab: first.tab, at: first.at })
		: undefined;

/** What the last Undo stepped back, in words, from its first command. */
function undoneText(
	undone: readonly CommandBody[],
	doc: Doc,
	words: ReturnType<typeof useDashboards>["messages"],
) {
	const [first] = undone;
	if (first === undefined) return "";
	const widget = commandWidget(first);
	const title =
		widget === undefined
			? undefined
			: (doc.widgets[widget]?.title ??
				(first.type === "widget.add" ? first.widget.title : undefined));
	return words.undid(words.undone(first.type, title, howMoved(first, doc)));
}

/** The draft's state in a word or two: saving, saved, or what Undo just stepped back. */
function SaveState({ edit, doc }: { edit: DraftEditor; doc: Doc }) {
	const { messages } = useDashboards();
	const text = edit.busy
		? messages.saving
		: edit.lastUndone === undefined
			? edit.status.saved && (edit.draft?.steps ?? 0) > 0
				? messages.draftSaved
				: ""
			: undoneText(edit.lastUndone, doc, messages);
	return (
		<span className="dd-save-state" role="status">
			{text}
		</span>
	);
}

/** Undo and Redo across the whole draft, by button and keyboard. */
function Steps({ edit }: { edit: DraftEditor }) {
	const { messages } = useDashboards();
	return (
		<span className="dd-steps">
			<button
				type="button"
				className="dd-button dd-quiet"
				aria-keyshortcuts="Meta+Z Control+Z"
				disabled={edit.busy || !edit.canUndo}
				onClick={() => void edit.undo()}
			>
				{messages.undo}
			</button>
			<button
				type="button"
				className="dd-button dd-quiet"
				aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
				disabled={edit.busy || !edit.canRedo}
				onClick={() => void edit.redo()}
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
	onReview: () => void;
}) {
	const { messages } = useDashboards();
	const { edit, onReview } = props;
	const count = edit.draft?.changes.filter((c) => !isShifted(c)).length ?? 0;
	return (
		<div className="dd-draft-bar" role="toolbar" aria-label={messages.editing}>
			<span className="dd-draft-who">{messages.editing}</span>
			<button type="button" className="dd-count" disabled={count === 0} onClick={onReview}>
				{count === 0 ? messages.noChangesYet : messages.changeCount(count)}
			</button>
			<SaveState edit={edit} doc={props.doc} />
			<Steps edit={edit} />
			{edit.error === undefined ? null : (
				<span className="dd-draft-error" role="alert">
					{edit.error}
				</span>
			)}
			<DiscardButton edit={edit} isNew={props.unpublished === true} />
			<ReviewButton ready={count > 0 || props.firstPublish} busy={edit.busy} onReview={onReview} />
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
			disabled={props.busy || !props.ready}
			title={props.ready ? undefined : messages.nothingToPublish}
			onClick={props.onReview}
		>
			{messages.reviewAndPublish}
		</button>
	);
}
