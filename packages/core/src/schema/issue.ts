import { z } from "zod";
import {
	CATALOG_ISSUES,
	DOCUMENT_REFUSALS,
	type IssueCode,
	MODEL_ISSUES,
	RESULT_WARNINGS,
} from "../error/codes";
import type { Issue } from "../types/primitives";

/** Every code an `Issue` can carry, checked by membership: an unknown code is refused. */
const knownCodes = new Set<string>([
	...Object.keys(MODEL_ISSUES),
	...Object.keys(CATALOG_ISSUES),
	...Object.keys(DOCUMENT_REFUSALS),
	...Object.keys(RESULT_WARNINGS),
	"QUERY_INVALID",
]);
const issueCode = z.custom<IssueCode>((v) => typeof v === "string" && knownCodes.has(v));

export const issue = z.looseObject({
	code: issueCode,
	message: z.string(),
	path: z.array(z.union([z.string(), z.number()])).readonly(),
}) satisfies z.ZodType<Issue>;
