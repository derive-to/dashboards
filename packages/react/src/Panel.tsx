import { type Change, changedWidget } from "@derive-to/dashboards-core";
import { type ReactNode, useEffect, useRef } from "react";
import { useDashboards } from "./context";
import { isShifted } from "./marks";

/** Where a row of the review points: the tile it is about, lit up on hover or focus and on click. */
export type Pointing = { onPoint: (widget?: string) => void };

/**
 * Focus moves to a panel's heading when it opens, so the keyboard and a phone's screen go to
 * it, and back to what had it (the button that opened it) when it closes.
 */
function useFocusOnOpen() {
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => {
		const before = document.activeElement;
		// In a host's own panel the dashboard is elsewhere on the page.
		const root = heading.current?.closest(".dd-dashboard") ?? document;
		heading.current?.focus();
		heading.current?.scrollIntoView?.({ block: "nearest" });
		return () => {
			if (before instanceof HTMLElement && before.isConnected) {
				before.focus();
				return;
			}
			// The button that opened it went with what it did (Publish, Discard): focus goes to what
			// came in its place once it is drawn, the notice or the Edit button.
			requestAnimationFrame(() => {
				root.querySelector<HTMLElement>("[data-focus-after]")?.focus();
			});
		};
	}, []);
	return heading;
}

/** The side panel review and history open in: a title, a close button, its body. */
export function Panel(props: { title: string; onClose: () => void; children: ReactNode }) {
	const { messages } = useDashboards();
	const heading = useFocusOnOpen();
	// A decision takes its own button away: focus comes back to the panel, not the page.
	const onBlur = () => {
		requestAnimationFrame(() => {
			if (document.activeElement === document.body) heading.current?.focus();
		});
	};
	return (
		<aside className="dd-panel" aria-label={props.title} onBlur={onBlur}>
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
	const shifted = changes.filter((c) => isShifted(c)).length;
	return (
		<ul className="dd-changes">
			{changes
				.filter((c) => !isShifted(c))
				.map((change, i) => {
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
								onClick={() => {
									onPoint(widget);
								}}
							>
								{messages.change(change)}
							</button>
						</li>
					);
				})}
			{shifted === 0 ? null : (
				<li className="dd-tile-note" data-kind="shifted">
					{messages.shifted(shifted)}
				</li>
			)}
		</ul>
	);
}
