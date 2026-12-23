import {
	type CommandBody,
	closeGapsCommands,
	type Doc,
	type Refusal,
} from "@derive-to/dashboards-core";
import { ClashList } from "./ClashList";
import { ConfirmButton } from "./ConfirmButton";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { OverlapList } from "./Overlaps";
import { ChangeList, Panel, type Pointing } from "./Panel";
import type { Review } from "./review";

/** The refused changes in words, each once: "Moved “Tasks closed”; resized “Tasks closed”". */
function changesIn(
	refusals: readonly Refusal[],
	words: ReturnType<typeof useDashboards>["messages"],
) {
	const said = refusals.map((r) => words.undone(r.body.type, r.widget?.title));
	const unique = [...new Set(said)].join("; ");
	return unique.charAt(0).toUpperCase() + unique.slice(1);
}

/**
 * The changes to one widget that no longer apply, for one reason: what they were, why, and the
 * ways out. Drop drops them all, since dropping one alone leaves the others still refused. Put
 * the widget back is offered only when the person's draft still has the widget to put back.
 */
function Refused(props: {
	refusals: readonly Refusal[];
	review: Review;
	busy: boolean;
	canPutBack: boolean;
}) {
	const { refusals, review, busy } = props;
	const { messages } = useDashboards();
	const [refusal] = refusals;
	if (refusal === undefined) return null;
	const { widget } = refusal;
	return (
		<li className="dd-refused">
			<p>
				{/* What the change was comes first, so the person knows what Drop would lose. */}
				<strong>{changesIn(refusals, messages)}</strong>:{" "}
				{refusal.issue.code === "WIDGET_UNKNOWN" ? messages.widgetGone : refusal.issue.message}
			</p>
			<div className="dd-row">
				<ConfirmButton
					label={messages.dropChange}
					confirm={messages.dropForGood}
					busy={busy}
					onConfirm={() => void review.drop(...refusals.map((r) => r.commandId))}
				/>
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

/** Refusals grouped by widget and reason, in the order they first appear. */
function byWidget(refused: readonly Refusal[]): Refusal[][] {
	const groups = Map.groupBy(refused, (r) =>
		r.widget === undefined ? `command:${r.commandId}` : `${r.widget.id}:${r.issue.code}`,
	);
	return [...groups.values()];
}

/** The changes that no longer apply, one card per widget, each with its two ways out. */
function RefusedList({ review, edit, busy }: { review: Review; edit: DraftEditor; busy: boolean }) {
	const { messages } = useDashboards();
	const refused = byWidget(review.preview?.refused ?? []);
	if (refused.length === 0) return null;
	return (
		<section>
			<h4>{messages.cannotApply}</h4>
			<ul className="dd-changes">
				{refused.map((group) => {
					const widget = group[0]?.widget;
					return (
						<Refused
							key={group[0]?.commandId}
							refusals={group}
							review={review}
							busy={busy}
							canPutBack={widget !== undefined && edit.draft?.doc.widgets[widget.id] !== undefined}
						/>
					);
				})}
			</ul>
		</section>
	);
}

/** Gaps in the layout, closed in one action. */
function GapsLine({
	doc,
	edit,
	busy,
	onDone,
}: {
	doc: Doc | undefined;
	edit: DraftEditor;
	busy: boolean;
	/** After the gaps close: the review reads what publishing would do now. */
	onDone: () => void;
}) {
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
				onClick={() => {
					const close = async () => {
						await edit.apply(gaps, onDone);
					};
					void close();
				}}
			>
				{messages.closeGaps}
			</button>
		</p>
	);
}

/**
 * Whether a review has something to publish. A dashboard's first publish has, even a copy left
 * as it is, unless it has no widgets.
 */
/** A new dashboard with nothing on it yet: not worth a version. */
const isEmptyFirst = (preview: NonNullable<Review["preview"]>) =>
	preview.head === 0 && Object.keys(preview.doc.widgets).length === 0;

const hasNothing = (preview: Review["preview"]) =>
	preview === undefined ||
	(preview.changes.length === 0 && preview.head > 0) ||
	isEmptyFirst(preview);

/** Why Publish waits, when it does: a change to decide, or a new dashboard with nothing on it. */
function WhyHeld(props: { waiting: boolean; picking: boolean; preview: Review["preview"] }) {
	const { messages } = useDashboards();
	const { waiting, picking, preview } = props;
	if (picking) return <p className="dd-tile-note">{messages.pickFirst}</p>;
	if (waiting) return <p className="dd-tile-note">{messages.decideFirst}</p>;
	if (preview !== undefined && isEmptyFirst(preview))
		return <p className="dd-tile-note">{messages.addWidgetFirst}</p>;
	return null;
}

function PublishFoot({ review, busy }: { review: Review; busy: boolean }) {
	const { messages } = useDashboards();
	const { preview } = review;
	const waiting = (preview?.refused.length ?? 0) > 0;
	const picking = !review.settled && review.choices.left > 0;
	const nothing = hasNothing(preview);
	return (
		<footer className="dd-panel-foot">
			{review.error === undefined ? null : (
				<p className="dd-draft-error" role="alert">
					{review.error}
				</p>
			)}
			<WhyHeld waiting={waiting} picking={picking} preview={preview} />
			<button
				type="button"
				className="dd-button dd-primary"
				aria-keyshortcuts="Meta+Enter Control+Enter"
				data-publish=""
				disabled={busy || nothing || waiting || picking}
				onClick={() => void review.publish()}
			>
				{preview === undefined ? messages.publish : messages.publishVersion(preview.head + 1)}
			</button>
		</footer>
	);
}

/** Every change in the draft, or that there is nothing to publish. */
function YourChanges({ preview, onPoint }: { preview: Review["preview"] } & Pointing) {
	const { messages } = useDashboards();
	const changes = preview?.changes ?? [];
	return (
		<section>
			<h4>{messages.yourChanges}</h4>
			{preview !== undefined && changes.length === 0 && hasNothing(preview) ? (
				<p className="dd-tile-note">{messages.nothingToPublish}</p>
			) : null}
			<ChangeList changes={changes} onPoint={onPoint} />
		</section>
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
	const busy = edit.busy || edit.retrying || review.loading || review.deciding;
	// A decision writes the picks with it, so they are all made first.
	const undecided = busy || (!review.settled && review.choices.left > 0);
	return (
		<Panel title={messages.reviewTitle} onClose={props.onClose}>
			<Merged review={review} onPoint={onPoint} />
			<RefusedList review={review} edit={edit} busy={undecided} />
			<ClashList review={review} busy={busy} />
			<OverlapList review={review} busy={undecided} />
			<YourChanges preview={preview} onPoint={onPoint} />
			<GapsLine doc={preview?.doc} edit={edit} busy={busy} onDone={() => void review.open()} />
			<PublishFoot review={review} busy={busy} />
		</Panel>
	);
}
