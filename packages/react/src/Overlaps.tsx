import type { Preview } from "@derive-to/dashboards-core";
import { ConfirmButton } from "./ConfirmButton";
import { useDashboards } from "./context";
import type { Review } from "./review";

type Overlap = Preview["overlaps"][number];

/** One widget both changed: who changed what, both titles when both renamed it, and Keep theirs. */
function Overlapped(props: {
	overlaps: readonly Overlap[];
	preview: Preview;
	who: string | undefined;
	review: Review;
	busy: boolean;
}) {
	const { messages } = useDashboards();
	const { overlaps, preview } = props;
	const [first] = overlaps;
	if (first === undefined) return null;
	const parts = [...new Set(overlaps.flatMap((o) => o.parts))];
	const yours = preview.doc.widgets[first.widget.id]?.title;
	const removed = parts.includes("removed");
	// One the draft was already moved over is the earlier version's, not of whoever published since.
	const { head, base, since } = preview;
	const isNew = head === base || since.some((c) => "widget" in c && c.widget === first.widget.id);
	return (
		<li className="dd-refused">
			<p>
				<strong>{`“${first.widget.title}”: `}</strong>
				{isNew
					? messages.alsoChanged(props.who, head, parts)
					: messages.alsoChanged(undefined, base, parts)}
			</p>
			{parts.includes("title") && yours !== undefined ? (
				<p className="dd-tile-note">{messages.bothTitles(first.widget.title, yours)}</p>
			) : null}
			<div className="dd-row">
				<ConfirmButton
					label={messages.keepTheirs(removed)}
					confirm={messages.dropForGood}
					busy={props.busy}
					onConfirm={() => void props.review.drop(...overlaps.map((o) => o.commandId))}
				/>
			</div>
		</li>
	);
}

/**
 * The overlaps to decide here, by widget. A server that names each value both changed has them
 * picked one by one (`ClashList`): what is left is a widget the person took away.
 */
function overlapsByWidget({ overlaps, clashes }: Preview): Map<string, Overlap[]> {
	const byWidget = new Map<string, Overlap[]>();
	const shown = overlaps.filter((o) => clashes === undefined || o.parts.includes("removed"));
	for (const o of shown) byWidget.set(o.widget.id, [...(byWidget.get(o.widget.id) ?? []), o]);
	return byWidget;
}

/** The person's changes to widgets someone also changed since, by widget, to keep or drop. */
export function OverlapList({ review, busy }: { review: Review; busy: boolean }) {
	const { messages, authorName } = useDashboards();
	const { preview } = review;
	if (preview === undefined) return null;
	const byWidget = overlapsByWidget(preview);
	if (byWidget.size === 0) return null;
	const author = preview.publishedBy?.author;
	const who = author === undefined ? undefined : authorName?.(author);
	return (
		<section>
			<h4>{messages.bothChanged}</h4>
			<ul className="dd-changes">
				{[...byWidget].map(([id, overlaps]) => (
					<Overlapped
						key={id}
						overlaps={overlaps}
						preview={preview}
						who={who}
						review={review}
						busy={busy}
					/>
				))}
			</ul>
		</section>
	);
}
