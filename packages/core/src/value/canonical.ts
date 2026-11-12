import canonicalize from "canonicalize";

/**
 * The JSON Canonicalization Scheme (RFC 8785): sorted keys, fixed number and string forms,
 * so two equal values give the same text whatever order their keys were written in.
 */
export function canonical(value: unknown): string {
	return canonicalize(value) ?? "null";
}
