import type { ViewState } from "@derive-to/dashboards-core";
import { decodeView } from "@derive-to/dashboards-core/schema";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

/** A host that keeps the view, as a page with the view in its address does; Back reads an address. */
function Host({ back }: { back: { to?: (view: ViewState) => void } }) {
	const [view, setView] = useState<ViewState>(decodeView([]).view);
	back.to = (next) => {
		setView(next);
	};
	return (
		<Dashboard
			id="default:acme"
			view={view}
			onViewChange={(next) => {
				setView(next);
			}}
		/>
	);
}

describe("the browser's Back to before a drill", () => {
	it("closes the drill: the address it lands on has none", async () => {
		const back: { to?: (view: ViewState) => void } = {};
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Host back={back} />
			</DashboardsProvider>,
		);
		const row = await screen.findByRole("button", {
			name: /^open, 3\. Open what is behind it\.$/u,
		});
		fireEvent.click(row);
		expect(await screen.findByRole("complementary", { name: "By status" })).toBeTruthy();
		// Back: the address from before the drill, read as a page reads it.
		act(() => {
			back.to?.(decodeView([]).view);
		});
		await waitFor(() => {
			expect(screen.queryByRole("complementary", { name: "By status" })).toBeNull();
		});
	});
});
