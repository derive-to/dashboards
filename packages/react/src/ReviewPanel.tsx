import {
	type CommandBody,
	closeGapsCommands,
	type Doc,
	type Preview,
	type Refusal,
} from "@derive-dashboards/core";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { ChangeList, Panel, type Pointing } from "./Panel";
import type { Review } from "./review";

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

type Overlap = Preview["overlaps"][number];

/** The person's changes to widgets someone also changed since, by widget, to keep or drop. */
function OverlapList({ review, busy }: { review: Review; busy: boolean }) {
	const { messages, authorName } = useDashboards();
	const { preview } = review;
	const byWidget = new Map<string, Overlap[]>();
	for (const o of preview?.overlaps ?? [])
		byWidget.set(o.widget.id, [...(byWidget.get(o.widget.id) ?? []), o]);
	if (preview === undefined || byWidget.size === 0) return null;
	const author = preview.publishedBy?.author;
	const who = author === undefined ? undefined : authorName?.(author);
	return (
		<section>
			<h4>{messages.bothChanged}</h4>
			<ul className="dd-changes">
				{[...byWidget.values()].map((overlaps) => {
					const [first] = overlaps;
					if (first === undefined) return null;
					return (
						<li key={first.widget.id} className="dd-refused">
							<p>
								<strong>{`“${first.widget.title}” `}</strong>
								{messages.alsoChanged(who, preview.head)}
							</p>
							<div className="dd-row">
								<button
									type="button"
									className="dd-button"
									disabled={busy}
									onClick={() => void review.drop(...overlaps.map((o) => o.commandId))}
								>
									{messages.dropMine(overlaps.length)}
								</button>
							</div>
						</li>
					);
				})}
			</ul>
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
 * of a newer version, who published it and what changed since, each change of the
 * person's that no longer applies, to drop or to put its widget back, and each widget both
 * changed, where the person's change applies on top unless they drop it; gaps the layout has,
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
			<OverlapList review={review} busy={busy} />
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
