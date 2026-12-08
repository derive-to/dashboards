import { type DataElement, type PageMap, readPage } from "../fill/html";
import { type Edit, splice } from "../fill/splice";
import { escapeAttribute } from "../fill/write";
import { CHART, PART } from "../format";

/** Whether a page may hold what serving changes: a data element, or a page script tag of its own. */
const MAY_CHANGE = /<dd-(?:chart|value)|page\.global\.js|data-dd\s*=/iu;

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
 * name needs a role to be read out, so a named chart is a figure. What the author wrote is kept.
 */
function gained(element: DataElement, id: string): string {
	const title = titleOf(element);
	const named = has(element, "aria-label") || has(element, "aria-labelledby");
	const anchor = has(element, "data-anchor") ? "" : ` data-anchor="${escapeAttribute(id)}"`;
	const label = named || title === undefined ? "" : ` aria-label="${escapeAttribute(title)}"`;
	const role = (named || label !== "") && !has(element, "role") ? ` role="figure"` : "";
	return `${anchor}${role}${label}`;
}

/** The edit that marks a chart, where it has an id to be marked by and anything to gain. */
function marks(element: DataElement, html: string): Edit[] {
	const { id, inner } = element;
	if (inner === undefined || id === undefined || id.trim() === "") return [];
	const added = gained(element, id);
	// Just inside the start tag's end: `inner` starts after its `>`, which a tag written as
	// self-closing has a slash before.
	const at = html[inner.start - 2] === "/" ? inner.start - 2 : inner.start - 1;
	return added === "" ? [] : [{ span: { start: at, end: at }, text: added }];
}

/** A script as a tag in the page: an end tag inside it is written so it does not end the tag. */
const inline = (code: string) =>
	`<script data-dd="${PART.runtime}">${code.replaceAll(/<\/(script)/giu, "<\\/$1")}</script>`;

/**
 * The page's script, where it has a data element to draw: the plugin's scripts in place of a
 * tag of the page's own (a frame's content policy would refuse the CDN's), else where its head
 * ends. A page with no data element loads no script, and loses a tag it has.
 */
function loaded(map: PageMap, scripts: readonly string[]): Edit[] {
	const text = map.elements.length === 0 ? "" : scripts.map((code) => inline(code)).join("");
	if (map.runtime !== undefined) return [{ span: map.runtime.span, text }];
	const at = { start: map.runtimeAt, end: map.runtimeAt };
	return text === "" ? [] : [{ span: at, text }];
}

/**
 * A data page as open-artifact serves it, never as it is stored: with the page script written
 * into it (`scripts`, in order) in place of its own tag, and with each chart marked to take
 * comments. Every other byte is the stored page's, and a page that holds no data element is
 * the stored page whole: only a page that draws carries the script.
 */
export function servedPage(html: string, scripts: readonly string[] = []): string {
	if (!MAY_CHANGE.test(html)) return html;
	const map = readPage(html);
	const charts = map.elements.filter((e) => e.tag === CHART).flatMap((e) => marks(e, html));
	const edits = [...loaded(map, scripts), ...charts];
	return edits.length === 0 ? html : splice(html, edits);
}
