import { z } from "zod";
import { didYouMean } from "../model/validate/fields";
import { RESERVED_KEY } from "../model/validate/issues";
import { unionError } from "./union-error";

/**
 * The one way an object is checked: every schema of input (documents, commands, queries, bodies,
 * views, drills) builds its objects with `strict`, so a key the shape does not have is refused at
 * any depth, never dropped. A dropped key is how a misplaced `lock` once left a dashboard
 * unlocked. `laws/strict.laws.test.ts` walks every schema and holds each object to it.
 */

const sentence = (keys: readonly string[]) => keys.map((key) => `"${key}"`).join(", ");

/** The keys the object that refused a key has, read from the schema itself, so `.extend` keeps it right. */
function knownKeys(inst: unknown): string[] {
	return inst instanceof z.ZodObject ? Object.keys(inst.shape) : [];
}

/** One unknown key in words: what it is, and the key it most likely meant. */
function unknownKey(key: string, known: readonly string[]): string {
	return `Unknown key "${key}".${didYouMean(key, known)}`;
}

/** The message for keys a shape does not have: each named, the nearest valid key offered, and the keys it takes. */
const unknownKeys: z.core.$ZodErrorMap = (issue) => {
	if (issue.code !== "unrecognized_keys") return;
	const known = knownKeys(issue.inst);
	const named = issue.keys.map((key) => unknownKey(key, known)).join(" ");
	return known.length === 0 ? named : `${named} The keys here are ${sentence(known)}.`;
};

/**
 * Where a problem is, as every schema of input reports it: its path, and for one unknown key
 * the key itself, so a key unknown at the root is not at `[]`. Several keys stay at their object.
 */
export function pathOf(problem: z.core.$ZodIssue): (string | number)[] {
	const path = problem.path.map((key) => (typeof key === "number" ? key : String(key)));
	if (problem.code !== "unrecognized_keys" || problem.keys.length !== 1) return path;
	return [...path, ...problem.keys];
}

/** An object of exactly these keys: an unknown one is refused, by name, with the key it most likely meant. */
export function strict<const S extends z.core.$ZodLooseShape>(shape: S) {
	return z.strictObject(shape, { error: unknownKeys });
}

/**
 * An object whose other keys belong to someone else and are kept as they are: a renderer's
 * display options (checked against the renderer, `documentDisplayIssues`) and a plugin's `ext`
 * data. The only objects not `strict`; the strictness law names each one.
 */
export function open<const S extends z.core.$ZodLooseShape>(shape: S) {
	return z.looseObject(shape);
}

/** The keys of each option that tell it apart: its own, less those every object option has. */
function distinguishing(options: readonly z.core.SomeType[]): string[][] {
	const keys = options.map((option) => knownKeys(option));
	const objects = keys.filter((k) => k.length > 0);
	const common = (key: string) => objects.every((k) => k.includes(key));
	return keys.map((k) => k.filter((key) => objects.length < 2 || !common(key)));
}

/**
 * One of several shapes, as every schema of input writes a union: a value that fits none is
 * refused with the problem of the shape it is nearest (an unknown key first, with the key it
 * most likely meant), never zod's bare "Invalid input".
 */
export function either<const T extends readonly [z.core.SomeType, ...z.core.SomeType[]]>(
	options: T,
) {
	return z.union(options, { error: unionError(distinguishing(options)) });
}

const reserved = (text: string) => `"${text}" is reserved and cannot be a key; pick another name.`;

/** A name: 1 to 200 characters. */
export const name = z.string().min(1).max(200);

/**
 * A name used as a key of a map (widgets, queries, filters by source, picks, ext): a name, and
 * never one JavaScript objects reserve, which a map would swallow into its prototype instead of
 * keeping. Every `z.record` of input is keyed by it; the strictness law holds that.
 */
export const key = name.refine((text) => !RESERVED_KEY.test(text), {
	error: (issue) => reserved(String(issue.input)),
});

/**
 * Refuses an own `__proto__` key before a record reads the map: zod's record skips that key
 * without running `key` on it, so a map from `JSON.parse` would lose the entry with no word.
 */
function ownProto(input: unknown, ctx: z.RefinementCtx): unknown {
	if (typeof input === "object" && input !== null && Object.hasOwn(input, "__proto__"))
		ctx.addIssue({ code: "custom", message: reserved("__proto__"), path: ["__proto__"], input });
	return input;
}

/**
 * A map of input, keyed by `key`: every key a reserved name refuses is refused at its path,
 * `__proto__` from JSON too. The strictness law holds every map of input to be one of these.
 */
export const map = <V extends z.ZodType>(value: V) =>
	z.preprocess(
		ownProto,
		// A key refused says why (`reserved`), not zod's "Invalid key in record".
		z.record(key, value, {
			error: (issue) => (issue.code === "invalid_key" ? issue.issues[0]?.message : undefined),
		}),
	);

/** The step every `map` takes before its record, for the strictness law to find. */
export const MAP_GUARD = ownProto;
