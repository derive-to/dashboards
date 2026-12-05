import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

/** A page with a panel of its own beside the dashboard, lent to the dashboard's drill. */
function Page({ client }: { client: ReturnType<typeof fakeClient> }) {
	const [panel, setPanel] = useState<HTMLElement | null>(null);
	return (
		<DashboardsProvider client={client} locale="en-US">
			<Dashboard id="default:acme" drillIn={panel} />
			<section aria-label="Side panel" ref={setPanel} />
		</DashboardsProvider>
	);
}

describe("a drill in the host's own panel (drillIn)", () => {
	it("draws there, flush, with no modal, and keeps the mark it opened from lit", async () => {
		render(<Page client={fakeClient([])} />);
		fireEvent.click(
			await screen.findByRole("button", { name: /^open, 3\. Open what is behind it\.$/u }),
		);
		const side = screen.getByRole("region", { name: "Side panel" });
		await waitFor(() => {
			expect(side.querySelector(".dd-drill-hosted > .dd-drill")).not.toBeNull();
		});
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(document.querySelector("tr[data-open]")?.textContent).toContain("open");
		fireEvent.click(within(side).getByRole("button", { name: "Close" }));
		await waitFor(() => {
			expect(side.querySelector(".dd-drill")).toBeNull();
		});
	});
});
