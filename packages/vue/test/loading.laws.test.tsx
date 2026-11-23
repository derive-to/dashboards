import {
	Dashboard as ReactDashboard,
	DashboardsProvider as ReactProvider,
} from "@derive-to/dashboards-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { Dashboard, DashboardsProvider } from "../src/index";
import { fakeClient, nothingAsked } from "./fake";
import { found } from "./mounted";

// Law: what a Vue <Dashboard> shows until React has drawn is what the React <Dashboard> shows
// until its document is read, node for node. So when React takes over, the skeleton on the
// page is replaced by the same skeleton, and nothing moves. The React side owns that markup
// (`DashboardLoading`); a change to it there fails here until the Vue side follows.

/** An element parsed from markup. */
function parsed(html: string): HTMLElement {
	const holder = document.createElement("div");
	holder.innerHTML = html;
	return holder;
}

describe("a dashboard that is loading", () => {
	it.each([
		["in English", {}],
		["in the host's word for it", { messages: { loading: "Chargement" } }],
	])("is drawn by Vue as React draws it, %s", async (_what, words) => {
		const client = fakeClient(nothingAsked());
		const react = parsed(
			renderToStaticMarkup(
				<ReactProvider client={client} {...words}>
					<ReactDashboard id="default:overview" />
				</ReactProvider>,
			),
		);
		const vue = parsed(
			await renderToString(
				createSSRApp({
					render: () =>
						h(DashboardsProvider, { client, ...words }, () =>
							h(Dashboard, { id: "default:overview" }),
						),
				}),
			),
		);
		const theirs = found(react, ".dd-dashboard-loading");
		const ours = found(vue, "[data-dd-island=loading] > .dd-dashboard-loading");
		expect(ours.outerHTML).toBe(theirs.outerHTML);
		expect(ours.isEqualNode(theirs)).toBe(true);
	});
});
