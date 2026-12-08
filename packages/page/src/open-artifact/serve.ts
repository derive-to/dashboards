import { type DataElement, readPage } from "../fill/html";
import { type Edit, splice } from "../fill/splice";
import { escapeAttribute } from "../fill/write";
import { CHART } from "../format";

/** Whether a page may hold what serving changes: a chart, or a page script tag of its own. */
const MAY_CHANGE = /<dd-chart|page\.global\.js|data-dd=/iu;

/** A chart's widget title, where its widget reads and has one. */
function titleOf(element: DataElement): string | undefined {
	try {
		const widget: unknown = JSON.parse(element.widgets[0]?.text ?? "");
		const title =
			typeof widget === "object" && widget !== null && "title" in widget ? widget.title : undefined;
		return typeof title === "string" && title.trim() !== "" ? title : undefined;
	} catch {
		return undefined;
	}
}

/** Whether an attribute is on an element as written. */
const has = (element: DataElement, name: string) => name in element.attributes;

/**
 * What a chart's start tag gains as it is served, so a reader can comment on the chart and the
 * comment names it: `data-anchor` (open-artifact's mark for an element that takes comments),
 * its id, and the widget's title as the chart's name. open-artifact names an anchored element
 * by its `aria-label`, else by its text, which for a chart starts with its widget's JSON. A
 * name needs a role to be read out, so the chart is a figure. What the author wrote is kept.
 */
function gained(element: DataElement, id: string): string {
	const title = titleOf(element);
	const named = has(element, "aria-label") || has(element, "aria-labelledby");
	const anchor = has(element, "data-anchor") ? "" : ` data-anchor="${escapeAttribute(id)}"`;
	if (title === undefined || named) return anchor;
	const role = has(element, "role") ? "" : ` role="figure"`;
	return `${anchor}${role} aria-label="${escapeAttribute(title)}"`;
}

/** The edit that marks a chart, where it has an id to be marked by and anything to gain. */
function marks(element: DataElement): Edit[] {
	const { id, inner } = element;
	if (inner === undefined || id === undefined || id.trim() === "") return [];
	const added = gained(element, id);
	// Just inside the start tag's end: `inner` starts after its `>`.
	const at = inner.start - 1;
	return added === "" ? [] : [{ span: { start: at, end: at }, text: added }];
}

/**
 * A data page as open-artifact serves it, never as it is stored: without its own page script
 * tag (the plugin loads the script, and a frame's content policy would refuse the CDN's), and
 * with each chart marked to take comments. Every other byte is the stored page's.
 */
export function servedPage(html: string): string {
	if (!MAY_CHANGE.test(html)) return html;
	const map = readPage(html);
	const runtime = map.runtime === undefined ? [] : [{ span: map.runtime.span, text: "" }];
	const charts = map.elements.filter((e) => e.tag === CHART).flatMap((e) => marks(e));
	return runtime.length + charts.length === 0 ? html : splice(html, [...runtime, ...charts]);
}
