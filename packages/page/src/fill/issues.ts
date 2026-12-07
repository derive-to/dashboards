/** One thing wrong with a page: which element, where in its widget, and what to do. */
export type PageIssue = {
	/** The element's id; the element's tag and line where it has none, `page` for the page. */
	id: string;
	/** Where in the element's widget, as a path of keys (`queries.main.measures.0.measure`). */
	path: readonly (string | number)[];
	/** The endpoint's own code where it gave one (`QUERY_REFERENCE`), else the page's. */
	code: string;
	/** The endpoint's own sentence, with its suggestion when it made one. */
	message: string;
	/** An error refuses the page; a warning is said and the page is filled. */
	severity: "error" | "warning";
};

/** An issue as one line, for a terminal: `id path: CODE message`. */
export function issueLine(issue: PageIssue): string {
	const path = issue.path.length === 0 ? "" : ` ${issue.path.join(".")}`;
	const said = issue.severity === "warning" ? "warning " : "";
	return `${issue.id}${path}: ${said}${issue.code} ${issue.message}`;
}

/** Whether any issue refuses the page. */
export const refuses = (issues: readonly PageIssue[]) => issues.some((i) => i.severity === "error");
