import { type CommandBody, commandWidget, type Doc } from "@derive-dashboards/core";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { DiscardButton } from "./Editing";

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
	return words.undid(words.undone(first.type, title));
}

/** The draft's state in a word or two: saving, saved, or what Undo just stepped back. */
function SaveState({ edit, doc }: { edit: DraftEditor; doc: Doc }) {
	const { messages } = useDashboards();
	const text = edit.busy
		? messages.saving
		: edit.lastUndone === undefined
			? edit.status.saved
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

/** Who sees the changes, or whose proposal they came from. */
function Who({ edit, canPublish }: { edit: DraftEditor; canPublish: boolean }) {
	const { messages, authorName } = useDashboards();
	const agent = edit.draft?.proposedBy;
	const ownWords =
		agent === undefined ? messages.editing : messages.fromProposal(authorName?.(agent) ?? agent.id);
	const words = canPublish ? ownWords : messages.proposing;
	return <span className="dd-draft-who">{words}</span>;
}

/**
 * The bar over a dashboard being edited: who sees the changes (or whose proposal they came
 * from), how many there are (which opens the review), Undo and Redo across the whole draft,
 * Discard, and Review and publish. Every action has a keyboard shortcut.
 */
export function EditBar(props: {
	edit: DraftEditor;
	doc: Doc;
	/** False for an agent: no Publish, and the bar says who will. */
	canPublish: boolean;
	onReview: () => void;
}) {
	const { messages } = useDashboards();
	const { edit, onReview } = props;
	const count = edit.draft?.changes.length ?? 0;
	return (
		<div
			className="dd-draft-bar"
			role="toolbar"
			aria-label={messages.editing}
			data-proposal={edit.draft?.proposedBy !== undefined || !props.canPublish}
		>
			<Who edit={edit} canPublish={props.canPublish} />
			<button
				type="button"
				className="dd-count"
				disabled={count === 0 || !props.canPublish}
				onClick={onReview}
			>
				{count === 0 ? messages.noChangesYet : messages.changeCount(count)}
			</button>
			<SaveState edit={edit} doc={props.doc} />
			<Steps edit={edit} />
			{edit.error === undefined ? null : (
				<span className="dd-draft-error" role="alert">
					{edit.error}
				</span>
			)}
			<DiscardButton edit={edit} />
			{props.canPublish ? (
				<ReviewButton count={count} busy={edit.busy} onReview={onReview} />
			) : null}
		</div>
	);
}

/** Review and publish, which opens the review; nothing to review keeps it disabled. */
function ReviewButton(props: { count: number; busy: boolean; onReview: () => void }) {
	const { messages } = useDashboards();
	const { count } = props;
	return (
		<button
			type="button"
			className="dd-button dd-primary"
			aria-keyshortcuts="Meta+Enter Control+Enter"
			disabled={props.busy || count === 0}
			title={count === 0 ? messages.nothingToPublish : undefined}
			onClick={props.onReview}
		>
			{messages.reviewAndPublish}
		</button>
	);
}
