import type { Widget } from "@derive-to/dashboards-core";
import { createContext, useContext } from "react";
import type { BuilderState } from "./base";
import type { Builder } from "./useBuilder";

/**
 * A kind whose queries have names of their own, in the builder: it edits one of them at a time,
 * and what it saves and previews is the widget with all of them. None for a kind that reads one
 * query named "main".
 */
export type BuiltSlots = {
	names: readonly string[];
	/** The one being edited. */
	slot: string;
	pick: (name: string) => void;
	/** The widget with this query in its place, or none while one it needs is missing. */
	whole: (state: BuilderState) => Widget | undefined;
};
export const SlotsContext = createContext<BuiltSlots | undefined>(undefined);

/** The widget a builder has made: what Save saves and the preview draws. */
export function useBuilt(b: Builder): Widget | undefined {
	const slots = useContext(SlotsContext);
	return slots === undefined ? b.widget : slots.whole(b.state);
}
