import type { Clash } from "@derive-to/dashboards-core";
import { useState } from "react";

/** Whose value stays, of one that two people both changed. */
export type Choice = "yours" | "theirs";

/** A clash by its name on the document. */
export const clashKey = ({ at }: Pick<Clash, "at">) => JSON.stringify(at);

/**
 * What a person picked for each clash of a review. Nothing is written until they publish, so a
 * pick can be changed; a review of another version starts with none picked.
 */
export function useChoices(clashes: readonly Clash[], head: number | undefined) {
	const [picked, setPicked] = useState<{
		head: number | undefined;
		by: ReadonlyMap<string, Choice>;
	}>({
		head,
		by: new Map(),
	});
	const by = picked.head === head ? picked.by : new Map<string, Choice>();
	return {
		of: (clash: Clash) => by.get(clashKey(clash)),
		pick: (clash: Clash, choice: Choice) => {
			setPicked({ head, by: new Map([...by, [clashKey(clash), choice]]) });
		},
		/** The ones still to decide. */
		left: clashes.filter((clash) => !by.has(clashKey(clash))).length,
		theirs: clashes.filter((clash) => by.get(clashKey(clash)) === "theirs").map(({ at }) => at),
	};
}
