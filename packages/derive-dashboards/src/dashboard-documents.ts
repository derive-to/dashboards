import {
	type CodeDashboard,
	type DashOptions,
	type Doc,
	displayOf,
	documentDisplayIssues,
	type Issue,
	type Model,
	resolveDimension,
} from "@derive-to/dashboards-core";
import { loadDocument } from "@derive-to/dashboards-core/schema";

function declaredValues(
	model: Model,
	source: string,
	member: string,
): readonly string[] | undefined {
	const dimension = resolveDimension(model, source, member)?.dimension;
	if (dimension?.kind !== "string" || typeof dimension.values === "string") return;
	return dimension.values;
}

/** Declared filter choices can catch an authoring typo. Rows may still contain other values. */
function comparisonKeyHints(doc: Doc, model: Model): string[] {
	return Object.entries(doc.widgets).flatMap(([id, widget]) => {
		if (widget.kind !== "table") return [];
		const groups = displayOf("table", widget.display).comparisons;
		const query = widget.queries["main"];
		const member = query?.dimensions?.[0]?.member;
		if (!groups || !query || member === undefined) return [];
		const choices = declaredValues(model, query.source, member);
		if (!choices) return [];
		return Object.keys(groups)
			.filter((key) => !choices.includes(key))
			.map(
				(key) =>
					`widgets.${id}.display.comparisons: "${key}" is outside the declared choices for "${member}" (${choices.join(", ")}). This action appears only on an exact group value match.`,
			);
	});
}

/** A host configuration error raised before the server handles any request. */
export class DashboardDocumentError extends Error {
	readonly code = "DOCUMENT_INVALID";
	constructor(
		readonly dashboardKey: string,
		reason: string,
		readonly issues: readonly Issue[],
	) {
		const problems = issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
		super(`The dashboard "${dashboardKey}" ${reason}: ${problems}`);
		this.name = "DashboardDocumentError";
	}
}

/**
 * Code-defined dashboards are checked when the handler is made, not when a viewer opens one: an
 * invalid document stops the server with every problem named, and a layout is repaired once.
 */
export function checkedDashboards(
	options: DashOptions,
	model: DashOptions["model"],
): CodeDashboard[] {
	return (options.dashboards ?? []).map((d) => {
		const loaded = loadDocument(d.document);
		if (!loaded.ok)
			throw new DashboardDocumentError(d.key, "is not a valid document", loaded.issues);
		// A code-defined dashboard is the host's own code: an option of the wrong type, or one that
		// names a value its query does not have, is a mistake to fix, so it stops the server too.
		// A stored one is read as it is (`displayOf`).
		const wrong = documentDisplayIssues(loaded.doc, model);
		if (wrong.length > 0)
			throw new DashboardDocumentError(d.key, "has display options to fix", wrong);
		for (const hint of comparisonKeyHints(loaded.doc, model)) {
			// oxlint-disable-next-line no-console -- a nonfatal setup diagnostic for the host registering this dashboard.
			console.warn(`Dashboard "${d.key}": ${hint}`);
		}
		return { key: d.key, document: loaded.doc };
	});
}
