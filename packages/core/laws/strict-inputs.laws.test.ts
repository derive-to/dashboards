import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { agentQuerySchema } from "../src/schema/agent-query";
import { parseCommands, parseWidget } from "../src/schema/commands";
import { parseDocument } from "../src/schema/document";
import { drillStateSchema } from "../src/schema/drill";
import { picksSchema } from "../src/schema/picks";
import { parseWireQuery } from "../src/schema/query";
import { everyCommand, fullDocument, fullDrill, fullPicks, fullQuery } from "./strict-fixtures";

/**
 * Strictness on inputs: on a document, a command of every kind, a free query, an agent's
 * question, picks and a drill, each with every kind of object, a key added to any object is
 * refused at that object, and a key misspelt anywhere is refused with the key it most likely
 * meant. Only a renderer's display options and a plugin's ext entry keep keys of their own.
 */

type Path = (string | number)[];
type Problem = { path: readonly (string | number)[]; message: string };
type Parse = (input: unknown) => Problem[];

const issuesOf = (r: { ok: true } | { ok: false; issues: Problem[] }) => (r.ok ? [] : r.issues);
const zodIssues =
	(schema: z.ZodType): Parse =>
	(input) => {
		const r = schema.safeParse(input);
		return r.success
			? []
			: r.error.issues.map((i) => ({
					path: i.path.map((p) => (typeof p === "number" ? p : String(p))),
					message: i.message,
				}));
	};
const commandIssues: Parse = (c) =>
	issuesOf(parseCommands([c])).map((i) => ({ ...i, path: i.path.slice(1) }));

/** Each input, the parse that checks it, and the keys under which it holds maps (any name is a key). */
const CASES: [string, unknown, Parse, readonly string[]][] = [
	[
		"document",
		fullDocument,
		(d) => issuesOf(parseDocument(d)),
		["widgets", "queries", "bySource", "ext"],
	],
	...everyCommand.map((c): [string, unknown, Parse, readonly string[]] => [
		`command ${c.type}`,
		c,
		commandIssues,
		["queries"],
	]),
	["widget", fullDocument.widgets.w, (w) => issuesOf(parseWidget(w)), ["queries"]],
	["query", fullQuery, (q) => issuesOf(parseWireQuery(q)), []],
	["agent question", fullQuery, zodIssues(agentQuerySchema), []],
	["picks", fullPicks, zodIssues(picksSchema), [""]],
	["drill", fullDrill, zodIssues(drillStateSchema), ["picks"]],
];

const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v !== null && !Array.isArray(v);

/** The path of every object in a value, the value itself first. */
function objectPaths(value: unknown, at: Path = []): Path[] {
	if (Array.isArray(value)) return value.flatMap((v, i) => objectPaths(v, [...at, i]));
	if (!isObject(value)) return [];
	return [at, ...Object.entries(value).flatMap(([k, v]) => objectPaths(v, [...at, k]))];
}

/** The value at a path. */
const at = (value: unknown, path: Path): unknown =>
	path.reduce<unknown>(
		(v, k) => (v === null || typeof v !== "object" ? undefined : Reflect.get(v, k)),
		value,
	);

/** The value with the object at a path changed. */
function changed(
	value: unknown,
	path: Path,
	change: (o: Record<string, unknown>) => object,
): unknown {
	const [head, ...rest] = path;
	if (head === undefined) return isObject(value) ? change(value) : value;
	if (Array.isArray(value))
		return Array.from<unknown, unknown>(value, (v, i) =>
			i === head ? changed(v, rest, change) : v,
		);
	return isObject(value) ? { ...value, [head]: changed(value[head], rest, change) } : value;
}

/** A renderer's display options and a plugin's ext entry keep keys of their own. */
const isOpen = (path: Path) =>
	path.at(-1) === "display" || (path.length === 2 && path[0] === "ext");
const startsWith = (path: readonly (string | number)[], prefix: Path) =>
	prefix.every((p, i) => path[i] === p);
const DISCRIMINATORS = new Set(["type", "kind", "by"]);

/** The objects where an added key went unnamed: refused nowhere at or under the object, or not at all. */
function unnamedAdditions(input: unknown, parse: Parse): Path[] {
	return objectPaths(input)
		.filter((path) => !isOpen(path))
		.filter((path) => {
			const problems = parse(
				changed(input, path, (o) => ({ ...o, zzunknown: { zzunknown: true } })),
			);
			return !problems.some(
				(p) => startsWith(p.path, path) && `${p.message} ${p.path.join(".")}`.includes("zzunknown"),
			);
		});
}

/** The longest key of an object that is not what tells a union's shapes apart. */
const keyToMisspell = (object: unknown) =>
	Object.keys(Object.assign({}, object))
		.filter((k) => !DISCRIMINATORS.has(k))
		.toSorted((a, b) => b.length - a.length)[0];

/** The objects where a misspelt key (its longest, with an "x" added) was not met with the key it meant. */
function unmeantMisspellings(input: unknown, parse: Parse, maps: readonly string[]): string[] {
	return objectPaths(input)
		.filter((path) => !isOpen(path) && !maps.includes(String(path.at(-1) ?? "")))
		.flatMap((path) => {
			const key = keyToMisspell(at(input, path));
			if (key === undefined) return [];
			const typo = changed(input, path, ({ [key]: value, ...rest }) => ({
				...rest,
				[`${key}x`]: value,
			}));
			const meant = parse(typo).some((p) => p.message.includes(`Did you mean "${key}"?`));
			return meant ? [] : [`${path.join(".")}.${key}`];
		});
}

describe("an unknown key anywhere in an input", () => {
	it.each(CASES)("%s: is accepted as written", (_name, input, parse) => {
		expect(parse(input)).toEqual([]);
	});

	it.each(CASES)(
		"%s: is refused at whichever object it is added to, by name",
		(_name, input, parse) => {
			expect(objectPaths(input).length).toBeGreaterThan(0);
			expect(unnamedAdditions(input, parse)).toEqual([]);
		},
	);

	it.each(CASES)(
		"%s: is refused when misspelt, with the key it most likely meant",
		(_name, input, parse, maps) => {
			expect(unmeantMisspellings(input, parse, maps)).toEqual([]);
		},
	);
});
