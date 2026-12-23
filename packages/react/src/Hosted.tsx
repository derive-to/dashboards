import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { InHostPanel } from "./drill/host";

/** A panel drawn in an element of the host's, flush in it; nothing while the element is not there. */
export function Hosted({ into, children }: { into: HTMLElement | null; children: ReactNode }) {
	if (into === null) return null;
	return createPortal(
		<div className="dd-hosted">
			<InHostPanel.Provider value={true}>{children}</InHostPanel.Provider>
		</div>,
		into,
	);
}
