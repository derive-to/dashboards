import type { DimensionId, Op, RelativeRange } from "derive-dashboards/core";
import type { acmeModel } from "../model.ts";

/** The windows every Acme dashboard reads: whole days, and weeks and months with the one running. */
export const LAST_30_DAYS = { last: 30, unit: "day" } as const;
export const LAST_90_DAYS = { last: 90, unit: "day" } as const;
export const LAST_12_WEEKS = { last: 12, unit: "week", includeCurrent: true } as const;
export const LAST_6_MONTHS = { last: 6, unit: "month", includeCurrent: true } as const;

const LIST_OPS: Op[] = ["equals", "in", "notEquals", "notIn"];
const NONE_OPS: Op[] = [...LIST_OPS, "set", "notSet"];

/** A many-value filter whose values come from the data; `none` adds "None" (the field is empty). */
export const pickList = (
	id: string,
	label: string,
	member: DimensionId<typeof acmeModel>,
	more: { none?: boolean } = {},
) => ({
	id,
	label,
	kind: "filter" as const,
	member,
	ops: more.none === true ? NONE_OPS : LIST_OPS,
	values: "lookup" as const,
	multi: true,
});

/**
 * The period: a viewer's pick replaces each tile's own window, on the tile's own date. A preset
 * names `includeCurrent` itself: only a query's range takes the default.
 */
export const PERIOD = {
	id: "range",
	label: "Period",
	kind: "date_range" as const,
	presets: [
		{ last: 7, unit: "day", includeCurrent: false },
		{ ...LAST_30_DAYS, includeCurrent: false },
		{ ...LAST_90_DAYS, includeCurrent: false },
		{ last: 1, unit: "quarter", includeCurrent: true },
		{ last: 1, unit: "year", includeCurrent: true },
	] satisfies RelativeRange[],
};

export const HOURS = {
	id: "hours",
	label: "Hours",
	kind: "filter" as const,
	member: "task.hoursLogged" as const,
	ops: ["between", "gte", "lt"] satisfies Op[],
	multi: true,
};

/** The filters a task dashboard opens with: when, how urgent, where it stands, whose, how big. */
export const TASK_CONTROLS = [
	PERIOD,
	pickList("priority", "Priority", "task.priority"),
	pickList("status", "Status", "task.status"),
	pickList("assignee", "Assignee", "task.assignee.name", { none: true }),
	HOURS,
];
