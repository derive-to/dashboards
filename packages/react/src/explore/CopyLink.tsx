import { encodeExplore, type Widget } from "@derive-to/dashboards-core";
import { useEffect, useRef, useState } from "react";
import { useDashboards } from "../context";
import { Popover } from "../filters/popover";
import { Input } from "../primitives";

/** The most a chart's text may be for a link: past it, browsers and chat apps cut addresses. */
export const LINK_MOST = 8000;

/** What Copy link has to say: the link copied, the link to copy by hand, or that it is too large. */
type Said = { copied: true } | { byHand: string } | { tooLarge: true } | undefined;

/** "Link copied" goes after four seconds; a press says it afresh. */
function useGoes(said: Said, clear: () => void) {
	const latest = useRef(clear);
	latest.current = clear;
	useEffect(() => {
		if (said === undefined || !("copied" in said)) return;
		const wait = setTimeout(() => {
			latest.current();
		}, 4000);
		return () => {
			clearTimeout(wait);
		};
	}, [said]);
}

/**
 * Copy link: the host's link to this chart (`link`, given the chart as text) to the clipboard,
 * and "Link copied". A chart too large for a link says so in the panel it opens, and to add it
 * to a dashboard to share it; where the clipboard is refused, the panel holds the link to copy.
 */
export function CopyLink({
	widget,
	link,
}: {
	widget: Widget | undefined;
	link: (encoded: string) => string;
}) {
	const { messages } = useDashboards();
	const [said, setSaid] = useState<Said>();
	const button = useRef<HTMLButtonElement>(null);
	useGoes(said, () => {
		setSaid(undefined);
	});
	const copy = async () => {
		if (widget === undefined) return;
		const encoded = encodeExplore(widget);
		if (encoded.length > LINK_MOST) {
			setSaid({ tooLarge: true });
			return;
		}
		const url = link(encoded);
		try {
			await navigator.clipboard.writeText(url);
			setSaid({ copied: true });
		} catch {
			setSaid({ byHand: url });
		}
	};
	const panel = said !== undefined && !("copied" in said) ? said : undefined;
	return (
		<span className="dd-share">
			<button
				ref={button}
				type="button"
				className="dd-button dd-quiet"
				aria-disabled={widget === undefined}
				onClick={() => void copy()}
			>
				{messages.exploreCopyLink}
			</button>
			<span className="dd-share-said" role="status">
				{said !== undefined && "copied" in said ? messages.exploreLinkCopied : ""}
			</span>
			<Popover
				anchor={button}
				open={panel !== undefined}
				onClose={() => {
					setSaid(undefined);
				}}
				label={messages.exploreCopyLink}
				className="dd-explore-panel dd-explore-link"
			>
				{panel !== undefined && "byHand" in panel ? (
					<>
						<p className="dd-explore-panel-line">{messages.exploreCopyByHand}</p>
						<Input
							className="dd-share-link"
							readOnly
							value={panel.byHand}
							aria-label={messages.exploreCopyLink}
							onFocus={(event) => {
								event.currentTarget.select();
							}}
						/>
					</>
				) : (
					<p className="dd-explore-panel-line" role="alert">
						{messages.exploreTooLarge}
					</p>
				)}
			</Popover>
		</span>
	);
}
