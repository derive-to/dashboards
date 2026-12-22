import type { TileResult, Widget } from "@derive-to/dashboards-core";
import { useDashboards } from "./context";
import { ENGLISH } from "./english";
import type { Messages } from "./messages";
import { useDashboardMotion } from "./motion";
import type { TileRenderer } from "./renderers/props";
import { missingQuery } from "./tile-queries";
import { FAILED, RETRY } from "./tile-store";

// What a tile, the builder's preview or a whole dashboard shows before its answer, or instead
// of one: loading, refused, unreadable, empty, of a kind no renderer draws, missing, failed or
// out of reach. Every such state is drawn here, so a tile, the preview and a dashboard say the
// same thing the same way.

/** Refusals that last only until the dashboard is read again, never shown as errors. */
const PASSING: ReadonlySet<string> = new Set(["VERSION_CONFLICT", "TILE_UNKNOWN"]);

/**
 * Loading: the theme draws the shapes of what is coming in the place it will take, and the
 * word is said to a screen reader. With no theme the word is there to see.
 */
export function Loading({ busy = true }: { busy?: boolean }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-tile-state" aria-busy={busy} data-waiting="">
			{busy ? <span className="dd-sr">{messages.loading}</span> : null}
		</div>
	);
}

/** What a tile says of a request for every tile that failed: the session ended, the server failed, or it was not reached. */
function failedWords(code: string, messages: Messages): string {
	if (code === "TILES_SIGNED_OUT") return messages.dashboardSignedOut;
	if (code === "TILES_BUSY") return messages.dashboardBusy;
	return code === "TILES_SERVER" ? messages.tileServerFailed : messages.tileUnreachable;
}

/** The answer's state when there is nothing to draw yet or instead: waiting, refused, unreadable, empty. */
export function TileState({
	result,
	loading,
	empty,
}: {
	result: TileResult | undefined;
	loading: boolean;
	empty: string;
}) {
	const { messages } = useDashboards();
	// No answer yet, or a refusal that passes once the dashboard is read again: it is on its way.
	if (result === undefined || ("error" in result && PASSING.has(result.error.code)))
		return <Loading busy={result !== undefined || loading} />;
	// The request for every tile failed at once (offline, or a 500): each says which quietly, not
	// as one alert per tile, and offers to ask again.
	if ("error" in result && FAILED.has(result.error.code))
		return (
			<div className="dd-tile-state dd-tile-error">
				<span>{failedWords(result.error.code, messages)}</span>
				<button
					type="button"
					className="dd-button"
					onClick={() => {
						globalThis.dispatchEvent(new Event(RETRY));
					}}
				>
					{messages.drillRetry}
				</button>
			</div>
		);
	if ("error" in result) return <Refused message={result.error.message} />;
	if (result.unreadable === true) return <div className="dd-tile-state">{messages.noAccess}</div>;
	return <div className="dd-tile-state">{empty}</div>;
}

/** A refusal in the server's own words. */
export const Refused = ({ message }: { message: string }) => (
	<div className="dd-tile-state dd-tile-error" role="alert">
		{message}
	</div>
);

/** The kinds a development build has warned of, so a kind is warned of once, not on every draw. */
const warned = new Set<string>();

/**
 * Whether this is a development build. A bundler writes `process.env.NODE_ENV` in as text (so it
 * is read as written here, not through `process`); a page with no `process` and no bundler is
 * taken for one in development.
 */
function developing(): boolean {
	try {
		return process.env.NODE_ENV !== "production";
	} catch {
		return true;
	}
}

/**
 * The renderer of a widget's kind; undefined when none draws it (a typo, or a kind of a chart
 * kit that is not given to the provider). Never another kind's: a table in a line chart's
 * place would be read as the answer drawn. A development build warns of it once.
 */
export function rendererOf(renderers: Readonly<Record<string, TileRenderer>>, kind: string) {
	const renderer = Object.hasOwn(renderers, kind) ? renderers[kind] : undefined;
	if (renderer === undefined && developing() && !warned.has(kind)) {
		warned.add(kind);
		// oxlint-disable-next-line no-console -- a document's kind with no renderer has no other surface for its author.
		console.warn(
			`derive-dashboards: no renderer draws widget kind "${kind}". Pass one in DashboardsProvider's renderers (these are given: ${Object.keys(renderers).join(", ")}).`,
		);
	}
	return renderer;
}

/** A tile of a kind no renderer draws: which kind, and which kinds there are. */
export function Unrendered({ kind }: { kind: string }) {
	const { messages, renderers } = useDashboards();
	return (
		<div className="dd-tile-state dd-tile-error" role="note">
			{messages.noRenderer(kind, Object.keys(renderers))}
		</div>
	);
}

/**
 * A dashboard whose document is not read yet: the word Loading, seen and announced, over a
 * skeleton of tiles the theme draws. A host that has the document passes it to the provider
 * (`dashboards`), and the dashboard is drawn as its layout instead, on the server too.
 */
export function DashboardLoading() {
	const { mode } = useDashboardMotion();
	const { messages } = useDashboards();
	return (
		<div className="dd-dashboard dd-dashboard-loading" data-dd-motion={mode} aria-busy="true">
			<p className="dd-tile-state" role="status">
				{messages.loading}
			</p>
			<div className="dd-skeleton" aria-hidden="true">
				<span />
				<span />
				<span />
			</div>
		</div>
	);
}

export function queryProblem(
	renderer: TileRenderer | undefined,
	widget: Widget,
	messages: Messages,
	error?: string,
) {
	const missing = missingQuery(renderer, widget);
	if (missing === undefined) return error;
	return (messages.missingQuery ?? ENGLISH.missingQuery)(missing);
}
