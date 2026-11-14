import { z } from "zod";
import { grain, name, op, primitive } from "./query";

/** One control's pick as a viewer sends it: values with an operator, a date range, or one value. */
export const pick = z.union([
	z.strictObject({ op, values: z.array(primitive).max(100).readonly() }),
	z.strictObject({ last: z.int().min(1).max(10_000), unit: grain, includeCurrent: z.boolean() }),
	z.strictObject({ from: z.string().max(40), to: z.string().max(40) }),
	primitive,
]);

/** A viewer's picks by control id, as the tile endpoints and a shared link accept them. */
export const picksSchema = z.record(name, pick);
