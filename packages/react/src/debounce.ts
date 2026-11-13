import { useEffect, useState } from "react";

/**
 * The value once it has stopped changing for `ms`: what a search box or a builder sends, so
 * typing asks the server once when it pauses rather than once a keystroke.
 */
export function useDebounced<T>(value: T, ms: number): T {
	const [settled, setSettled] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => {
			setSettled(value);
		}, ms);
		return () => {
			clearTimeout(timer);
		};
	}, [value, ms]);
	return settled;
}
