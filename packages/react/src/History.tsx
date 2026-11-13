import type { VersionEntry } from "@derive-dashboards/core";
import { useState } from "react";
import useSWR from "swr";
import { useDashboards } from "./context";
import { formatInstant } from "./format";

/** Restore, asked once in the row itself: the version becomes current for everyone. */
function RestoreButton({
	version,
	busy,
	onRestore,
}: {
	version: number;
	busy: boolean;
	onRestore: () => void;
}) {
	const { messages } = useDashboards();
	const [asking, setAsking] = useState(false);
	if (!asking)
		return (
			<button
				type="button"
				className="dd-button dd-quiet"
				onClick={() => {
					setAsking(true);
				}}
			>
				{messages.restore}
			</button>
		);
	return (
		<span className="dd-history-ask">
			{messages.restoreAsk(version)}
			<button
				type="button"
				className="dd-button dd-quiet"
				onClick={() => {
					setAsking(false);
				}}
			>
				{messages.cancel}
			</button>
			<button type="button" className="dd-button dd-primary" disabled={busy} onClick={onRestore}>
				{messages.restore}
			</button>
		</span>
	);
}

/** One version: when, by whom when the host names people, what it restored; and Restore. */
function Entry({
	entry,
	current,
	canRestore,
	busy,
	onRestore,
}: {
	entry: VersionEntry;
	current: boolean;
	canRestore: boolean;
	busy: boolean;
	onRestore: () => void;
}) {
	const { messages, locale, authorName } = useDashboards();
	const name = entry.author === undefined ? undefined : authorName?.(entry.author);
	const when = formatInstant(entry.createdAt, locale);
	return (
		<li>
			<strong>{messages.version(entry.version)}</strong>
			<span>{[when, name].filter((part) => part !== undefined).join(" · ")}</span>
			{entry.restoredFrom === undefined ? null : (
				<span className="dd-history-note">{messages.restoredFrom(entry.restoredFrom)}</span>
			)}
			{current ? <em>{messages.current}</em> : null}
			{!current && canRestore ? (
				<RestoreButton version={entry.version} busy={busy} onRestore={onRestore} />
			) : null}
		</li>
	);
}

/** Restoring a version: one request at a time, its failure kept to show. */
function useRestore(dashboardId: string, onRestored: () => void) {
	const { client } = useDashboards();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const restore = async (version: number) => {
		setBusy(true);
		setError(undefined);
		try {
			await client.restore({ dashboardId, version, requestId: crypto.randomUUID() });
			onRestored();
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : String(failure));
		} finally {
			setBusy(false);
		}
	};
	return { busy, error, restore };
}

/**
 * A dashboard's published versions, newest first, in place under its header. Restoring one
 * publishes it as the next version for everyone; nothing in between is lost.
 */
export function History({
	dashboardId,
	current,
	canRestore,
	onRestored,
}: {
	dashboardId: string;
	current: number;
	canRestore: boolean;
	onRestored: () => void;
}) {
	const { client, messages } = useDashboards();
	const history = useSWR(["dd-history", dashboardId, current], () => client.versions(dashboardId));
	const { busy, error, restore } = useRestore(dashboardId, onRestored);
	const entries = history.data?.versions ?? [];
	return (
		<section className="dd-history" aria-label={messages.history}>
			{error === undefined ? null : (
				<p className="dd-draft-error" role="alert">
					{error}
				</p>
			)}
			{history.data !== undefined && entries.length === 0 ? (
				<p className="dd-tile-note">{messages.noHistory}</p>
			) : null}
			<ol>
				{entries.map((entry) => (
					<Entry
						key={entry.version}
						entry={entry}
						current={entry.version === current}
						canRestore={canRestore}
						busy={busy}
						onRestore={() => void restore(entry.version)}
					/>
				))}
			</ol>
		</section>
	);
}
