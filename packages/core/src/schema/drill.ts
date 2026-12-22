import { z } from "zod";
import {
	type DrillState,
	type DrillView,
	MAX_DRILL_STEPS,
	type PinnedExecution,
	type Selection,
} from "../query/drill/types";
import { picksSchema } from "./picks";
import { grain, name, primitive, wireQuerySchema } from "./query";
import { either, map, strict } from "./strict";

/** What a drill shows. */
export const drillViewSchema = z.discriminatedUnion("by", [
	strict({
		by: z.literal("breakdown"),
		member: name.exactOptional(),
		search: z.string().max(200).exactOptional(),
	}),
	strict({ by: z.literal("comparison"), member: name, thenBy: name.exactOptional() }),
	strict({ by: z.literal("trend"), grain: grain.exactOptional() }),
	strict({
		by: z.literal("items"),
		fields: z.literal(true).exactOptional(),
		numerator: z.literal(true).exactOptional(),
		search: z.string().min(1).max(200).exactOptional(),
		order: strict({ member: name, dir: z.enum(["asc", "desc"]) }).exactOptional(),
	}),
	strict({ by: z.literal("explanation") }),
]) satisfies z.ZodType<DrillView>;

const sealed = z.string().min(1).max(8000);

/**
 * A step of a path: a sealed selection, or, for a click the server has not normalized yet, a
 * row of a sealed answer (`<answer>#<row>`, `#p<row>` for the comparison period's). The server
 * answers with the path normalized to sealed selections, so only the first request carries one.
 */
const pathEntry = z.union([
	sealed,
	z
		.string()
		.max(4_000_000)
		.regex(/^[\w.-]+#p?\d{1,6}$/u),
]);

const origin = z.discriminatedUnion("kind", [
	strict({
		kind: z.literal("dashboard"),
		dashboardId: name,
		widgetId: name,
		query: z.string().max(100).exactOptional(),
		picks: picksSchema,
		document: either([
			strict({ version: z.int().min(0) }),
			strict({ draft: z.literal(true) }),
		]).exactOptional(),
	}),
	strict({ kind: z.literal("query"), query: wireQuerySchema }),
]);

/** A drill as plain data: its origin, line, sealed execution and path, and the view open. */
export const drillStateSchema = strict({
	origin,
	entry: z
		.string()
		.regex(/^[mc][1-9]\d{0,2}$/u)
		.exactOptional(),
	execution: sealed,
	path: z.array(pathEntry).max(MAX_DRILL_STEPS).readonly(),
	view: drillViewSchema,
	views: z.array(drillViewSchema).max(MAX_DRILL_STEPS).readonly().exactOptional(),
}) satisfies z.ZodType<DrillState>;

const step = either([
	strict({
		group: z.array(strict({ member: name, value: primitive })).readonly(),
	}),
	strict({
		bucket: strict({
			member: name,
			from: z.string(),
			to: z.string(),
			grain: grain.exactOptional(),
		}),
	}),
	strict({
		other: strict({
			members: z.array(name).readonly(),
			kept: z.array(z.array(primitive).readonly()).readonly(),
		}),
	}),
	strict({ search: strict({ member: name, text: z.string().max(200) }) }),
]);

const cell = either([primitive, strict({ t: z.enum(["int", "decimal"]), v: z.string() })]);

/** What a sealed selection opens to, checked again after it opens. */
export const selectionSchema = strict({
	steps: z.array(step).readonly(),
	clicked: map(cell).exactOptional(),
	previous: z.literal(true).exactOptional(),
	exec: z.string().max(100).exactOptional(),
	parent: z.string().max(100).exactOptional(),
}) satisfies z.ZodType<Selection>;

/** What a sealed execution opens to. */
export const pinnedSchema = strict({
	id: z.string().max(100),
	by: z.string().max(100),
	revision: z.string().max(100).exactOptional(),
	context: z.string().max(100).exactOptional(),
	range: strict({ from: z.string(), to: z.string() }).exactOptional(),
	compare: strict({ from: z.string(), to: z.string() }).exactOptional(),
	now: z.string().max(40).exactOptional(),
	calendar: strict({
		timezone: z.string(),
		weekStart: z.union([z.literal(0), z.literal(1), z.literal(6)]),
		fiscalYearStartMonth: z.int().min(1).max(12),
	}),
	version: z.int().min(0).exactOptional(),
}) satisfies z.ZodType<PinnedExecution>;
