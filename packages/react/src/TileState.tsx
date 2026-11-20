import type { TileResult } from "@derive-to/dashboards-core";
import { useEffect } from "react";
import { useDashboards } from "./context";
import type { Messages } from "./messages";
import type { TileRenderer } from "./renderers/props";

// What a tile, the builder's preview or a whole dashboard shows before its answer, or instead
// of one: loading, refused, unreadable, empty, of a kind no renderer draws, missing, failed or
// out of reach. Every such state is drawn here, so a tile, the preview and a dashboard say the
// same thing the same way.

/** Refusals that last only until the dashboard is read again, never shown as errors. */
const PASSING: ReadonlySet<string> = new Set(["VERSION_CONFLICT", "TILE_UNKNOWN"]);

/** Loading, in words a person sees and a screen reader is told of. */
export function Loading({ busy = true }: { busy?: boolean }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-tile-state" aria-busy={busy}>
			{busy ? messages.loading : ""}
		</div>
	);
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
	// The request for every tile failed at once (offline, say): each says so quietly, not as
	// one alert per tile.
	if ("error" in result && result.error.code === "TILES_FAILED")
		return <div className="dd-tile-state dd-tile-error">{messages.tileUnreachable}</div>;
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
	const { messages } = useDashboards();
	return (
		<div className="dd-dashboard dd-dashboard-loading" aria-busy="true">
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

/** A dashboard this viewer cannot find: never published, removed, or not shared with them. */
export function DashboardMissing() {
	const { messages } = useDashboards();
	return <div className="dd-tile-state">{messages.dashboardMissing}</div>;
}

type Failure = { status: number; code: string; message: string };

/**
 * Failures the client words for whoever set the page up, not for the person looking at it: no
 * handler answered at the path, so the message says where to mount one and which header to
 * expose. A viewer meets it when their session ends and the host's sign-in layer answers in the
 * handler's place.
 */
const FOR_SETUP: ReadonlySet<string> = new Set(["NO_HANDLER"]);

/** The setup advice already told, so each is told once, not on every draw. */
const told = new Set<string>();

/** Tells setup advice where its reader looks: the console. */
function useSetupAdvice(failure: Failure | undefined) {
	const advice = failure !== undefined && FOR_SETUP.has(failure.code) ? failure.message : undefined;
	useEffect(() => {
		if (advice === undefined || told.has(advice)) return;
		told.add(advice);
		// oxlint-disable-next-line no-console -- setup advice has no other surface: the page shows a viewer what a viewer can do.
		console.error(`derive-dashboards: ${advice}`);
	}, [advice]);
	return advice !== undefined;
}

/**
 * What follows "This dashboard could not be loaded.": why, in the handler's own words, for a
 * refusal that will not pass on a retry (403, 400); a way to sign in again where something in
 * front of the handler turned the viewer away; else nothing, and the page offers to try again.
 */
function reasonOf(
	failure: Failure | undefined,
	setup: boolean,
	messages: Messages,
): string | undefined {
	if (failure === undefined || failure.status < 400 || failure.status >= 500) return undefined;
	if (!setup) return `${failure.message} (${failure.code})`;
	if (failure.status === 401 || failure.status === 403) return messages.dashboardSignedOut;
	return undefined;
}

/** The dashboard could not be read and there is nothing to show: say so, and why or offer to try again. */
export function LoadFailed({
	onRetry,
	failure,
}: {
	onRetry: () => void;
	failure: Failure | undefined;
}) {
	const { messages } = useDashboards();
	const reason = reasonOf(failure, useSetupAdvice(failure), messages);
	return (
		<div className="dd-tile-error" role="alert">
			{messages.dashboardFailed}{" "}
			{reason === undefined ? (
				<button type="button" className="dd-button dd-quiet" onClick={onRetry}>
					{messages.drillRetry}
				</button>
			) : (
				<span className="dd-tile-note">{reason}</span>
			)}
		</div>
	);
}

/** The dashboard stays while the server cannot be reached, and says so quietly. */
export function Unreachable() {
	const { messages } = useDashboards();
	return (
		<p className="dd-tile-note" role="status">
			{messages.dashboardUnreachable}
		</p>
	);
}
