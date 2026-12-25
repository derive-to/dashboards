import { type RefObject, useLayoutEffect, useRef } from "react";
import { lazyPart } from "./lazy";
import type { StripProps } from "./tabs/actions";
import { onTabKey } from "./tabs/keys";

/**
 * Keeps the picked tab in sight in a strip wider than its room: scrolled along the strip alone,
 * never the page, when the tab changes or the strip's room does (a side panel opening).
 */
function useTabInSight(strip: RefObject<HTMLDivElement | null>, current: string) {
	useLayoutEffect(() => {
		const box = strip.current;
		if (box === null) return;
		const show = () => {
			const tab = [...box.querySelectorAll<HTMLElement>('[role="tab"]')].find(
				(each) => each.dataset["tab"] === current,
			);
			if (tab === undefined) return;
			const start = tab.offsetLeft - box.offsetLeft;
			const end = start + tab.offsetWidth;
			if (start < box.scrollLeft) box.scrollLeft = start;
			else if (end > box.scrollLeft + box.clientWidth) box.scrollLeft = end - box.clientWidth;
		};
		show();
		if (typeof ResizeObserver === "undefined") return;
		const watch = new ResizeObserver(show);
		watch.observe(box);
		return () => {
			watch.disconnect();
		};
	}, [strip, current]);
}

/** The tabs as a reader sees them: those with something on them, and none when that is one. */
function ReadTabs({ doc, current, onSelect }: Pick<StripProps, "doc" | "current" | "onSelect">) {
	const strip = useRef<HTMLDivElement>(null);
	useTabInSight(strip, current.id);
	const tabs = doc.tabs.filter((t) => t.layout.length > 0 || t.id === current.id);
	if (tabs.length < 2) return null;
	return (
		<div
			ref={strip}
			className="dd-tabs"
			role="tablist"
			aria-label={doc.meta.title}
			onKeyDown={onTabKey}
		>
			{tabs.map((t) => (
				<button
					key={t.id}
					type="button"
					role="tab"
					data-tab={t.id}
					aria-selected={t.id === current.id}
					tabIndex={t.id === current.id ? 0 : -1}
					onClick={() => {
						onSelect(t.id);
					}}
				>
					{t.title}
				</button>
			))}
		</div>
	);
}

/**
 * The tabs while editing. Only an editor opens them, so their module is loaded when editing
 * starts and a reader never downloads it; until it has come, the tabs are drawn as a reader's.
 */
const EditTabs = lazyPart<StripProps>(
	async () => (await import("./tabs/EditTabs")).EditTabs,
	ReadTabs,
);

/**
 * The tab strip. A reader sees the tabs (none for one tab); an editor can also add a tab, and
 * rename, move or remove each one from its menu. Every change is a draft command, so Undo,
 * Redo and the review list cover it.
 */
export function TabStrip(props: StripProps) {
	const reading = props.edit.draft === undefined || props.readOnly === true;
	return reading ? <ReadTabs {...props} /> : <EditTabs {...props} />;
}
