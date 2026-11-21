import { type ComponentType, useSyncExternalStore } from "react";

/**
 * A part only some viewers open (the drill panel, the widget builder), its module loaded on the
 * first mount, never on the server, so a dashboard that never opens it never downloads it. Each
 * mounted part hears when the one shared import settles; until then it draws nothing, and a
 * failed import is thrown to the nearest error boundary.
 */
export function lazyPart<P extends object>(
	load: () => Promise<ComponentType<P>>,
): ComponentType<P> {
	let loaded: { part: ComponentType<P> } | { error: unknown } | null = null;
	let pending: Promise<void> | undefined;
	const settle = async () => {
		try {
			loaded = { part: await load() };
		} catch (error) {
			loaded = { error };
		}
	};
	const subscribe = (notify: () => void) => {
		let listener: (() => void) | undefined = notify;
		pending ??= settle();
		void pending.then(() => listener?.());
		return () => {
			listener = undefined;
		};
	};
	const snapshot = () => loaded;
	const serverSnapshot = () => null;
	return function LazyPart(props: P) {
		const module = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
		if (module === null) return null;
		if ("error" in module) throw module.error;
		return <module.part {...props} />;
	};
}
