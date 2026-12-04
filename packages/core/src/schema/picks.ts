import { z } from "zod";
import { grain, op, primitive } from "./query";
import { either, map, strict } from "./strict";

/** One control's pick as a viewer sends it: values with an operator, or a date range. */
export const pick = either([
	strict({ op, values: z.array(primitive).max(100).readonly() }),
	strict({ last: z.int().min(1).max(10_000), unit: grain, includeCurrent: z.boolean() }),
	strict({ from: z.string().max(40), to: z.string().max(40) }),
]);

/** A viewer's picks by control id, as the tile endpoints and a shared link accept them. */
export const picksSchema = map(pick);
