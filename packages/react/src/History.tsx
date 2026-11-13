import type { Doc, VersionEntry } from "@derive-dashboards/core";
import { useState } from "react";
import useSWR from "swr";
import { useDashboards } from "./context";
import { formatInstant } from "./format";
import { Panel } from "./ReviewPanel";

/** The version being looked at in place of the live dashboard, and its document once loaded. */
export type Previewing = { version: number; doc?: Doc };

/** One version in the timeline: when, by whom (for editors, when the host names people), what it restored. */
function Entry(props: {
	entry: VersionEntry;
	current: boolean;
	selected: boolean;
	onSelect: () => void;
}) {
	const { messages, locale, authorName } = useDashboards();
	const { entry } = props;
	const name = entry.author === undefined ? undefined : authorName?.(entry.author);
	const agent =
		entry.proposedBy === undefined
			? undefined
			: (authorName?.(entry.proposedBy) ?? entry.proposedBy.id);
	const when = formatInstant(entry.createdAt, locale);
	return (
		<li data-current={props.current}>
			<button type="button" aria-pressed={props.selected} onClick={props.onSelect}>
				<strong>{messages.version(entry.version)}</strong>
				{props.current ? <em>{messages.current}</em> : null}
				<span>{[when, name].filter((part) => part !== undefined).join(" · ")}</span>
				{agent === undefined ? null : (
					<span className="dd-history-note">{messages.proposedBy(agent)}</span>
				)}
				{entry.restoredFrom === undefined ? null : (
					<span className="dd-history-note">{messages.restoredFrom(entry.restoredFrom)}</span>
				)}
			</button>
		</li>
	);
}

/**
 * A dashboard's published versions as a timeline in the side panel, newest first. Picking one
 * shows it in place of the live dashboard, compared with the current version; picking the
 * current one goes back to it.
 */
export function HistoryPanel(props: {
	dashboardId: string;
	current: number;
	selected: number | undefined;
	onSelect: (version: number | undefined) => void;
	onClose: () => void;
}) {
	const { client, messages } = useDashboards();
	const { dashboardId, current } = props;
	const history = useSWR(["dd-history", dashboardId, current], () => client.versions(dashboardId));
	const entries = history.data?.versions ?? [];
	return (
		<Panel title={messages.history} onClose={props.onClose}>
			{history.data !== undefined && entries.length === 0 ? (
				<p className="dd-tile-note">{messages.noHistory}</p>
			) : null}
			<ol className="dd-timeline">
				{entries.map((entry) => (
					<Entry
						key={entry.version}
						entry={entry}
						current={entry.version === current}
						selected={entry.version === (props.selected ?? current)}
						onSelect={() => {
							props.onSelect(entry.version === current ? undefined : entry.version);
						}}
					/>
				))}
			</ol>
		</Panel>
	);
}

/** Restoring and copying a version: one request at a time, its failure kept to show. */
function useVersionActions(dashboardId: string) {
	const { client } = useDashboards();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const run = async (work: () => Promise<void>) => {
		setBusy(true);
		setError(undefined);
		try {
			await work();
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : String(failure));
		} finally {
			setBusy(false);
		}
	};
	return {
		busy,
		error,
		restore: (version: number, done: () => void) =>
			run(async () => {
				await client.restore({ dashboardId, version, requestId: crypto.randomUUID() });
				done();
			}),
		copy: (version: number, title: string, done: (id: string) => void) =>
			run(async () => {
				const made = await client.newDashboard({ title, from: { dashboardId, version } });
				done(made.dashboardId);
			}),
	};
}

type VersionBarProps = {
	dashboardId: string;
	version: number;
	current: number;
	title: string;
	canRestore: boolean;
	onBack: () => void;
	onRestored: () => void;
	onCopied?: ((dashboardId: string) => void) | undefined;
};

/** The bar's buttons: Back to current (or Cancel while asking), Copy to new dashboard, Restore. */
function VersionActions(
	props: VersionBarProps & {
		asking: boolean;
		setAsking: (asking: boolean) => void;
		actions: ReturnType<typeof useVersionActions>;
	},
) {
	const { messages } = useDashboards();
	const { asking, actions, onCopied } = props;
	const next = props.current + 1;
	const quiet = (label: string, onClick: () => void) => (
		<button type="button" className="dd-button dd-quiet" disabled={actions.busy} onClick={onClick}>
			{label}
		</button>
	);
	return (
		<>
			{asking
				? quiet(messages.cancel, () => props.setAsking(false))
				: quiet(messages.backToCurrent, props.onBack)}
			{asking || onCopied === undefined
				? null
				: quiet(
						messages.copyToNew,
						() => void actions.copy(props.version, messages.copyOf(props.title), onCopied),
					)}
			{props.canRestore ? (
				<button
					type="button"
					className="dd-button dd-primary"
					disabled={actions.busy}
					onClick={() => {
						if (asking) void actions.restore(props.version, props.onRestored);
						else props.setAsking(true);
					}}
				>
					{asking ? messages.restoreAs(next) : messages.restore}
				</button>
			) : null}
		</>
	);
}

/**
 * The bar over an earlier version shown in place: plainly not the live dashboard, with Back to
 * current, Copy to new dashboard, and Restore, confirmed in the bar itself (no dialog).
 */
export function VersionBar(props: VersionBarProps) {
	const { messages } = useDashboards();
	const [asking, setAsking] = useState(false);
	const actions = useVersionActions(props.dashboardId);
	return (
		<div className="dd-version-bar" role="status">
			<span>
				{asking
					? messages.restoreVersionAsk(props.version, props.current + 1)
					: messages.viewingVersion(props.version)}
			</span>
			{actions.error === undefined ? null : (
				<span className="dd-draft-error" role="alert">
					{actions.error}
				</span>
			)}
			<VersionActions {...props} asking={asking} setAsking={setAsking} actions={actions} />
		</div>
	);
}
