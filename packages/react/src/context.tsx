import type { Author } from "@derive-to/dashboards-core";
import {
	type ComponentType,
	createContext,
	type MouseEvent,
	type ReactNode,
	useContext,
	useMemo,
} from "react";
import { SWRConfig } from "swr";
import type { DashboardsClient } from "./client";
import { ENGLISH, type Messages } from "./messages";
import { BUILTIN_RENDERERS, type TileRenderer } from "./renderers/index";

/** The props every link the library draws passes: a router's link component takes them. */
export type LinkProps = {
	href: string;
	className?: string;
	children: ReactNode;
	onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
};

/** A link component, such as Next.js's `Link`; a plain `<a>` by default. */
export type LinkComponent = ComponentType<LinkProps>;

type Value = {
	client: DashboardsClient;
	link?: LinkComponent;
	renderers: Record<string, TileRenderer>;
	locale?: string;
	messages: Messages;
	authorName?: (author: Author) => string | undefined;
};

const Context = createContext<Value | null>(null);

export type DashboardsProviderProps = {
	client: DashboardsClient;
	/** Renderers by widget kind, added to the built-in "number" and "table". */
	renderers?: Record<string, TileRenderer>;
	locale?: string;
	/** Words to show instead of the English defaults; any subset. */
	messages?: Partial<Messages>;
	/**
	 * Who is signed in, as any string that changes when the viewer does (their id). Answers are
	 * cached per provider; a new key starts an empty cache, so one viewer never sees another's.
	 * Pass it whenever the signed-in person can change without a page load.
	 */
	viewerKey?: string;
	/** A person's or agent's name, for the history; without it, versions show only when. */
	authorName?: (author: Author) => string | undefined;
	/** The link component every link the library draws uses, so they go through your router. */
	link?: LinkComponent;
	children: ReactNode;
};

/** A cache of the provider's own, so answers never mix with the host's or another viewer's. */
const ownCache = { provider: () => new Map() };

export function DashboardsProvider(props: DashboardsProviderProps) {
	const { client, renderers, locale, messages, viewerKey, authorName, link, children } = props;
	const value = useMemo(
		() => ({
			client,
			renderers: { ...BUILTIN_RENDERERS, ...renderers },
			...(locale === undefined ? {} : { locale }),
			messages: { ...ENGLISH, ...messages },
			...(authorName === undefined ? {} : { authorName }),
			...(link === undefined ? {} : { link }),
		}),
		[client, renderers, locale, messages, authorName, link],
	);
	return (
		<SWRConfig key={viewerKey} value={ownCache}>
			<Context.Provider value={value}>{children}</Context.Provider>
		</SWRConfig>
	);
}

export function useDashboards(): Value {
	const value = useContext(Context);
	if (value === null) throw new Error("Wrap the dashboard in <DashboardsProvider client={…}>.");
	return value;
}
