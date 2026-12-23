import { type ReactNode, useEffect, useMemo, useState } from "react";
import { SWRConfig } from "swr";
import { defaultConfigOptions, initCache } from "swr/_internal";

type Wake = "initFocus" | "initReconnect";
const WAKES: readonly Wake[] = ["initFocus", "initReconnect"];

/** A cache that lasts as long as it is held, and what wakes its reads when the window comes back. */
function heldCache() {
	const wake = new Map<Wake, () => void>();
	const keep = (name: Wake) => (listener: () => void) => {
		wake.set(name, listener);
		return () => {};
	};
	const made = initCache(new Map(), {
		initFocus: keep("initFocus"),
		initReconnect: keep("initReconnect"),
	});
	if (made === undefined) throw new Error("SWR gave a new cache no reads of its own.");
	const [cache, mutate, , , unload] = made;
	return { wake, config: { cache, mutate, unload } };
}

/**
 * A cache of its own, so answers never mix with the host's or another viewer's. SWR's `provider`
 * forgets its cache when React hides the page (a Suspense above it waits again), and the next
 * read under it throws. This one lasts as long as it is held; only its listeners come and go.
 */
export function OwnCache({
	fallback,
	children,
}: {
	/** Answers already read, by their key. */
	fallback?: Record<string, unknown>;
	children: ReactNode;
}) {
	const [held] = useState(heldCache);
	useEffect(() => {
		const stops = WAKES.map((name) => {
			const listener = held.wake.get(name);
			return listener === undefined ? undefined : defaultConfigOptions[name](listener);
		});
		return () => {
			for (const stop of stops) stop?.();
		};
	}, [held]);
	const value = useMemo(() => ({ ...held.config, fallback: fallback ?? {} }), [held, fallback]);
	return <SWRConfig value={value}>{children}</SWRConfig>;
}
