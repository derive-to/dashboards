import type { DashboardListResponse } from "@derive-dashboards/core";
import { useState } from "react";
import useSWR from "swr";
import { useDashboards } from "./context";

/** The SWR key of the dashboard list, refreshed whenever a dashboard is made, published or discarded. */
export const LIST_KEY = "dd-list";

/** Makes a new dashboard, once per click even if the request is retried, and opens it. */
function useCreate(onOpen: (id: string) => void, refresh: () => Promise<void>) {
	const { client, messages } = useDashboards();
	const [error, setError] = useState<string>();
	const [making, setMaking] = useState(false);
	const create = async () => {
		setMaking(true);
		setError(undefined);
		try {
			const draft = await client.newDashboard({
				title: messages.untitledDashboard,
				requestId: crypto.randomUUID(),
			});
			await refresh();
			onOpen(draft.dashboardId);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : String(failure));
		} finally {
			setMaking(false);
		}
	};
	return { making, error, create };
}

/** The dashboards, each a button that opens it; the viewer's unpublished ones say so. */
function Items({
	items,
	current,
	onOpen,
}: {
	items: DashboardListResponse["dashboards"];
	current: string | undefined;
	onOpen: (id: string) => void;
}) {
	const { messages } = useDashboards();
	return (
		<ul>
			{items.map((d) => (
				<li key={d.id}>
					<button
						type="button"
						aria-current={d.id === current ? "page" : undefined}
						onClick={() => {
							onOpen(d.id);
						}}
					>
						<span>{d.title}</span>
						{d.unpublished === true ? <em>{messages.unpublished}</em> : null}
					</button>
				</li>
			))}
		</ul>
	);
}

/**
 * Every dashboard the viewer can open, theirs not yet published marked as drafts, and
 * "+ New dashboard" for those who may make one, which opens it straight into editing. The host decides
 * where a dashboard opens: `onOpen` gets its id.
 */
export function DashboardList({
	current,
	onOpen,
}: {
	current?: string;
	onOpen: (id: string) => void;
}) {
	const { client, messages } = useDashboards();
	const list = useSWR(LIST_KEY, () => client.listDashboards());
	const { making, error, create } = useCreate(onOpen, async () => {
		await list.mutate();
	});
	return (
		<nav className="dd-list" aria-label={messages.dashboards}>
			{list.data?.can.create === true ? (
				<button
					type="button"
					className="dd-button dd-list-new"
					disabled={making}
					onClick={() => void create()}
				>
					{messages.newDashboard}
				</button>
			) : null}
			{error === undefined ? null : (
				<p className="dd-draft-error" role="alert">
					{error}
				</p>
			)}
			{list.error === undefined ? null : (
				<p className="dd-draft-error" role="alert">
					{messages.listFailed}
				</p>
			)}
			<Items items={list.data?.dashboards ?? []} current={current} onOpen={onOpen} />
		</nav>
	);
}
