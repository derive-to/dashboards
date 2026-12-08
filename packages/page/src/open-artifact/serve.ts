import { type DataElement, type PageMap, readPage } from "../fill/html";
import { type Edit, splice } from "../fill/splice";
import { escapeAttribute } from "../fill/write";
import { CHART, PART } from "../format";

/** Whether a page may hold a data element: the only page serving changes. */
const MAY_DRAW = /<dd-(?:chart|value)/iu;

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
	const anchor = has(element, "data-anchor") ? "" : ` data-anchor="${escapeAttribute(id)}"`;
	// Beside an `aria-labelledby` too: that one still names the chart to a reader, and the
	// label is what open-artifact quotes, which reads no other name.
	const label =
		has(element, "aria-label") || title === undefined
			? ""
			: ` aria-label="${escapeAttribute(title)}"`;
	const named = has(element, "aria-label") || has(element, "aria-labelledby") || label !== "";
	const role = named && !has(element, "role") ? ` role="figure"` : "";
	return `${anchor}${role}${label}`;
}

/**
 * The edit that marks a chart, where it has an id to be marked by and anything to gain:
 * straight after its tag's name, before whatever its author wrote, so nothing written there
 * (a slash, an attribute with no quotes round it) can take the marks into itself.
 */
function marks(element: DataElement): Edit[] {
	const { id, open } = element;
	if (open === undefined || id === undefined || id.trim() === "") return [];
	const added = gained(element, id);
	const at = open + "<".length + element.tag.length;
	return added === "" ? [] : [{ span: { start: at, end: at }, text: added }];
}

/**
 * A script as a tag in the page: an end tag inside it is written so it does not end the tag.
 * Made once for a script, not as each page is served: the page script is most of a megabyte.
 */
export const scriptTag = (code: string) =>
	`<script data-dd="${PART.runtime}">${code.replaceAll(/<\/(script)/giu, "<\\/$1")}</script>`;

/**
 * The script of a page that has a data element to draw: the plugin's scripts in place of a tag
 * of the page's own (a frame's content policy would refuse the CDN's), else where its head ends.
 */
function loaded(map: PageMap, tags: string): Edit[] {
	if (map.runtime !== undefined) return [{ span: map.runtime.span, text: tags }];
	const at = { start: map.runtimeAt, end: map.runtimeAt };
	return tags === "" ? [] : [{ span: at, text: tags }];
}

/**
 * A data page as open-artifact serves it, never as it is stored: with the page script written
 * into it (`tags`, each made by `scriptTag`) in place of its own tag, and with each chart
 * marked to take comments. Every other byte is the stored page's, and a page that holds no data element is
 * the stored page whole, a script tag of its own included: only a page that draws is changed.
 */
export function servedPage(html: string, tags = ""): string {
	if (!MAY_DRAW.test(html)) return html;
	const map = readPage(html);
	if (map.elements.length === 0) return html;
	const charts = map.elements.filter((e) => e.tag === CHART).flatMap((e) => marks(e));
	const edits = [...loaded(map, tags), ...charts];
	return edits.length === 0 ? html : splice(html, edits);
}
