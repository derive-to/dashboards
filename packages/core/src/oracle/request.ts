import { tenantKeys, untiedSource } from "../model/defaults";
import { decimalColumns } from "../model/storage";
import type { Calendar } from "../query/types";
import { parseWireQuery } from "../schema/query";
import { isZone } from "../time/temporal";
import { principalTenant } from "../types/viewer";
import { OracleError, type OracleInput, type SourceRow } from "./data";

/** A calendar from the host is checked like any input: an unknown zone or month is refused. */
function checkCalendar(calendar: Calendar): void {
	if (!isZone(calendar.timezone)) {
		throw new OracleError("ZONE_UNKNOWN", `"${calendar.timezone}" is not a known time zone.`);
	}
	const month = calendar.fiscalYearStartMonth;
	const weekOk = ([0, 1, 6] as const).includes(calendar.weekStart);
	if (!weekOk || !Number.isInteger(month) || month < 1 || month > 12) {
		throw new OracleError(
			"CALENDAR_INVALID",
			"A calendar's week starts on day 0, 1 or 6 and its fiscal year on month 1 to 12.",
		);
	}
}

function checkTenant(input: OracleInput): void {
	const untied = untiedSource(input.model);
	if (untied !== undefined)
		throw new OracleError(
			"PLAN_ASSERTION",
			`"${untied}" is not tied to the model's tenant keys, so no query reads the model. Check it with defineModel.`,
		);
	const values = principalTenant(input.principal);
	const missing = tenantKeys(input.model).find((key) => (values[key] ?? "") === "");
	if (missing !== undefined) {
		throw new OracleError(
			"TENANT_MISSING",
			`The request has no value for the tenant key "${missing}": viewer() must return it in the viewer's tenant.`,
		);
	}
}

/**
 * Each data key that names no source of the model (a typo would otherwise read as no rows, and
 * answer 0), each source whose data is not a list of rows, or the data itself when it is not
 * rows by source.
 */
function dataProblems({ data, model }: OracleInput): string[] {
	if (typeof data !== "object" || data === null) return ["data: rows by source, as an object."];
	return Object.entries(data).flatMap(([source, rows]: [string, unknown]) => {
		if (!Object.hasOwn(model.sources, source))
			return [`data.${source}: no source of the model is "${source}".`];
		return Array.isArray(rows) ? [] : [`data.${source}: a source's data is a list of rows.`];
	});
}

/** What a field every query needs takes, said when it is left out, where the schema names only a type. */
const NEEDS: Record<string, string> = {
	kind: 'A query needs `kind: "aggregate"`.',
	source: "A query needs `source`: the name of a source of the model.",
	measures: "A query needs `measures`: a list of `{ id, measure }`.",
};

/** A schema issue as it is said: what to write for a needed field left out, else the schema's words. */
function issueText(query: unknown, issue: { path: readonly (string | number)[]; message: string }) {
	const [field, ...under] = issue.path;
	const left =
		typeof field === "string" &&
		under.length === 0 &&
		typeof query === "object" &&
		query !== null &&
		Reflect.get(query, field) === undefined;
	return `${issue.path.join(".")}: ${(left ? NEEDS[field] : undefined) ?? issue.message}`;
}

/**
 * Refuses a query `/query/run` would refuse, with the same schema and the same code
 * (QUERY_INVALID), and data that is not a list of rows per source. The oracle is called from a
 * host's JavaScript and from tests, where a wrong shape would otherwise be a TypeError from
 * inside or an empty answer.
 */
export function checkInput(input: OracleInput): void {
	const parsed = parseWireQuery(input.query);
	const query = parsed.ok ? [] : parsed.issues.map((i) => issueText(input.query, i));
	const problems = [...query, ...dataProblems(input)];
	if (problems.length > 0) throw new OracleError("QUERY_INVALID", problems.join("; "));
}

/** Refuses a request the engine would refuse before planning: a missing tenant, a bad calendar. */
export function checkRequest(input: OracleInput): void {
	checkTenant(input);
	checkCalendar(input.calendar);
}

const notFinite = (value: unknown) =>
	value === "NaN" || (typeof value === "number" && !Number.isFinite(value));

/**
 * Refuses when a `decimal` column an exact measure reads holds NaN in any row the query
 * aggregates, whichever group it falls in. Rows the viewer cannot reach are never checked.
 */
export function checkStorage(input: OracleInput, rows: readonly SourceRow[]): void {
	const columns = decimalColumns(input.model, input.query);
	const bad = columns.find((column) => rows.some((row) => notFinite(row.data[column])));
	if (bad !== undefined) {
		throw new OracleError(
			"NUMERIC_STORAGE",
			`The column "${bad}" holds NaN, which is not an exact number.`,
		);
	}
}
