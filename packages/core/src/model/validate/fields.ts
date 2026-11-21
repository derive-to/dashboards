import type { Issue } from "../../types/primitives";
import { issue, type Path } from "./issues";

// A model is plain data, and a literal passed to `defineModel` keeps its own type, so the type
// checker does not refuse a field it does not know. A misspelled `where` or `policy` would be
// read as absent: every row counted, every row shown. These checks name each such field.

/** Reads a value of the model at a path and names what it does not know. */
export type Check = (value: unknown, path: Path) => Issue[];

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose =>
	typeof v === "object" && v !== null && !Array.isArray(v);

/** A field name's letters. Field names are plain identifiers, so each code unit is a letter. */
const letters = (word: string) => Array.from({ length: word.length }, (_v, i) => word.charAt(i));

/** How many single-letter edits turn one word into the other. */
function distance(a: string, b: string): number {
	const across = letters(b);
	let row = Array.from({ length: across.length + 1 }, (_v, i) => i);
	for (const [i, letter] of letters(a).entries()) {
		const next = [i + 1];
		for (const [j, other] of across.entries()) {
			const swap = (row[j] ?? 0) + (letter === other ? 0 : 1);
			next.push(Math.min(swap, (row[j + 1] ?? 0) + 1, (next[j] ?? 0) + 1));
		}
		row = next;
	}
	return row[across.length] ?? 0;
}

/**
 * The known fields a misspelled one may have meant, the likeliest first: each at most two edits
 * away, and under half its letters.
 */
export function nearTo(key: string, known: readonly string[]): string[] {
	const scored = known.map((name) => ({
		name,
		edits: distance(key.toLowerCase(), name.toLowerCase()),
	}));
	return scored
		.filter(({ edits }) => edits <= 2 && edits * 2 <= key.length)
		.toSorted((x, y) => x.edits - y.edits)
		.map(({ name }) => name);
}

/** The known field a misspelled one most likely meant (`nearTo`); none when none is near. */
export const nearest = (key: string, known: readonly string[]): string | undefined =>
	nearTo(key, known)[0];

/** The one way a message offers a name: ` Did you mean "x"?`, or nothing when there is none. */
export const meant = (near: string | undefined) =>
	near === undefined ? "" : ` Did you mean "${near}"?`;

/** The offer for a mistyped name: the known name it most likely meant, in `meant`'s words. */
export const didYouMean = (key: string, known: readonly string[]) => meant(nearest(key, known));

function unknownField(what: string, key: string, known: readonly string[]): string {
	return `"${key}" is not a field of ${what}.${didYouMean(key, known)} Its fields are ${known.join(", ")}.`;
}

/** What a value is, in a word, for a message that says what it should have been. */
function kindOf(value: unknown): string {
	if (Array.isArray(value)) return "a list";
	if (value === null) return "null";
	return typeof value === "object" ? "an object" : `a ${typeof value}`;
}

/**
 * Named when a value is not the object, map or list it must be. Left alone, a list where an
 * object belongs has none of the object's fields, so each would be read as absent: a rule's
 * `when` given as a list would match everyone.
 */
function misshapen(what: string, wanted: string, value: unknown, path: Path): Issue {
	return issue("MODEL_SHAPE", path, `${capital(what)} is ${wanted}, not ${kindOf(value)}.`);
}

const capital = (what: string) => what.charAt(0).toUpperCase() + what.slice(1);

/**
 * An object with these fields and no others; `inside` checks the values of some of them, and
 * `removed` says where a field an earlier release had went. A value that is there and is not an
 * object is named.
 */
