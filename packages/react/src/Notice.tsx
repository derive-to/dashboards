import { useEffect } from "react";
import { useDashboards } from "./context";

/** What just went live: the new version and how many changes, for the notice after a publish. */
export type JustPublished = { version: number; changes: number };

const SHOWN_MS = 10_000;

/**
 * A short notice after a publish: the version and how many changes, Undo (which restores the
 * version before as the next one, so nothing is lost) and View in history. It goes by itself.
 */
export function PublishedNotice(props: {
	published: JustPublished;
	canUndo: boolean;
	onUndo: () => void;
	onHistory: () => void;
	onDismiss: () => void;
}) {
	const { messages } = useDashboards();
	const { onDismiss } = props;
	useEffect(() => {
		const timer = setTimeout(onDismiss, SHOWN_MS);
		return () => {
			clearTimeout(timer);
		};
	}, [onDismiss]);
	return (
		<div className="dd-notice" role="status">
			<span>{messages.published(props.published.version, props.published.changes)}</span>
			{props.canUndo ? (
				<button type="button" className="dd-button dd-quiet" onClick={props.onUndo}>
					{messages.undo}
				</button>
			) : null}
			<button type="button" className="dd-button dd-quiet" onClick={props.onHistory}>
				{messages.viewInHistory}
			</button>
			<button
				type="button"
				className="dd-button dd-quiet"
				aria-label={messages.dismiss}
				onClick={onDismiss}
			>
				×
			</button>
		</div>
	);
}
