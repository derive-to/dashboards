import { z } from "zod";
import { type Drill, type DrillState, type DrillView, MAX_DRILL_STEPS } from "../query/drill/types";
import { grain, name, primitive } from "./query";

/** One step of a drill: values, never a filter. */
const step = z.union([
	z.strictObject({
		group: z
			.array(z.strictObject({ member: name, value: primitive }))
			.min(1)
			.max(10)
			.readonly(),
	}),
	z.strictObject({
		bucket: z.strictObject({ member: name, from: z.string().max(40), to: z.string().max(40) }),
	}),
	z.strictObject({
		other: z.strictObject({
			members: z.array(name).min(1).max(10).readonly(),
			kept: z.array(z.array(primitive).max(10).readonly()).max(1000).readonly(),
		}),
	}),
]);

const steps = z.array(step).max(MAX_DRILL_STEPS).readonly();
const line = z.string().regex(/^[mc][1-9]\d{0,2}$/u);

/** A drill as a request names it: its path, and which line was clicked. */
export const drillSchema = z.strictObject({
	steps,
	measure: line.exactOptional(),
}) satisfies z.ZodType<Drill>;

/** What a drill request asks to see. */
export const drillViewSchema = z.union([
	z.strictObject({ by: z.literal("breakdown"), member: name.exactOptional() }),
	z.strictObject({ by: z.literal("trend"), grain: grain.exactOptional() }),
	z.strictObject({
		by: z.literal("items"),
		after: z.string().min(1).max(4000).exactOptional(),
		limit: z.int().min(1).max(200).exactOptional(),
	}),
]) satisfies z.ZodType<DrillView>;

/** A drill as a link carries it: the tile, the path, the view open. */
export const drillStateSchema = z.strictObject({
	widgetId: name,
	query: z.string().max(100).exactOptional(),
	steps,
	measure: line.exactOptional(),
	view: z
		.union([
			z.strictObject({ by: z.literal("breakdown"), member: name.exactOptional() }),
			z.strictObject({ by: z.literal("trend"), grain: grain.exactOptional() }),
			z.strictObject({ by: z.literal("items"), table: z.literal(true).exactOptional() }),
		])
		.exactOptional(),
}) satisfies z.ZodType<DrillState>;
