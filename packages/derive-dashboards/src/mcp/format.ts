// How tool answers read to a model: a short table it can quote, a sentence when there is
// nothing to show, and every refusal as the code, the reason and what to do instead.
import type { QueryAnswer } from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { HttpError } from "../http";

/** What a tool call answers: text for the model, and the whole answer as structured content. */
export type ToolResult = {
	content: { type: "text"; text: string }[];
	structuredContent?: Record<string, unknown>;
	isError?: true;
};

/** The most rows a table shows the model; the rest are counted, and all are in the structured answer. */
const SHOWN = 30;

/** A cell as text: exact numbers as their digits, no value as a blank. */
function cellText(cell: unknown): string {
	if (cell === null || cell === undefined) return "";
	if (typeof cell === "object" && "v" in cell) return String(cell.v);
	if (typeof cell === "string") return cell.replaceAll("|", "\\|");
	if (typeof cell === "number" || typeof cell === "boolean") return String(cell);
	return JSON.stringify(cell);
}

/** Rows under their column labels, as a Markdown table, cut at SHOWN rows with a count. */
export function table(labels: readonly string[], rows: readonly (readonly unknown[])[]): string {
	if (rows.length === 0) return "No rows.";
	const lines = [
		`| ${labels.join(" | ")} |`,
		`| ${labels.map(() => "---").join(" | ")} |`,
		...rows.slice(0, SHOWN).map((row) => `| ${row.map((c) => cellText(c)).join(" | ")} |`),
	];
	if (rows.length > SHOWN)
		lines.push(`\n${rows.length - SHOWN} more rows are in the structured answer.`);
	return lines.join("\n");
}

/** A query's answer: its table, the comparison period's beside it, and whether it was cut. */
export function answerText(answer: QueryAnswer): string {
	if (answer.unreadable === true)
		return "This viewer may not read the rows this question asks about.";
	const labels = answer.columns.map((c) => c.label);
	const parts = [table(labels, answer.rows)];
	if (answer.compare !== undefined) {
		const { from, to } = answer.compare.range;
		parts.push(`Compared with ${from} to ${to}:`, table(labels, answer.compare.rows));
	}
	if (answer.status === "truncated") parts.push("The answer was cut at its row limit.");
	return parts.join("\n\n");
}

export const ok = (text: string, data?: unknown): ToolResult => ({
	content: [{ type: "text", text }],
	...(data === undefined ? {} : { structuredContent: { result: data } }),
});

/**
 * A refusal the model can act on: the code, the reason, each problem with the input, and a hint.
 * An engine refusal keeps its code; anything else goes to `onError` and the model reads only
 * INTERNAL, never a database's own message, which can name columns or echo stored values.
 */
export function refused(
	error: unknown,
	hint?: string,
	onError: (error: unknown) => void = (e) => {
		// oxlint-disable-next-line no-console -- the host's logger, or the console without one
		console.error(e);
	},
): ToolResult {
	if (error instanceof EngineError)
		return { content: [{ type: "text", text: `${error.code}: ${error.message}` }], isError: true };
	if (!(error instanceof HttpError)) {
		onError(error);
		return {
			content: [
				{ type: "text", text: "INTERNAL: Something went wrong answering this. It was logged." },
			],
			isError: true,
		};
	}
	if (error.cause !== undefined) onError(error.cause);
	const issues = (error.issues ?? []).map((i) => `- ${i.path.join(".") || "input"}: ${i.message}`);
	const text = [
		`${error.code}: ${error.message}`,
		...issues,
		...(hint === undefined ? [] : [hint]),
	];
	return { content: [{ type: "text", text: text.join("\n") }], isError: true };
}
