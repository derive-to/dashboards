import type { DocumentRefusalCode } from "../error/codes";
import type { Issue } from "../types/primitives";
import type { Doc } from "./types";

/** What a command does to a document: the new document, or why it was refused. */
export type Outcome = { ok: true; doc: Doc } | { ok: false; issue: Issue };

export const ok = (doc: Doc): Outcome => ({ ok: true, doc });

export const refuse = (code: DocumentRefusalCode, message: string): Outcome => ({
	ok: false,
	issue: { code, message, path: [] },
});
