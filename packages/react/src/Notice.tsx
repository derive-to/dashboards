import { useEffect } from "react";
import { useDashboards } from "./context";

/** What just went live: the new version and how many changes, or the version it restored. */
export type JustPublished =
	| { version: number; changes: number }
	| { version: number; restored: number };

const SHOWN_MS = 10_000;

/**
 * A short notice after a publish: the version and how many changes, Undo (which restores the
 * version before as the next one, so nothing is lost) and View in history. It goes by itself.
 */
export function PublishedNotice(props: {
	published: JustPublished;
	canUndo: boolean;
	busy?: boolean;
	retrying?: boolean;
	onUndo: () => void;
	onHistory: () => void;
	onDismiss: () => void;
	/** Why Undo did not work, when it did not. */
	error?: string | undefined;
}) {
	const { messages } = useDashboards();
	const { onDismiss } = props;
	useEffect(() => {
		if (props.busy === true || props.retrying === true) return;
		const timer = setTimeout(onDismiss, SHOWN_MS);
		return () => {
			clearTimeout(timer);
		};
	}, [onDismiss, props.busy, props.retrying]);
	return (
		<div className="dd-notice" role="status">
			<span>
				{"restored" in props.published
					? messages.restoredAs(props.published.restored, props.published.version)
					: messages.published(props.published.version, props.published.changes)}
			</span>
			{props.error === undefined ? null : (
				<span className="dd-draft-error" role="alert">
					{props.error}
				</span>
			)}
			{props.canUndo ? (
				<button
					type="button"
					className="dd-button dd-quiet"
					disabled={props.busy}
					onClick={props.onUndo}
				>
					{props.retrying === true ? messages.retrySave : messages.undo}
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
