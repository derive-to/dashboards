import {
	type ResultCell,
	type ResultColumn,
	roleOf,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import { groupText } from "./format";
import type { CellFormat, Messages } from "./messages";

// A time bucket's name on every surface (a chart's points and data table, a mark's name, a
// table's cell): one still running says so, "Nov 16 (so far)". The server says which is
// running (`answer.time`); no client works it out again.

type Bucket = { partial?: "start" | "end" | "both" | undefined } | undefined;

/** Whether a bucket is still running: the answer's range ends before the bucket does. */
export const isRunning = (bucket: Bucket): boolean =>
	bucket?.partial === "end" || bucket?.partial === "both";

/** A bucket's name with "so far" after it while it is still running. */
export const bucketName = (
	name: string,
	bucket: Bucket,
	messages: Pick<Messages, "soFar">,
): string => (isRunning(bucket) ? `${name} (${messages.soFar})` : name);

/** The answer's bucket a time cell names, if any. */
export const bucketOf = (
	answer: { time?: TileAnswer["time"] | undefined },
	cell: ResultCell | undefined,
): Bucket =>
	typeof cell === "string" ? answer.time?.buckets.find((b) => b.label === cell) : undefined;

/** A group's cell as a table or a mark's name writes it, a time bucket by `bucketName`. */
export function groupName(
	answer: { time?: TileAnswer["time"] | undefined },
	at: { cell: ResultCell; column: ResultColumn },
	format: CellFormat & { messages: Messages },
): string {
	const text = groupText(at.cell, at.column, format);
	return roleOf(at.column) === "time"
		? bucketName(text, bucketOf(answer, at.cell), format.messages)
		: text;
}
