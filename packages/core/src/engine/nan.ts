import { EngineError } from "../error/refusal";

/** The one refusal for a stored NaN in a decimal column: it is not an exact number. */
export const nanRefusal = () =>
	new EngineError(
		"NUMERIC_STORAGE",
		"A decimal column this query reads holds NaN, which is not an exact number.",
	);

/** Notes, across one request's statements, that a stored exact value was no operand. */
export type Seen = { unread: boolean };

/**
 * Reads the level of the worst stored exact value (`storedPart`): refuses a NaN (2), and notes
 * a value that is no operand (1), which `sqlUnread` then counts.
 */
export function checkStored(level: unknown, seen: Seen): void {
	const worst = Number(level ?? 0);
	if (worst >= 2) throw nanRefusal();
	if (worst >= 1) seen.unread = true;
}
