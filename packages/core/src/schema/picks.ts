import { z } from "zod";
import { WRITTEN_FILTER_LIMITS, writtenProblem, writtenWithinBounds } from "../query/picks";
import { grain, op, primitive, wireFilterSchema } from "./query";
import { either, map, strict } from "./strict";

/**
 * A filter a viewer writes: its shape bounded (`writtenWithinBounds`) before it is read as a
 * filter, so a pick nested past the limits is refused without being read.
 */
const writtenFilter = z
	.unknown()
	.refine(writtenWithinBounds, {
		message: `A filter pick nests deeper than ${String(WRITTEN_FILTER_LIMITS.depth)} levels or holds more than ${String(WRITTEN_FILTER_LIMITS.conditions)} conditions.`,
		abort: true,
	})
	.pipe(wireFilterSchema);

/**
 * One control's pick as a viewer sends it: values with an operator, a date range, or a filter
 * for each source, which holds values only and stays within its limits (`writtenProblem`, the
 * rule a tile applies too).
 */
export const pick = either([
	strict({ op, values: z.array(primitive).max(100).readonly() }),
	strict({ last: z.int().min(1).max(10_000), unit: grain, includeCurrent: z.boolean() }),
	strict({ from: z.string().max(40), to: z.string().max(40) }),
	strict({ bySource: map(writtenFilter) }),
]).superRefine((given, ctx) => {
	if (!("bySource" in given)) return;
	const problem = writtenProblem("filters", given.bySource);
	if (problem !== undefined) ctx.addIssue({ code: "custom", message: problem });
});

/** A viewer's picks by control id, as the tile endpoints and a shared link accept them. */
export const picksSchema = map(pick);
