import {
	createContext,
	useContext,
	useEffect,
	useLayoutEffect,
	useState,
	useSyncExternalStore,
} from "react";

// Where a dashboard's dates are said. A filter bar whose date control says them tells the
// dashboard so while it is mounted, and the dashboard then leaves them out under its tabs. A
// bar that does not say so keeps that line: the dates are always said somewhere, and once.

/** Tells the dashboard a bar says the dates; what it returns takes that back. */
type Claim = () => () => void;

export const SaysDatesContext = createContext<Claim | null>(null);

const useLayout = typeof document === "undefined" ? useEffect : useLayoutEffect;

/**
 * For a filter bar whose date control says the dashboard's dates (`FilterBarProps.span`): it
 * tells the dashboard so for as long as it is mounted, and the dashboard leaves the dates out
 * under its tabs. The built-in bar calls it, so a bar that wraps the built-in one need not.
 * Outside a dashboard it does nothing.
 */
export function useSaysDates(): void {
	const claim = useContext(SaysDatesContext);
	useLayout(() => claim?.(), [claim]);
}

/**
 * How many bars say the dates, and who is told when that changes. Kept apart from the
 * dashboard's own state: a bar's claim draws again only what reads it (the line under the
 * tabs), not the grid and every tile on it.
 */
function claims() {
	let bars = 0;
	const heard = new Set<() => void>();
	const tell = (by: number) => {
		bars += by;
		for (const hear of heard) hear();
	};
	return {
		claim: (): (() => void) => {
			tell(1);
			return () => {
				tell(-1);
			};
		},
		subscribe: (hear: () => void) => {
			heard.add(hear);
			return () => {
				heard.delete(hear);
			};
		},
		said: () => bars > 0,
	};
}

/** A dashboard's record of whether a bar says its dates: the claim to give the bars, and the record to read. */
export type DatesSaid = ReturnType<typeof claims>;

/** One record a dashboard, made once. */
export function useDatesSaid(): DatesSaid {
	const [record] = useState(claims);
	return record;
}

const unsaid = () => false;

/** Whether a bar says the dates now. On a server none has said so yet. */
export const useSaid = (record: DatesSaid): boolean =>
	useSyncExternalStore(record.subscribe, record.said, unsaid);
