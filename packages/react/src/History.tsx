import type { VersionEntry } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useSWRConfig } from "swr";
import useSWRInfinite from "swr/infinite";
import { CancelRestore } from "./CancelRestore";
import { useDashboards } from "./context";
import { LIST_KEY } from "./DashboardList";
import { formatInstant } from "./format";
import { Panel } from "./Panel";
import { ReadFailed } from "./ReadFailed";
import { useWriteRetry } from "./write-retry";

/** One version in the timeline: when, by whom (for editors, when the host names people), what it restored. */
function Entry(props: {
	entry: VersionEntry;
	current: boolean;
	selected: boolean;
	/** Absent for a viewer who cannot open an earlier version: the row is a line to read. */
	onSelect?: (() => void) | undefined;
}) {
	const { messages, locale, authorName } = useDashboards();
	const { entry } = props;
	const name = entry.author === undefined ? undefined : authorName?.(entry.author);
	const agent = entry.author?.kind === "agent";
	const when = formatInstant(entry.createdAt, locale);
	const body = (
		<>
			<strong>{messages.version(entry.version)}</strong>
			{props.current ? <em>{messages.current}</em> : null}
			<span>{[when, name].filter((part) => part !== undefined).join(" · ")}</span>
			{agent ? <span className="dd-history-note">{messages.byAgent}</span> : null}
			{entry.restoredFrom === undefined ? null : (
				<span className="dd-history-note">{messages.restoredFrom(entry.restoredFrom)}</span>
			)}
		</>
	);
	return (
		<li data-current={props.current}>
			{props.onSelect === undefined ? (
				<div className="dd-timeline-row">{body}</div>
			) : (
				<button type="button" aria-pressed={props.selected} onClick={props.onSelect}>
					{body}
				</button>
			)}
		</li>
	);
}

/** The history a page at a time, newest first; each page names the version the next starts before. */
function useHistory(dashboardId: string, current: number) {
	const { client, contextKey } = useDashboards();
	const history = useSWRInfinite(
		(index, last: { next?: number } | null) =>
			index === 0
				? ["dd-history", dashboardId, current, contextKey]
				: last?.next === undefined
					? null
					: ["dd-history", dashboardId, current, contextKey, last.next],
		(key: readonly unknown[]) => {
			const before = key[4];
			return client.versions(dashboardId, typeof before === "number" ? before : undefined);
		},
	);
	const pages = history.data ?? [];
	return {
		entries: pages.flatMap((p) => p.versions),
		more: pages.at(-1)?.next !== undefined,
		history,
		loaded: pages.length > 0,
	};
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
	/** Absent for a viewer who may not open earlier versions (that needs edit). */
	onSelect?: ((version: number | undefined) => void) | undefined;
	onClose: () => void;
}) {
	const { messages } = useDashboards();
	const { current } = props;
	const { entries, more, history, loaded } = useHistory(props.dashboardId, current);
	return (
		<Panel title={messages.history} onClose={props.onClose}>
			{loaded && entries.length === 0 ? <p className="dd-tile-note">{messages.noHistory}</p> : null}
			<ReadFailed error={history.error} retry={() => void history.mutate()} />
			<ol className="dd-timeline">
				{entries.map((entry) => (
					<Entry
						key={entry.version}
						entry={entry}
						current={entry.version === current}
						selected={entry.version === (props.selected ?? current)}
						onSelect={
							props.onSelect === undefined
								? undefined
								: () => props.onSelect?.(entry.version === current ? undefined : entry.version)
						}
					/>
				))}
			</ol>
			{more ? (
				<button
					type="button"
					className="dd-button dd-quiet"
					onClick={() => void history.setSize(history.size + 1)}
				>
					{messages.showEarlier}
				</button>
			) : null}
		</Panel>
	);
}

/** Restoring and copying a version: one request at a time, its failure kept to show. */
function useVersionActions(dashboardId: string) {
	const { client } = useDashboards();
	const { mutate } = useSWRConfig();
	const write = useWriteRetry();
	return {
		...write,
		restore: (version: number, done: (made: number) => void) => {
			const body = { dashboardId, version, requestId: crypto.randomUUID() };
			write.start(async () => {
				const made = await client.restore(body);
				done(made.version);
			});
		},
		copy: (version: number, title: string, done: (id: string) => void) => {
			const body = { title, from: { dashboardId, version }, requestId: crypto.randomUUID() };
			write.start(async () => {
				const made = await client.newDashboard(body);
				done(made.dashboardId);
				void mutate(LIST_KEY).catch(() => {
					// Updating the list is best effort once the write has completed.
				});
			});
		},
	};
}

type VersionBarProps = {
	dashboardId: string;
	version: number;
	current: number;
	title: string;
	canRestore: boolean;
	onBack: () => void;
	/** With the version the restore made. */
	onRestored: (made: number) => void;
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
	if (actions.retry === true)
		return (
			<button type="button" className="dd-button dd-primary" onClick={actions.retryWrite}>
				{messages.retrySave}
			</button>
		);
	const next = props.current + 1;
	const quiet = (label: string, onClick: () => void) => (
		<button type="button" className="dd-button dd-quiet" disabled={actions.busy} onClick={onClick}>
			{label}
		</button>
	);
	return (
		<>
			{asking ? (
				<CancelRestore
					busy={actions.busy}
					onCancel={() => {
						props.setAsking(false);
					}}
				/>
			) : (
				quiet(messages.backToCurrent, props.onBack)
			)}
			{asking || onCopied === undefined
				? null
				: quiet(messages.copyToNew, () => {
						actions.copy(props.version, messages.copyOf(props.title), onCopied);
					})}
			{props.canRestore ? (
				<button
					type="button"
					className="dd-button dd-primary"
					disabled={actions.busy}
					onClick={() => {
						if (asking) actions.restore(props.version, props.onRestored);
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
