import type { Runtime } from "./execute";

/**
 * In production, the missing `secret` is said when the server starts, not at the first drill:
 * there, several instances or a restart would break every drill link and cursor.
 */
export function warnSecretAtStart(rt: Runtime): void {
	const production = globalThis.process?.env?.["NODE_ENV"] === "production";
	if (production && rt.options.drill !== false) warnSecret(rt);
}

export function warnSecret(rt: Runtime): void {
	if (rt.options.secret !== undefined || rt.warned.secret) return;
	rt.warned.secret = true;
	// oxlint-disable-next-line no-console -- a setup warning for the developer, once per server
	console.warn(
		"derive-dashboards: no `secret` is set, so drill links and records cursors open only on this process until it restarts. Set one shared secret when more than one instance serves the app.",
	);
}
