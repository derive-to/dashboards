import { memberIdOf } from "../member";
import type { Sensitivity } from "../sensitive";
import type { DimensionDef } from "../types";

/**
 * Why the model keeps a dimension from some viewers, in words for a refusal: it is hidden, it is
 * marked sensitive, or it reads a column a sensitive member reads (which names that member).
 * None for a dimension it keeps from nobody. One wording for every check of the model that
 * refuses such a field where it would show to everyone: a records column, a records title, a
 * preferred Breakdown field.
 */
export function keptWords(
	sensitivity: Sensitivity,
	at: { source: string; name: string },
	def: DimensionDef,
): string | undefined {
	if (def.hidden === true) return "is hidden";
	const own = memberIdOf(at.source, at.name);
	const owners = sensitivity.owners(own);
	if (owners.length === 0) return undefined;
	const others = owners.filter((id) => id !== own);
	return others.length === 0
		? "is sensitive"
		: `reads a column that the sensitive ${others.map((id) => `"${id}"`).join(", ")} reads, so it is sensitive too`;
}
