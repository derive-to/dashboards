import {
	type CommandBody,
	closeGapsCommands,
	type Doc,
	type Refusal,
} from "@derive-to/dashboards-core";
import { useState } from "react";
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

/** The server can move a draft forward only once all its refusals are resolved. */
function RefusedList({ review, edit, busy }: { review: Review; edit: DraftEditor; busy: boolean }) {
	const { messages } = useDashboards();
	const [restore, setRestore] = useState<string[]>([]);
	const groups = byWidget(review.preview?.refused ?? []);
	if (groups.length === 0) return null;
	const many = groups.length > 1;
	const drop = groups.flatMap((group) => {
		const first = group[0];
		return first?.issue.code === "WIDGET_UNKNOWN" &&
			first.widget &&
			restore.includes(first.widget.id)
			? []
			: group.map((r) => r.commandId);
	});
	return (
		<section>
			<h4>{messages.cannotApply}</h4>
			<ul className="dd-changes">
				{groups.map((group) => {
					const first = group[0];
					if (!first) return null;
					const missing = first.issue.code === "WIDGET_UNKNOWN";
					const widget = first.widget;
					const back = missing && widget && edit.draft?.doc.widgets[widget.id] ? widget : undefined;
					return (
						<li className="dd-refused" key={first.commandId}>
							<p>
								<strong>{changesIn(group, messages)}</strong>:{" "}
								{missing ? messages.widgetGone : first.issue.message}
							</p>
							{back === undefined ? null : many ? (
								<label className="dd-row">
									<input
										type="checkbox"
										checked={restore.includes(back.id)}
										disabled={busy}
										onChange={(e) => {
											setRestore(
												e.target.checked
													? [...restore, back.id]
													: restore.filter((id) => id !== back.id),
											);
										}}
									/>
									{messages.putBack} · {back.title}
								</label>
							) : (
								<button
									type="button"
									className="dd-button"
									disabled={busy}
									onClick={() => void review.putBack(back.id)}
								>
									{messages.putBack}
								</button>
							)}
						</li>
					);
				})}
			</ul>
			<ConfirmButton
				key={JSON.stringify(restore)}
				label={many ? messages.resolveChanges(restore.length, drop.length) : messages.dropChange}
				confirm={many ? messages.confirmChanges : messages.dropForGood}
				busy={busy}
				onConfirm={() => void (many ? review.decide({ drop, restore }) : review.drop(...drop))}
			/>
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
function WhyHeld({ waiting, preview }: { waiting: boolean; preview: Review["preview"] }) {
	const { messages } = useDashboards();
	if (waiting) return <p className="dd-tile-note">{messages.decideFirst}</p>;
	if (preview !== undefined && isEmptyFirst(preview))
		return <p className="dd-tile-note">{messages.addWidgetFirst}</p>;
	return null;
}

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
			<WhyHeld waiting={waiting} preview={preview} />
			<button
				type="button"
				className="dd-button dd-primary"
				aria-keyshortcuts="Meta+Enter Control+Enter"
				data-publish=""
				disabled={busy || nothing || waiting}
				onClick={() => void review.publish()}
			>
				{preview === undefined ? messages.publish : messages.publishVersion(preview.head + 1)}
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
	const busy = edit.busy || edit.retrying || review.loading || review.deciding;
	return (
		<Panel title={messages.reviewTitle} onClose={props.onClose}>
			<Merged review={review} onPoint={onPoint} />
			<RefusedList
				key={JSON.stringify(preview, ["generation", "revision", "head"])}
				review={review}
				edit={edit}
				busy={busy}
			/>
			<OverlapList review={review} busy={busy} />
			<section>
				<h4>{messages.yourChanges}</h4>
				{preview !== undefined && preview.changes.length === 0 && hasNothing(preview) ? (
					<p className="dd-tile-note">{messages.nothingToPublish}</p>
				) : null}
				<ChangeList changes={preview?.changes ?? []} onPoint={onPoint} />
			</section>
			<GapsLine doc={preview?.doc} edit={edit} busy={busy} onDone={() => void review.open()} />
			<PublishFoot review={review} busy={busy} />
		</Panel>
	);
}
