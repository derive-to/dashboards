import { useEffect, useRef } from "react";
import { useDashboards } from "./context";

/** Cancel, focused when Restore asks to confirm: a second Enter never restores by accident. */
export function CancelRestore({ busy, onCancel }: { busy: boolean; onCancel: () => void }) {
	const { messages } = useDashboards();
	const cancel = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		cancel.current?.focus();
	}, []);
	return (
		<button
			ref={cancel}
			type="button"
			className="dd-button dd-quiet"
			disabled={busy}
			onClick={onCancel}
		>
			{messages.cancel}
		</button>
	);
}
