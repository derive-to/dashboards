import { isMark } from "../../result/marks";
import type { ResultCell, ResultColumn, ResultRows } from "../../result/types";
import type { Primitive } from "../../types/primitives";
import type { Grain } from "../types";
import { stepMembers } from "./steps";
import type { DrillStep } from "./types";

// A row of an answer as the steps that drill into it. Pure date arithmetic on the bucket's
// label, with no time zone library, so a browser drills without loading one: a label of a day
// or longer is a local date, which the server reads in the dashboard's zone.

/** Days since 1970-01-01 of a civil date (proleptic Gregorian). */
function daysFrom(y: number, m: number, d: number): number {
	const year = m <= 2 ? y - 1 : y;
	const era = Math.floor(year / 400);
	const yoe = year - era * 400;
	const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
	return era * 146_097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719_468;
}

/** The civil date of a day count since 1970-01-01. */
function civil(days: number): [number, number, number] {
	const z = days + 719_468;
	const era = Math.floor(z / 146_097);
	const doe = z - era * 146_097;
	const yoe = Math.floor(
		(doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365,
	);
	const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
	const mp = Math.floor((5 * doy + 2) / 153);
	const m = mp + (mp < 10 ? 3 : -9);
	return [yoe + era * 400 + (m <= 2 ? 1 : 0), m, doy - Math.floor((153 * mp + 2) / 5) + 1];
}

const two = (n: number) => String(n).padStart(2, "0");
const dateText = ([y, m, d]: [number, number, number]) =>
	`${String(y).padStart(4, "0")}-${two(m)}-${two(d)}`;

const MONTHS: Partial<Record<Grain, number>> = { month: 1, quarter: 3, year: 12 };
const DAYS: Partial<Record<Grain, number>> = { day: 1, week: 7 };

/** The label of the bucket after one, by grain; undefined when the label does not read. */
export function nextBucket(label: string, grain: Grain): string | undefined {
	const time = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):00:00(?:\.0+)?Z$/u.exec(label);
	if (grain === "hour") {
		if (time === null) return undefined;
		const hours =
			daysFrom(Number(time[1]), Number(time[2]), Number(time[3])) * 24 + Number(time[4]) + 1;
		return `${dateText(civil(Math.floor(hours / 24)))}T${two(hours % 24)}:00:00Z`;
	}
	const date = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(label);
	if (date === null) return undefined;
	const [y, m, d] = [Number(date[1]), Number(date[2]), Number(date[3])];
	const months = MONTHS[grain];
	if (months === undefined) return dateText(civil(daysFrom(y, m, d) + (DAYS[grain] ?? 1)));
	const index = y * 12 + (m - 1) + months;
	return dateText([Math.floor(index / 12), (index % 12) + 1, d]);
}

/** A time point's step: its bucket's window, from its label to the next one's. */
function bucketStep(column: ResultColumn, cell: ResultCell): DrillStep | undefined {
	if (column.member === undefined || column.grain === undefined || typeof cell !== "string")
		return undefined;
	const to = nextBucket(cell, column.grain);
	return to === undefined ? undefined : { bucket: { member: column.member, from: cell, to } };
}

/** The group values and Other marks of a row's dimension cells; undefined when a column has no member. */
function groupParts(
	columns: readonly ResultColumn[],
	row: readonly ResultCell[],
): { group: { member: string; value: Primitive }[]; others: number[] } | undefined {
	const group: { member: string; value: Primitive }[] = [];
	const others: number[] = [];
	for (const [i, column] of columns.entries()) {
		const cell = row[i] ?? null;
		if (!column.id.startsWith("d")) continue;
		if (column.member === undefined) return undefined;
		// A group's value is a plain value; an exact number's cell cannot be one.
		if (isMark(cell)) {
			if (cell.mark === "other") others.push(i);
		} else if (typeof cell === "object" && cell !== null) return undefined;
		else group.push({ member: column.member, value: cell });
	}
	return { group, others };
}

/** A row's plain values at some columns; undefined when one is a mark or an exact number. */
function plainAt(row: readonly ResultCell[], at: readonly number[]): Primitive[] | undefined {
	const cells = at.map((i) => row[i] ?? null);
	return cells.every((c): c is Primitive => typeof c !== "object" || c === null)
		? cells
		: undefined;
}

/**
 * An Other row's step: the groups its limit kept, read from the answer's own rows (each group
 * once), so the step leaves exactly those out.
 */
function otherStep(
	answer: { columns: readonly ResultColumn[]; rows: ResultRows },
	at: readonly number[],
): DrillStep {
	const kept = new Map<string, Primitive[]>();
	for (const row of answer.rows) {
		const values = plainAt(row, at);
		if (values !== undefined) kept.set(JSON.stringify(values), values);
	}
	const members = at.map((i) => answer.columns[i]?.member ?? "");
	return { other: { members, kept: [...kept.values()] } };
}

/**
 * A path one click deeper: a click on a field already in the path replaces that step and
 * drops the ones after it, so the path never names a field twice.
 */
export function extendPath(path: readonly DrillStep[], added: readonly DrillStep[]): DrillStep[] {
	const fields = new Set(added.flatMap((s) => stepMembers(s)));
	const at = path.findIndex((s) => stepMembers(s).some((m) => fields.has(m)));
	return [...(at < 0 ? path : path.slice(0, at)), ...added];
}

/**
 * The steps that drill into a row of an answer: its time bucket's window, the values of the
 * fields it groups by (a total's folded fields are left out, so a total drills its row, its
 * column or the whole tile), and Other for the fields a limit folded, with the groups it kept.
 * Undefined when the answer does not say which field each column is.
 */
export function rowSteps(
	answer: { columns: readonly ResultColumn[]; rows: ResultRows },
	row: readonly ResultCell[],
): DrillStep[] | undefined {
	const { columns } = answer;
	const at = columns.findIndex((c) => c.id === "t");
	const bucket = columns[at];
	const time = bucket === undefined ? undefined : bucketStep(bucket, row[at] ?? null);
	if (bucket !== undefined && time === undefined) return undefined;
	const parts = groupParts(columns, row);
	if (parts === undefined) return undefined;
	return [
		...(time === undefined ? [] : [time]),
		...(parts.group.length === 0 ? [] : [{ group: parts.group }]),
		...(parts.others.length === 0 ? [] : [otherStep(answer, parts.others)]),
	];
}
