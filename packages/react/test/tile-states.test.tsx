import type { Doc } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { doc, fakeClient } from "./fake";

// The states a dashboard shows before and instead of its answers, from one place: a dashboard
// whose document is not read yet says it is loading, in words a person sees and a screen reader
// hears; one whose document is known (on the server too, given it) is drawn as its layout, each
// tile loading; and a tile whose kind no renderer draws says so, naming the kind and the
// renderers there are, where it was drawn as a table.

afterEach(cleanup);

const read = { id: "default:acme", version: 0, document: doc, can: { edit: false, manage: false } };

/** A client whose dashboard never arrives: the first load, held. */
const waiting = (): DashboardsClient => ({
	...fakeClient([]),
	getDashboard: () => new Promise(() => {}),
});

describe("the first load", () => {
	it("says it is loading, visibly and to a screen reader, in the browser", () => {
		render(
			<DashboardsProvider client={waiting()} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const status = screen.getByRole("status");
		expect(status.textContent).toBe("Loading");
		expect(status.closest("[aria-busy='true']")).not.toBeNull();
	});

	it("says it is loading on the server, with no document given", () => {
		const html = renderToString(
			<DashboardsProvider client={waiting()} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect(html).toMatch(/role="status"[^>]*>Loading</u);
	});

	it("draws the layout on the server when the document is given, each tile loading", () => {
		const html = renderToString(
			<DashboardsProvider client={waiting()} locale="en-US" dashboards={{ "default:acme": read }}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		for (const title of ["Open tasks", "By status", "Revenue"]) expect(html).toContain(title);
		expect(html.match(/class="dd-tile-state"[^>]*aria-busy="true"[^>]*>Loading</gu)).toHaveLength(
			3,
		);
	});
});

describe("a tile of a kind no renderer draws", () => {
	const typo: Doc = {
		...doc,
		widgets: { ...doc.widgets, byStatus: { kind: "bra", title: "By status", queries: {} } },
	};
	const client = (): DashboardsClient => ({
		...fakeClient([]),
		getDashboard: (id) => Promise.resolve({ ...read, id, document: typo }),
	});

	it("says which kind it is and which renderers there are, and warns once in development", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		render(
			<DashboardsProvider client={client()} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const said = await screen.findByText(/No renderer draws "bra"/u);
		expect(said.textContent).toBe(
			'No renderer draws "bra". This dashboard draws: number, table, list.',
		);
		expect(said.closest(".dd-tile")?.querySelector("table")).toBeNull();
		expect(warn.mock.calls.filter(([m]) => String(m).includes('"bra"'))).toHaveLength(1);
		warn.mockRestore();
	});
});
