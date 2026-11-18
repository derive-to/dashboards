import { NULL_OPS } from "../query/filter";

const isNullOp = (op: unknown) => NULL_OPS.some((known) => known === op);

/**
 * "is set" and "is not set" read no values, so a test with either that leaves `values` out (and
 * names no viewer or variable) is given an empty list before it is checked. Everything else is
 * returned as it came.
 */
export function withNullOpValues(input: unknown): unknown {
	if (Array.isArray(input)) return input.map((item) => withNullOpValues(item));
	if (typeof input !== "object" || input === null) return input;
	const out: Record<string, unknown> = Object.fromEntries(
		Object.entries(input).map(([key, value]) => [key, withNullOpValues(value)]),
	);
	const bare = isNullOp(out["op"]) && !("values" in out || "viewer" in out || "variable" in out);
	return bare ? { ...out, values: [] } : out;
}
