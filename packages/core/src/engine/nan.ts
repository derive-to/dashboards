import { EngineError } from "../error/refusal";

/** The one refusal for a stored NaN in a decimal column: it is not an exact number. */
export const nanRefusal = () =>
	new EngineError(
		"NUMERIC_STORAGE",
		"A decimal column this query reads holds NaN, which is not an exact number.",
	);

/** Refuses when a count of NaN values is above zero, however a reader counted them. */
export function refuseNaN(count: unknown): void {
	if (Number(count ?? 0) > 0) throw nanRefusal();
}
