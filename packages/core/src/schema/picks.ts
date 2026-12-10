import { z } from "zod";
import { writtenProblem } from "../query/picks";
import { grain, op, primitive, wireFilterSchema } from "./query";
import { either, map, strict } from "./strict";

/**
 * One control's pick as a viewer sends it: values with an operator, a date range, or a filter
 * for each source, which holds values only and stays within its limits (`writtenProblem`, the
 * rule a tile applies too).
 */
export const pick = either([
	strict({ op, values: z.array(primitive).max(100).readonly() }),
	strict({ last: z.int().min(1).max(10_000), unit: grain, includeCurrent: z.boolean() }),
	strict({ from: z.string().max(40), to: z.string().max(40) }),
	strict({ bySource: map(wireFilterSchema) }),
]).superRefine((given, ctx) => {
	if (!("bySource" in given)) return;
	const problem = writtenProblem("filters", given.bySource);
	if (problem !== undefined) ctx.addIssue({ code: "custom", message: problem });
});

/** A viewer's picks by control id, as the tile endpoints and a shared link accept them. */
export const picksSchema = map(pick);
