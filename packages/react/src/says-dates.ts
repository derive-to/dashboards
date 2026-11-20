import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useState,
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

/** Whether a bar mounted under `claim` says the dates, and the claim to give the bars. */
export function useDatesSaid() {
	const [bars, setBars] = useState(0);
	const claim = useCallback<Claim>(() => {
		setBars((count) => count + 1);
		return () => {
			setBars((count) => count - 1);
		};
	}, []);
	return { said: bars > 0, claim };
}
