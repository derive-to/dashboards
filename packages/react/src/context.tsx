import { createContext, type ReactNode, useContext, useMemo } from "react";
import type { DashboardsClient } from "./client";
import { ENGLISH, type Messages } from "./messages";
import { BUILTIN_RENDERERS, type TileRenderer } from "./renderers/index";

type Value = {
	client: DashboardsClient;
	renderers: Record<string, TileRenderer>;
	locale?: string;
	messages: Messages;
};

const Context = createContext<Value | null>(null);

export type DashboardsProviderProps = {
	client: DashboardsClient;
	/** Renderers by widget kind, added to the built-in "number" and "table". */
	renderers?: Record<string, TileRenderer>;
	locale?: string;
	/** Words to show instead of the English defaults; any subset. */
	messages?: Partial<Messages>;
	children: ReactNode;
};

export function DashboardsProvider(props: DashboardsProviderProps) {
	const { client, renderers, locale, messages, children } = props;
	const value = useMemo(
		() => ({
			client,
			renderers: { ...BUILTIN_RENDERERS, ...renderers },
			...(locale === undefined ? {} : { locale }),
			messages: { ...ENGLISH, ...messages },
		}),
		[client, renderers, locale, messages],
	);
	return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useDashboards(): Value {
	const value = useContext(Context);
	if (value === null) throw new Error("Wrap the dashboard in <DashboardsProvider client={…}>.");
	return value;
}
