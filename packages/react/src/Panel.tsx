import { type Change, changedWidget } from "@derive-dashboards/core";
import { type ReactNode, useEffect, useRef } from "react";
import { useDashboards } from "./context";

/** Where a row of the review points: the tile it is about, lit up on hover and scrolled to on click. */
export type Pointing = { onPoint: (widget?: string) => void };

/**
 * Focus moves to a panel's heading when it opens, so the keyboard and a phone's screen go to
 * it, and back to what had it (the button that opened it) when it closes.
 */
function useFocusOnOpen() {
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => {
		const before = document.activeElement;
		heading.current?.focus();
		heading.current?.scrollIntoView?.({ block: "nearest" });
		return () => {
			if (before instanceof HTMLElement && before.isConnected) before.focus();
		};
	}, []);
	return heading;
}

/** The side panel review and history open in: a title, a close button, its body. */
export function Panel(props: { title: string; onClose: () => void; children: ReactNode }) {
	const { messages } = useDashboards();
	const heading = useFocusOnOpen();
	return (
		<aside className="dd-panel" aria-label={props.title}>
			<header className="dd-panel-head">
				<h3 ref={heading} tabIndex={-1}>
					{props.title}
				</h3>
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
