import { parseDocument } from "../schema/document";
import type { Issue } from "../types/primitives";
import { repairLayout } from "./layout";
import type { Doc } from "./types";

/** Why a document with a variable leaf does not load: the library has no variables. */
export const VARIABLE_LEAF_GONE =
	"A filter uses a variable, which the library no longer has: a host's own values travel in its context (`DashOptions.context`).";

/** The spec version this library writes. */
export const SPEC_VERSION = 1;

/** One step of the document format: what turns a document at `from` into one at `from + 1`. */
export type Upgrade = {
	from: number;
	up: (raw: Record<string, unknown>) => Record<string, unknown>;
};

/** The core's steps, in order. Empty while the format is at its first version. */
export const DOCUMENT_UPGRADES: readonly Upgrade[] = [];

export type Loaded =
	| {
			ok: true;
			doc: Doc;
			upgraded: boolean;
			/** The document as written, before its layout was repaired: what a layout check reads. */
			written: Doc;
	  }
	| { ok: false; issues: Issue[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A document without its `variable` controls. The library once took them and never did anything
 * with them (no pick for one was ever accepted), so a document that has one reads as without it.
 */
function withoutVariableControls(doc: Record<string, unknown>): Record<string, unknown> {
	const controls = doc["controls"];
	if (!Array.isArray(controls)) return doc;
	const kept = controls.filter((c) => !(isRecord(c) && c["kind"] === "variable"));
	return kept.length === controls.length ? doc : { ...doc, controls: kept };
}

/**
 * Whether a field is what a plugin or a renderer keeps in a document, its own shape and never
 * the library's filters: the document's `ext`, and a widget's `display`. A source, widget or
 * query that happens to be named so is read like any other.
 */
const ownedElsewhere = (path: readonly (string | number)[], key: string) =>
	(path.length === 0 && key === "ext") ||
	(path.length === 2 && path[0] === "widgets" && key === "display");

/** The parts of a value a filter could be in: a list's items, an object's fields. */
function partsOf(value: unknown, path: readonly (string | number)[]): [string | number, unknown][] {
	if (Array.isArray(value)) return [...value.entries()];
	if (!isRecord(value)) return [];
	return Object.entries(value).filter(([key]) => !ownedElsewhere(path, key));
}

const isVariableLeaf = (value: unknown) =>
	isRecord(value) && "member" in value && "op" in value && "variable" in value;

/** Where a filter leaf that names a variable is, if one is anywhere the document holds filters. */
function variableLeafPath(
	value: unknown,
	path: (string | number)[] = [],
): (string | number)[] | undefined {
	if (isVariableLeaf(value)) return path;
	for (const [key, item] of partsOf(value, path)) {
		const found = variableLeafPath(item, [...path, key]);
		if (found !== undefined) return found;
	}
	return undefined;
}

/** A document refused for a variable leaf, or undefined when it has none. */
function refusedForVariable(doc: Record<string, unknown>): Loaded | undefined {
	const leaf = variableLeafPath(doc);
	return leaf === undefined
		? undefined
		: {
				ok: false,
				issues: [{ code: "DOCUMENT_INVALID", message: VARIABLE_LEAF_GONE, path: leaf }],
			};
}

/** A document at the current version, checked and its layout repaired. */
function parsedAt(doc: Record<string, unknown>, upgraded: boolean): Loaded {
	const parsed = parseDocument(withoutVariableControls(doc));
	return parsed.ok
		? { ok: true, doc: repairLayout(parsed.doc), upgraded, written: parsed.doc }
		: parsed;
}

/**
 * A stored document as this version reads it: brought up to the current spec version one step
 * at a time, checked against the schema, and its layout repaired. A document a newer library
 * wrote is refused (DOCUMENT_TOO_NEW), never guessed at; an invalid one returns every problem.
 * One written with no specVersion is at the current one, as the schema defaults it.
 */
export function loadDocument(
	raw: unknown,
	upgrades: readonly Upgrade[] = DOCUMENT_UPGRADES,
): Loaded {
	const given = isRecord(raw) ? (raw["specVersion"] ?? SPEC_VERSION) : undefined;
	if (!isRecord(raw) || typeof given !== "number") {
		return {
			ok: false,
			issues: [
				{
					code: "DOCUMENT_INVALID",
					message: "A document has a numeric specVersion.",
					path: ["specVersion"],
				},
			],
		};
	}
	let doc = raw;
	let version = given;
	if (version > SPEC_VERSION) {
		const message = `The document is at spec version ${version}; this library reads up to ${SPEC_VERSION}.`;
		return { ok: false, issues: [{ code: "DOCUMENT_TOO_NEW", message, path: ["specVersion"] }] };
	}
	const start = version;
	for (const step of upgrades.filter((u) => u.from >= start).toSorted((a, b) => a.from - b.from)) {
		if (step.from !== version) break;
		doc = { ...step.up(doc), specVersion: step.from + 1 };
		version = step.from + 1;
	}
	return refusedForVariable(doc) ?? parsedAt(doc, version !== start);
}
