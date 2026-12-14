import { type DefaultTreeAdapterTypes, parse } from "parse5";
import { CHART, PART, VALUE } from "../format";

// Where a page's data elements and its runtime script are, by their place in the source: the
// filling step splices there and nowhere else, so every other byte of the file is kept as it
// was. The one owner of the HTML parser (parse5, which reports each node's source position).

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

/** A stretch of the source, by offsets: from `start` up to, not including, `end`. */
export type Span = { start: number; end: number };

/** A script part of an element: its source span, whether it declares JSON, and its text. */
type ScriptPart = { span: Span; isJson: boolean; text: string };

/** A `<dd-chart>` or `<dd-value>` and where each of its parts is. */
export type DataElement = {
	tag: typeof CHART | typeof VALUE;
	/** Its id attribute, as written; none when it has none. */
	id: string | undefined;
	attributes: Readonly<Record<string, string>>;
	/** The line it starts on, for an issue to point at. */
	line: number;
	/** Where its start tag begins; none where the source has no place for it. */
	open: number | undefined;
	/** Between its start tag and its end tag; none when it has no end tag. */
	inner: Span | undefined;
	/** Each widget script it holds directly (one, when it is right). */
	widgets: readonly ScriptPart[];
	answer: ScriptPart | undefined;
	fallback: Span | undefined;
};

/**
 * The script that draws the page: where it is, its `src` attribute's place and value, and
 * whether it carries an `integrity` hash (of one version's bytes, and of no other's).
 */
export type Runtime = {
	span: Span;
	src: { span: Span; value: string } | undefined;
	integrity: boolean;
};

export type PageMap = {
	elements: readonly DataElement[];
	runtime: Runtime | undefined;
	/** Where a new runtime script goes: before `</head>`, else `</body>`, else the end. */
	runtimeAt: number;
	/** Every id on the page, data element or not, as many times as it is there. */
	ids: readonly string[];
	/** `<html lang>`: how numbers and dates are written. */
	lang: string | undefined;
};

/**
 * The runtime script on a CDN: `.../derive-dashboards@X.Y.Z/dist/page/page.global.js`, or the
 * same with no version, as a tag written by hand may have it.
 */
