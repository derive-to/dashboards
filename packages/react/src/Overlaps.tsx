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
	const linked = overlaps.flatMap((o) => o.dropWith ?? []);
	const drop = () =>
		props.review.drop(...new Set([...overlaps, ...linked].map((o) => o.commandId)));
	return (
		<li className="dd-refused">
			<p>
				<strong>{`“${first.widget.title}”: `}</strong>
				{messages.alsoChanged(props.who, preview.head, parts)}
			</p>
			{parts.includes("title") && yours !== undefined ? (
				<p className="dd-tile-note">{messages.bothTitles(first.widget.title, yours)}</p>
			) : null}
			{linked.length > 0 ? (
				<p>{messages.alsoDrops([...new Set(linked.flatMap((o) => o.parts))])}</p>
			) : null}
			<div className="dd-row">
				<ConfirmButton
					label={messages.keepTheirs(removed)}
					confirm={messages.dropForGood}
					busy={props.busy}
					onConfirm={() => void drop()}
				/>
			</div>
		</li>
	);
}

/** The person's changes to widgets someone also changed since, by widget, to keep or drop. */
export function OverlapList({ review, busy }: { review: Review; busy: boolean }) {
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
				{[...byWidget].map(([id, overlaps]) => (
					<Overlapped
						key={id}
						overlaps={overlaps}
						preview={preview}
						who={who}
						review={review}
						busy={busy || preview.refused.length > 0}
					/>
				))}
			</ul>
		</section>
	);
}
