import { useEffect, useRef, useState } from "react";

/**
 * Focus on a tab's button once it is drawn: after a rename, a move or a removal the button the
 * person meant may be new, or in a new place, only on the next drawing.
 */
export function useFocusTab() {
	const strip = useRef<HTMLDivElement>(null);
	const [wanted, setWanted] = useState<string>();
	useEffect(() => {
		if (wanted === undefined) return;
		const button = strip.current?.querySelector<HTMLElement>(
			`[role="tab"][data-tab="${CSS.escape(wanted)}"]`,
		);
		if (button === null || button === undefined) return;
		button.focus({ preventScroll: true });
		setWanted(undefined);
	});
	return { strip, focusTab: setWanted };
}
