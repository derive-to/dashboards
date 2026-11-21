import { parseDocument } from "../schema/document";
import type { Issue } from "../types/primitives";
import { repairLayout } from "./layout";
import type { Doc } from "./types";

/** The spec version this library writes. */
export const SPEC_VERSION = 1;

/** One step of the document format: what turns a document at `from` into one at `from + 1`. */
export type Upgrade = {
	from: number;
	up: (raw: Record<string, unknown>) => Record<string, unknown>;
};

/** The core's steps, in order. Empty while the format is at its first version. */
export const DOCUMENT_UPGRADES: readonly Upgrade[] = [];

export type Loaded = { ok: true; doc: Doc; upgraded: boolean } | { ok: false; issues: Issue[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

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
	const parsed = parseDocument(doc);
	return parsed.ok
		? { ok: true, doc: repairLayout(parsed.doc), upgraded: version !== start }
		: parsed;
}
