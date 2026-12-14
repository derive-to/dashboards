import { isDeepStrictEqual } from "node:util";
import { isRecord, scriptJson } from "../format";
import { pageWidgetScripts } from "./html";
import { type Edit, splice } from "./splice";

/** A widget script's JSON, or why it does not read. */
export function jsonOf(text: string): { value: unknown } | { problem: string } {
	try {
		return { value: JSON.parse(text) };
	} catch (problem) {
		return { problem: problem instanceof Error ? problem.message : String(problem) };
	}
}

type QueryInput = Record<string, unknown>;

/**
 * Rewrite named query objects before checking a page. An unchanged widget keeps its source.
 * Leave malformed scripts for checkPage to report.
 */
export function mapPageQueries(
	html: string,
	map: (query: Readonly<QueryInput>, label: string, name: string) => QueryInput,
) {
	const edits: Edit[] = [];
	let widgetCount = 0;
	for (const { isJson, inner, label } of pageWidgetScripts(html)) {
		if (!isJson || inner === undefined) continue;
		const read = jsonOf(html.slice(inner.start, inner.end).trim());
		if ("problem" in read || !isRecord(read.value)) continue;
		widgetCount++;
		const queries = read.value.queries;
		if (!isRecord(queries)) continue;
		const next = Object.fromEntries(
			Object.entries(queries).map(([name, query]): [string, unknown] => [
				name,
				isRecord(query) ? map(query, label, name) : query,
			]),
		);
		if (!isDeepStrictEqual(queries, next))
			edits.push({ span: inner, text: `\n${scriptJson({ ...read.value, queries: next })}\n` });
	}
	return { html: splice(html, edits), widgetCount };
}
