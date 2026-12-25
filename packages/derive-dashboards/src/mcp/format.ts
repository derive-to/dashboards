// How tool answers read to a model: a short table it can quote, a sentence when there is
// nothing to show, and every refusal as the code, the reason and what to do instead.
import { numberWriters, type QueryAnswer, type ResultColumn } from "@derive-to/dashboards-core";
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

/** Writes a percent as every tile does, in English, as the rest of a tool's words are. */
const writer = numberWriters()("en-US");

/** At most one decimal, without a trailing ".0": 64.3, 12, 0.5. */
const short = (value: number) => String(Math.round(value * 10) / 10);

const DURATION = [
	["d", 86_400],
	["h", 3600],
	["min", 60],
	["s", 1],
] as const;

/** A percent or a duration as a person reads it (64.29%, 3.2 d); anything else as its digits. */
function formatted(value: number, column: ResultColumn | undefined): string | undefined {
	if (column?.format === "percent") return writer.text(value, column);
	if (column?.format === "duration") {
		const [unit, size] = DURATION.find(([, n]) => Math.abs(value) >= n) ?? DURATION[3];
		return `${short(value / size)} ${unit}`;
	}
	return undefined;
}

/** A cell's number, for the formats that read it; undefined for text and blanks. */
const numberOf = (cell: unknown): number | undefined => {
	const value =
		typeof cell === "number"
			? cell
			: typeof cell === "object" && cell !== null && "v" in cell
				? Number(cell.v)
				: undefined;
	return value === undefined || Number.isNaN(value) ? undefined : value;
};

/** A cell as raw text: exact numbers as their digits, no value as "none". */
function rawText(cell: unknown): string {
	if (cell === null || cell === undefined) return "none";
	if (typeof cell === "object" && "v" in cell) return String(cell.v);
	if (typeof cell === "string") return cell.replaceAll("|", "\\|");
	if (typeof cell === "number" || typeof cell === "boolean") return String(cell);
	return JSON.stringify(cell);
}

/** A cell as text: percents and durations as people read them, everything else raw. */
function cellText(cell: unknown, column?: ResultColumn): string {
	const value = numberOf(cell);
	return (value === undefined ? undefined : formatted(value, column)) ?? rawText(cell);
}

/** Rows under their column labels, as a Markdown table, cut at SHOWN rows with a count. */
export function table(
	labels: readonly string[],
	rows: readonly (readonly unknown[])[],
	columns?: readonly ResultColumn[],
): string {
	if (rows.length === 0) return "No rows.";
	const lines = [
		`| ${labels.join(" | ")} |`,
		`| ${labels.map(() => "---").join(" | ")} |`,
		...rows
			.slice(0, SHOWN)
			.map((row) => `| ${row.map((c, i) => cellText(c, columns?.[i])).join(" | ")} |`),
	];
	if (rows.length > SHOWN)
		lines.push(`\n${rows.length - SHOWN} more rows are in the structured answer.`);
	return lines.join("\n");
}

/** An instant as a person reads it: the day alone at midnight, else the day and minute, UTC. */
export function instantText(value: string): string {
	const at = new Date(value);
	if (Number.isNaN(at.getTime())) return value;
	const [day, time = ""] = at.toISOString().split("T");
	const minute = time.slice(0, 5);
	return minute === "00:00" ? (day ?? value) : `${day} ${minute} UTC`;
}

/** A query's answer: its table, the comparison period's beside it, and whether it was cut. */
export function answerText(answer: QueryAnswer): string {
	if (answer.unreadable === true)
		return "This viewer may not read the rows this question asks about.";
	const labels = answer.columns.map((c) => c.label);
	const parts = [table(labels, answer.rows, answer.columns)];
	if (answer.compare !== undefined) {
		const { from, to } = answer.compare.range;
		parts.push(
			`Compared with ${instantText(from)} to ${instantText(to)}:`,
			table(labels, answer.compare.rows, answer.columns),
		);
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
 *
 * The hint says how to fix the input, so it is left off a refusal that no other input fixes
 * (the viewer is not signed in, or is not allowed): a model told to fix what is not wrong asks
 * again.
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
	const denied = error.status === 401 || error.status === 403;
	const text = [
		`${error.code}: ${error.message}`,
		...issues,
		...(hint === undefined || denied ? [] : [hint]),
	];
	return { content: [{ type: "text", text: text.join("\n") }], isError: true };
}
