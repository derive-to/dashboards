import {
	type Change,
	type CommandBody,
	changedWidget,
	closeGapsCommands,
	type Doc,
	type Refusal,
} from "@derive-dashboards/core";
import type { ReactNode } from "react";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import type { Review } from "./review";

/** Where a row of the review points: the tile it is about, lit up on hover and scrolled to on click. */
export type Pointing = { onPoint: (widget?: string) => void };

/** The side panel every review, history and proposal opens in: a title, a close button, its body. */
export function Panel(props: { title: string; onClose: () => void; children: ReactNode }) {
	const { messages } = useDashboards();
	return (
		<aside className="dd-panel" aria-label={props.title}>
			<header className="dd-panel-head">
				<h3>{props.title}</h3>
				<button
					type="button"
					className="dd-button dd-quiet"
					aria-keyshortcuts="Escape"
					onClick={props.onClose}
				>
					{messages.close}
				</button>
			</header>
			{props.children}
		</aside>
	);
}

/** Changes as a list, each pointing at its tile. */
export function ChangeList({ changes, onPoint }: { changes: readonly Change[] } & Pointing) {
	const { messages } = useDashboards();
	return (
		<ul className="dd-changes">
			{changes.map((change, i) => {
				const widget = changedWidget(change);
				return (
					<li key={`${change.kind}-${widget ?? String(i)}`} data-kind={change.kind}>
						<button
							type="button"
							onMouseEnter={() => {
								onPoint(widget);
							}}
							onFocus={() => {
								onPoint(widget);
							}}
							onMouseLeave={() => {
								onPoint();
							}}
						>
							{messages.change(change)}
						</button>
					</li>
				);
			})}
		</ul>
	);
}

/**
 * One change that no longer applies: what it was, why, and the ways out. Put the widget back
 * is offered only when the person's draft still has the widget to put back.
 */
function Refused(props: { refusal: Refusal; review: Review; busy: boolean; canPutBack: boolean }) {
	const { refusal, review, busy } = props;
	const { messages } = useDashboards();
	const { widget } = refusal;
	return (
		<li className="dd-refused">
			<p>
				{widget === undefined ? null : <strong>{`“${widget.title}” `}</strong>}
				{refusal.issue.code === "WIDGET_UNKNOWN" ? messages.widgetGone : refusal.issue.message}
			</p>
			<div className="dd-row">
				<button
					type="button"
					className="dd-button"
					disabled={busy}
					onClick={() => void review.drop(refusal.commandId)}
				>
					{messages.dropChange}
				</button>
				{widget === undefined || !props.canPutBack ? null : (
					<button
						type="button"
						className="dd-button"
						disabled={busy}
						onClick={() => void review.putBack(widget.id)}
					>
						{messages.putBack}
					</button>
				)}
			</div>
		</li>
	);
}

/** The moves that close every side gap, on every tab, as one edit; empty when there are none. */
const gapCommands = (doc: Doc): CommandBody[] => doc.tabs.flatMap((tab) => closeGapsCommands(tab));

/** Who published the version a merge is on top of, and what they changed since the draft started. */
function Merged({ review, onPoint }: { review: Review } & Pointing) {
	const { messages, authorName } = useDashboards();
	const { preview, moved } = review;
	if (preview === undefined || preview.head === preview.base) return null;
	const author = preview.publishedBy?.author;
	return (
		<section className="dd-merge" role="status">
			<p>
				{moved === undefined
					? messages.mergedOver(
							author === undefined ? undefined : authorName?.(author),
							preview.head,
						)
					: messages.headMoved(moved.to, author === undefined ? undefined : authorName?.(author))}
			</p>
			{preview.since.length === 0 ? null : (
				<>
					<h4>{messages.sinceYouStarted}</h4>
					<ChangeList changes={preview.since} onPoint={onPoint} />
				</>
			)}
		</section>
	);
}

/** The changes that no longer apply, each with its two ways out. */
function RefusedList({ review, edit, busy }: { review: Review; edit: DraftEditor; busy: boolean }) {
	const { messages } = useDashboards();
	const refused = review.preview?.refused ?? [];
	if (refused.length === 0) return null;
	return (
		<section>
			<h4>{messages.cannotApply}</h4>
			<ul className="dd-changes">
				{refused.map((r) => (
					<Refused
						key={r.commandId}
						refusal={r}
						review={review}
						busy={busy}
						canPutBack={
							r.widget !== undefined && edit.draft?.doc.widgets[r.widget.id] !== undefined
						}
					/>
				))}
			</ul>
		</section>
	);
}

/** Gaps in the layout, closed in one action. */
function GapsLine({ doc, edit, busy }: { doc: Doc | undefined; edit: DraftEditor; busy: boolean }) {
	const { messages } = useDashboards();
	const gaps = doc === undefined ? [] : gapCommands(doc);
	if (gaps.length === 0) return null;
	return (
		<p className="dd-row">
			<span>{messages.layoutGaps}</span>
			<button
				type="button"
				className="dd-button"
				disabled={busy}
				onClick={() => void edit.apply(gaps)}
			>
				{messages.closeGaps}
			</button>
		</p>
	);
}

/** Publish, which sends the version reviewed; held while a change waits to be decided. */
/**
 * Whether a review has something to publish. A dashboard's first publish always has, even a
 * copy left as it is.
 */
const hasNothing = (preview: Review["preview"]) =>
	preview === undefined || (preview.changes.length === 0 && preview.head > 0);

function PublishFoot({ review, busy }: { review: Review; busy: boolean }) {
	const { messages } = useDashboards();
	const { preview } = review;
	const waiting = (preview?.refused.length ?? 0) > 0;
	const nothing = hasNothing(preview);
	return (
		<footer className="dd-panel-foot">
			{review.error === undefined ? null : (
				<p className="dd-draft-error" role="alert">
					{review.error}
				</p>
			)}
			{waiting ? <p className="dd-tile-note">{messages.decideFirst}</p> : null}
			<button
				type="button"
				className="dd-button dd-primary"
				aria-keyshortcuts="Meta+Enter Control+Enter"
				disabled={busy || nothing || waiting}
				onClick={() => void review.publish()}
			>
				{messages.publishVersion((preview?.head ?? 0) + 1)}
			</button>
		</footer>
	);
}

/**
 * The review before publishing: every change in the draft, each pointing at its tile; on top
 * of a newer version, who published it and what changed since, and each change of the
 * person's that no longer applies, to drop or to put its widget back; gaps the layout has,
 * closed in one action; and Publish, which sends the version reviewed.
 */
export function ReviewPanel(
	props: { review: Review; edit: DraftEditor; onClose: () => void } & Pointing,
) {
	const { messages } = useDashboards();
	const { review, edit, onPoint } = props;
	const { preview } = review;
	const busy = edit.busy || review.loading;
	return (
		<Panel title={messages.reviewTitle} onClose={props.onClose}>
			<Merged review={review} onPoint={onPoint} />
			<RefusedList review={review} edit={edit} busy={busy} />
			<section>
				<h4>{messages.yourChanges}</h4>
				{preview !== undefined && preview.changes.length === 0 ? (
					<p className="dd-tile-note">{messages.nothingToPublish}</p>
				) : null}
				<ChangeList changes={preview?.changes ?? []} onPoint={onPoint} />
			</section>
			<GapsLine doc={preview?.doc} edit={edit} busy={busy} />
			<PublishFoot review={review} busy={busy} />
		</Panel>
	);
}