export function fields(
	what: string,
	known: readonly string[],
	inside: Readonly<Record<string, Check>> = {},
	removed: Readonly<Record<string, string>> = {},
): Check {
	return (value, path) => {
		if (value === undefined) return [];
		if (!isObject(value)) return [misshapen(what, "an object", value, path)];
		const unknown = Object.keys(value)
			.filter((key) => !known.includes(key))
			.map((key) => {
				const went = Object.hasOwn(removed, key) ? removed[key] : undefined;
				return issue("MODEL_FIELD_UNKNOWN", [...path, key], went ?? unknownField(what, key, known));
			});
		const deeper = Object.entries(inside).flatMap(([key, check]) =>
			check(value[key], [...path, key]),
		);
		return [...unknown, ...deeper];
	};
}

/** Every value of a map by name (sources, measures). A value that is there and is not a map is named. */
export function mapOf(what: string, check: Check): Check {
	return (value, path) => {
		if (value === undefined) return [];
		if (!isObject(value)) return [misshapen(what, "a map by name", value, path)];
		return Object.entries(value).flatMap(([key, v]) => check(v, [...path, key]));
	};
}

/** Every entry of a list (a policy's rules, a filter's all). A value that is there and is not a list is named. */
export function listOf(what: string, check: Check = () => []): Check {
	return (value, path) => {
		if (value === undefined) return [];
		if (!Array.isArray(value)) return [misshapen(what, "a list", value, path)];
		return value.flatMap((v: unknown, i) => check(v, [...path, i]));
	};
}

/** A field that is a word or an object (a policy's name or its rules): the word passes, the rest is checked. */
export const orWord =
	(check: Check): Check =>
	(value, path) =>
		typeof value === "string" ? [] : check(value, path);

/** A field that is one of a few words or an object (a rule's allow): another word is named. */
export function orWords(what: string, words: readonly string[], check: Check): Check {
	return (value, path) => {
		if (typeof value !== "string") return check(value, path);
		if (words.includes(value)) return [];
		const named = words.map((word) => `"${word}"`).join(", ");
		return [
			issue("MODEL_SHAPE", path, `${capital(what)} is ${named} or an object, not "${value}".`),
		];
	};
}

/** A field that is a word or a list of words (a rule's channel, a policy's via). */
export function wordOrList(what: string): Check {
	return (value, path) => {
		const words = Array.isArray(value) ? value : [value];
		const fits = value === undefined || words.every((word) => typeof word === "string");
		return fits ? [] : [misshapen(what, "a word or a list of words", value, path)];
	};
}

/** A field that is `false` or an object (a source's drill). */
export const orFalse =
	(check: Check): Check =>
	(value, path) =>
		value === false ? [] : check(value, path);

/**
 * The check of the first of these fields an object holds itself: a filter's `all`, a tenant's
 * `via`. An object that holds none is read by `otherwise`.
 */
export function byKey(
	what: string,
	variants: Readonly<Record<string, Check>>,
	otherwise: Check,
): Check {
	return (value, path) => {
		if (value === undefined) return [];
		if (!isObject(value)) return [misshapen(what, "an object", value, path)];
		const key = Object.keys(variants).find((k) => Object.hasOwn(value, k));
		const check = key === undefined ? otherwise : variants[key];
		return check === undefined ? [] : check(value, path);
	};
}

/** The check of an object's `kind`. A kind that does not exist is named by the shape check. */
export function byKind(what: string, variants: Readonly<Record<string, Check>>): Check {
	return (value, path) => {
		if (value === undefined) return [];
		if (!isObject(value)) return [misshapen(what, "an object", value, path)];
		const kind = value["kind"];
		const known = typeof kind === "string" && Object.hasOwn(variants, kind);
		const check = known ? variants[kind] : undefined;
		return check === undefined ? [] : check(value, path);
	};
}

/** An object that must hold one of these fields and holds none of them. */
export function lacking(what: string, keys: readonly string[]): Check {
	return (value, path) => {
		if (!isObject(value)) return [];
		const near = Object.keys(value)
			.map((key) => nearest(key, keys))
			.find((name) => name !== undefined);
		return [issue("MODEL_SHAPE", path, `${what} holds one of ${keys.join(", ")}.${meant(near)}`)];
	};
}
