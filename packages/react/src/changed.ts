import { useEffect, useRef } from "react";

/** Runs `then` each time `value` changes after the first render: never on the first. */
export function useChanged(value: string | number | undefined, then: () => void) {
	const last = useRef(value);
	const run = useRef(then);
	run.current = then;
	useEffect(() => {
		if (Object.is(last.current, value)) return;
		last.current = value;
		run.current();
	}, [value]);
}
