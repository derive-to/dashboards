import { memberIdOf } from "../member";
import { isSensitive, sensitiveOwners } from "../sensitive";
import type { DimensionDef, Model } from "../types";

/**
 * Why the model keeps a dimension from some viewers, in words for a refusal: it is hidden, it is
 * marked sensitive, or it reads a column a sensitive member reads (which names that member).
 * None for a dimension it keeps from nobody. One wording for every check of the model that
 * refuses such a field where it would show to everyone: a records column, a records title, a
 * preferred Breakdown field.
 */
export function keptWords(
	model: Model,
	at: { source: string; name: string },
	def: DimensionDef,
): string | undefined {
	if (def.hidden === true) return "is hidden";
	if (!isSensitive(model, at.source, at.name)) return undefined;
	const own = memberIdOf(at.source, at.name);
	const others = sensitiveOwners(model, at.source, at.name).filter((id) => id !== own);
	return others.length === 0
		? "is sensitive"
		: `reads a column that the sensitive ${others.map((id) => `"${id}"`).join(", ")} reads, so it is sensitive too`;
}
