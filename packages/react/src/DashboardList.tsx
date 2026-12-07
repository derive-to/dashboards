import type { DashboardListResponse } from "@derive-to/dashboards-core";
import { useId, useState } from "react";
import useSWR from "swr";
import { useDashboards } from "./context";
import { Row } from "./DashboardListRow";
import { failureWords } from "./failure-words";
import { Input } from "./primitives";
import { useWriteRetry } from "./write-retry";

/** The SWR key of the dashboard list, refreshed whenever a dashboard is made, published or discarded. */
/** The dashboard list's key, per host context: another context lists its own. */
/** The key the list of dashboards is cached by, per host context: every list on the page shares it. */
export const listKey = (contextKey: string) => ["dd-list", contextKey] as const;
/** Every context's list: what a write that changes the list reads again. */
export const LIST_KEY = (key: unknown) => Array.isArray(key) && key[0] === "dd-list";

/** Makes a new dashboard, once per click even if the request is retried, and opens it. */
function useCreate(onOpen: (id: string) => void, refresh: () => Promise<void>) {
	const { client, messages } = useDashboards();
	const write = useWriteRetry();
	const create = () => {
		const body = { title: messages.untitledDashboard, requestId: crypto.randomUUID() };
		write.start(async () => {
			const draft = await client.newDashboard(body);
			onOpen(draft.dashboardId);
			void refresh().catch(() => {
				// Updating the list is best effort once the write has completed.
			});
		});
	};
	return { ...write, create };
}

/**
 * Copy link on a row, shown on hover or focus, when the host says how to link a dashboard. It
 * comes after the row's own button and says which dashboard it links, so it never names the row.
 */
function CopyLink(props: { id: string; title: string; linkFor: (id: string) => string }) {
	const { id, linkFor } = props;
	const { messages } = useDashboards();
	const [copied, setCopied] = useState(false);
	return (
		<button
			type="button"
			className="dd-list-copy"
			aria-label={messages.copyLinkTo(props.title)}
			onClick={() => {
				const copy = async () => {
					await navigator.clipboard.writeText(linkFor(id));
					setCopied(true);
				};
				void copy();
			}}
		>
			{copied ? messages.copied : messages.copyLink}
		</button>
	);
}

/** A search box once the list is long, and a line when nothing matches. */
function Search(props: {
	all: DashboardListResponse["dashboards"];
	search: string;
	setSearch: (search: string) => void;
	shown: number;
}) {
	const { messages } = useDashboards();
	const { all, search, setSearch } = props;
	return (
		<>
			{all.length > 6 ? (
				<Input
					type="search"
					className="dd-list-search"
					aria-label={messages.searchDashboards}
					placeholder={messages.searchDashboards}
					value={search}
					onChange={(event) => {
						setSearch(event.target.value);
					}}
				/>
			) : null}
			{props.shown === 0 && all.length > 0 ? (
				<p className="dd-tile-note">{messages.noMatches}</p>
			) : null}
		</>
	);
}

/**
 * The dashboards, each named for itself, its description and Draft as its description rather
 * than its name. With `linkFor` each is a link and a published one has Copy link beside it.
 */
function Items({
	items,
	current,
	onOpen,
	linkFor,
}: {
	items: DashboardListResponse["dashboards"];
	current: string | undefined;
	onOpen: (id: string) => void;
	linkFor?: ((id: string) => string) | undefined;
}) {
	const { messages } = useDashboards();
	const base = useId();
	return (
		<ul>
			{items.map((d, i) => (
				<li key={d.id}>
					<Row
						d={d}
						href={linkFor?.(d.id)}
						current={d.id === current}
						describedBy={`${base}-${String(i)}`}
						onOpen={onOpen}
					/>
					<span hidden id={`${base}-${String(i)}`}>
						{[d.unpublished === true ? messages.unpublished : undefined, d.description]
							.filter((part) => part !== undefined)
							.join(". ")}
					</span>
					{/* A never-published draft is only its maker's: there is nothing to link others to. */}
					{linkFor === undefined || d.unpublished === true ? null : (
						<CopyLink id={d.id} title={d.title} linkFor={linkFor} />
					)}
				</li>
			))}
		</ul>
	);
}

type ItemsProps = Parameters<typeof Items>[0];

/**
 * The built-in dashboards (`default:` ids) first, under a heading, then the ones made here, when
 * the list has both; otherwise one plain list.
 */
function Groups(props: ItemsProps) {
	const { messages } = useDashboards();
	const builtIn = props.items.filter((d) => d.id.startsWith("default:"));
	const made = props.items.filter((d) => !d.id.startsWith("default:"));
	if (builtIn.length === 0 || made.length === 0) return <Items {...props} />;
	return (
		<>
			<h3 className="dd-list-group">{messages.builtIn}</h3>
			<Items {...props} items={builtIn} />
			<h3 className="dd-list-group">{messages.madeHere}</h3>
			<Items {...props} items={made} />
		</>
	);
}

/** The dashboards whose title or description holds what was typed, in any case; all for nothing typed. */
export function matching<D extends { title: string; description?: string }>(
	all: readonly D[],
	search: string,
): D[] {
	const words = search.trim().toLocaleLowerCase();
	if (words === "") return [...all];
	return all.filter((d) => `${d.title} ${d.description ?? ""}`.toLocaleLowerCase().includes(words));
}

/** What `<DashboardList>` takes. */
export type DashboardListProps = {
	/** The dashboard open now, marked in the list. */
	current?: string;
	/** A dashboard was picked, or made: open it, by its id. */
	onOpen: (id: string) => void;
	/** A link to a dashboard by id: each row gets Copy link. */
	linkFor?: (id: string) => string;
};

/**
 * Every dashboard the viewer can open, theirs not yet published marked as drafts, and
 * "+ New dashboard" for those who may make one, which opens it straight into editing. A long
 * list gets a search box. The host decides where a dashboard opens (`onOpen` gets its id) and,
 * with `linkFor`, how to link to one: each row then has Copy link.
 */
export function DashboardList({ current, onOpen, linkFor }: DashboardListProps) {
	const { client, messages, contextKey } = useDashboards();
	const list = useSWR(listKey(contextKey), () => client.listDashboards());
	const [search, setSearch] = useState("");
	const all = list.data?.dashboards ?? [];
	const shown = matching(all, search);
	const { busy, error, retry, retryWrite, create } = useCreate(onOpen, async () => {
		await list.mutate();
	});
	const [action, label] =
		retry === true ? [retryWrite, messages.retryCreate] : [create, messages.newDashboard];
	return (
		<nav className="dd-list" aria-label={messages.dashboards}>
			{list.data?.can.create === true ? (
				<button type="button" className="dd-button dd-list-new" disabled={busy} onClick={action}>
					{label}
				</button>
			) : null}
			{error === undefined ? null : (
				<p className="dd-draft-error" role="alert">
					{error}
				</p>
			)}
			{/* A list already shown stays through a failed refresh; the dashboard says the server is away.
			    Said with its reason, and politely: the dashboard beside it raises the alert. */}
			{list.error === undefined || list.data !== undefined ? null : (
				<p className="dd-draft-error" role="status">
					{messages.listFailed} {failureWords(list.error, messages)}
				</p>
			)}
			<Search all={all} search={search} setSearch={setSearch} shown={shown.length} />
			<Groups items={shown} current={current} onOpen={onOpen} linkFor={linkFor} />
		</nav>
	);
}