export const RUNTIME_SRC =
	/\/derive-dashboards(?:@[^/]+)?\/dist\/page\/page\.global\.js(?:[?#].*)?$/u;

const isElement = (node: Node): node is Element => "tagName" in node;

type DataNode = Element & { tagName: DataElement["tag"] };

const isDataNode = (node: Element): node is DataNode =>
	node.tagName === CHART || node.tagName === VALUE;

const attributesOf = (element: Element): Record<string, string> =>
	Object.fromEntries(element.attrs.map((a) => [a.name, a.value]));

/** The outer span of an element as the source has it. */
function spanOf(element: Element): Span | undefined {
	const at = element.sourceCodeLocation;
	return at === null || at === undefined ? undefined : { start: at.startOffset, end: at.endOffset };
}

function innerOf(element: Element): Span | undefined {
	const { startTag, endTag } = element.sourceCodeLocation ?? {};
	return startTag === undefined || endTag === undefined
		? undefined
		: { start: startTag.endOffset, end: endTag.startOffset };
}

const textNode = (node: Node) => ("value" in node ? node.value : "");

/** In SVG and MathML, a script can contain elements as well as text. */
const textContent = (node: Node): string =>
	"childNodes" in node ? node.childNodes.map(textContent).join("") : textNode(node);

/** Whether an element is the part of a data element named `part`. */
const isPart = (element: Element, tag: string, part: string) =>
	element.tagName === tag && attributesOf(element)["data-dd"] === part;

const scriptsOf = (element: DataNode, part: string) =>
	element.childNodes.filter((n): n is Element => isElement(n) && isPart(n, "script", part));

const isJson = (script: Element) =>
	attributesOf(script)["type"]?.trim().toLowerCase() === "application/json";

function scriptPart(element: Element): ScriptPart[] {
	const span = spanOf(element);
	if (span === undefined) return [];
	return [{ span, isJson: isJson(element), text: element.childNodes.map(textNode).join("") }];
}

/** A data element and its parts: only its direct children are its parts. */
function dataElement(element: DataNode): DataElement {
	const at = element.sourceCodeLocation;
	const scripts = (part: string) =>
		scriptsOf(element, part).flatMap((script) => scriptPart(script));
	const fallback = element.childNodes.find(
		(c): c is Element => isElement(c) && isPart(c, "figure", PART.fallback),
	);
	const attributes = attributesOf(element);
	return {
		tag: element.tagName,
		id: attributes["id"],
		attributes,
		line: at?.startLine ?? 0,
		open: at?.startTag?.startOffset,
		inner: innerOf(element),
		widgets: scripts(PART.widget),
		answer: scripts(PART.answer)[0],
		fallback: fallback === undefined ? undefined : spanOf(fallback),
	};
}

/** The runtime script, when an element is it: marked as the page's runtime, or the CDN's. */
function runtimeOf(element: Element): Runtime | undefined {
	if (element.tagName !== "script") return undefined;
	const attributes = attributesOf(element);
	const src = attributes["src"];
	const marked = attributes["data-dd"] === PART.runtime;
	if (!marked && (src === undefined || !RUNTIME_SRC.test(src))) return undefined;
	const span = spanOf(element);
	if (span === undefined) return undefined;
	const at = element.sourceCodeLocation?.attrs?.["src"];
	return {
		span,
		src:
			src === undefined || at === undefined
				? undefined
				: { span: { start: at.startOffset, end: at.endOffset }, value: src },
		integrity: attributes["integrity"] !== undefined,
	};
}

/** Every element of a tree in document order, not inside a data element or a template's content. */
function* walk(node: Node): Generator<Element> {
	if (!("childNodes" in node)) return;
	for (const child of node.childNodes) {
		if (!isElement(child)) continue;
		yield child;
		if (!isDataNode(child)) yield* walk(child);
	}
}

/** Where a new runtime script goes: before the head's end tag, else the body's, else the end. */
function runtimeAt(elements: readonly Element[], length: number): number {
	const before = (tag: string) =>
		elements.find((e) => e.tagName === tag)?.sourceCodeLocation?.endTag?.startOffset;
	return before("head") ?? before("body") ?? length;
}

const elementsOf = (html: string) => [...walk(parse(html, { sourceCodeLocationInfo: true }))];

/** Direct widget scripts in document order, including ones whose type or JSON is invalid. */
export function pageWidgetScripts(html: string) {
	let unnamed = 0;
	return elementsOf(html)
		.filter((node) => isDataNode(node))
		.flatMap((element) => {
			const tag = element.tagName;
			const id = attributesOf(element)["id"]?.trim();
			const label = id === undefined || id === "" ? `${tag}#${String(++unnamed)}` : id;
			return scriptsOf(element, PART.widget).map((script) => ({
				tag,
				label,
				isJson: isJson(script),
				text: textContent(script),
				inner: innerOf(script),
			}));
		});
}

/** Where everything the filling step reads and writes is in a page. */
export function readPage(html: string): PageMap {
	const all = elementsOf(html);
	const elements = all.filter((node) => isDataNode(node)).map((node) => dataElement(node));
	// The data elements' own ids are theirs; ids inside them (a fallback's) are the filling step's.
	const ids = all.flatMap((e) => {
		const id = attributesOf(e)["id"];
		return id === undefined ? [] : [id];
	});
	return {
		elements,
		runtime: all.map((e) => runtimeOf(e)).find((r) => r !== undefined),
		runtimeAt: runtimeAt(all, html.length),
		ids,
		lang: all.find((e) => e.tagName === "html")?.attrs.find((a) => a.name === "lang")?.value,
	};
}
