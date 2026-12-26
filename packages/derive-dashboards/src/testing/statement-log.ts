/** One statement a server sent its database: for a chart (`chart`), or for anything else (`ask`). */
export type Statement = { by: "chart" | "ask"; text: string; values: readonly unknown[] };

/** Sends a statement: a host's own `run`, whatever else it takes and answers. */
type Run<A extends readonly unknown[], T> = (
	text: string,
	values: readonly unknown[],
	...rest: A
) => T;

/** Every statement sent through the `run`s it was put around, in order, until they are taken. */
export type StatementLog = {
	/** Put around the `run` a chart's data is read by: the connection's. */
	charts: <A extends readonly unknown[], T>(run: Run<A, T>) => Run<A, T>;
	/** Put around every other `run`: the store's, and those of the host's own callbacks. */
	asks: <A extends readonly unknown[], T>(run: Run<A, T>) => Run<A, T>;
	/** The statements since the last time, forgotten once taken. */
	take: () => readonly Statement[];
};

/**
 * Hears what a server asks its database, for `openingSuite`. One that hears nothing would find
 * nothing wrong, so the suite fails where it heard no chart read.
 *
 * ```ts
 * const log = statementLog();
 * connections: { main: postgresConnection({ run: log.charts(run) }) },
 * database: postgresStore({ run: log.asks(run) }),
 * ```
 */
export function statementLog(): StatementLog {
	let heard: Statement[] = [];
	const through =
		(by: Statement["by"]) =>
		<A extends readonly unknown[], T>(run: Run<A, T>): Run<A, T> =>
		(text, values, ...rest) => {
			heard.push({ by, text, values });
			return run(text, values, ...rest);
		};
	return {
		charts: through("chart"),
		asks: through("ask"),
		take: () => {
			const taken = heard;
			heard = [];
			return taken;
		},
	};
}
