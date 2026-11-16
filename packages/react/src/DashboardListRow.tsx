import type { DashboardListResponse } from "@derive-to/dashboards-core";
import type { MouseEvent } from "react";
import { useDashboards } from "./context";

/** A click a link would follow itself: a modified or middle click opens a new tab as usual. */
const plainClick = (event: MouseEvent) =>
	event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/**
 * One row: the dashboard's name, Draft for the viewer's unpublished one, and its description.
 * With `href` it is a link, so Cmd-click and middle-click open a new tab while a plain click
 * still goes to `onOpen`; without one it is a button. Draft and the description describe the
 * row; its name stays the dashboard's.
 */
export function Row(props: {
	d: DashboardListResponse["dashboards"][number];
	href: string | undefined;
	current: boolean;
	describedBy: string;
	onOpen: (id: string) => void;
}) {
	const { d, href, describedBy, onOpen } = props;
	const { messages } = useDashboards();
	const shared = {
		className: "dd-list-open",
		"aria-label": d.title,
		"aria-describedby":
			d.unpublished === true || d.description !== undefined ? describedBy : undefined,
		"aria-current": props.current ? ("page" as const) : undefined,
	};
	const body = (
		<>
			<span className="dd-list-name">
				<span className="dd-list-title">{d.title}</span>
				{d.unpublished === true ? <em>{messages.unpublished}</em> : null}
			</span>
			{d.description === undefined ? null : <span className="dd-list-desc">{d.description}</span>}
		</>
	);
	return href === undefined ? (
		<button
			type="button"
			{...shared}
			onClick={() => {
				onOpen(d.id);
			}}
		>
			{body}
		</button>
	) : (
		<a
			href={href}
			{...shared}
			onClick={(event) => {
				if (event.defaultPrevented || !plainClick(event)) return;
				event.preventDefault();
				onOpen(d.id);
			}}
		>
			{body}
		</a>
	);
}
