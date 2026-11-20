import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Dashboard,
	type DashboardsClient,
	DashboardsError,
	DashboardsProvider,
} from "../src/index";
import { fakeClient } from "./fake";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

// A dashboard that could not be read says so to the person looking at it, in words they can act
// on. The handler's own refusals are written for them ("Only admins can see revenue."). What
// the client says when no handler answered is written for whoever set the page up: where to
// mount the handler, which header to expose. A viewer gets that when their session ends and the
// host's sign-in layer answers in the handler's place, so it goes to the console, and the page
// says what a viewer can do.

const SETUP =
	"No dashboards handler answered /api/dashboards/dashboards/get (401). Mount the handler at that path.";

const failing = (status: number, code: string, message: string): DashboardsClient => ({
	...fakeClient([]),
	getDashboard: () => Promise.reject(new DashboardsError(status, { code, message })),
});

const board = (client: DashboardsClient) =>
	render(
		<DashboardsProvider client={client} locale="en-US">
			<Dashboard id="default:acme" />
		</DashboardsProvider>,
	);

describe("a dashboard no handler answered for", () => {
	it("tells a viewer whose session ended to sign in again, and keeps the setup advice for the console", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		board(failing(401, "NO_HANDLER", SETUP));
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain("This dashboard could not be loaded.");
		expect(alert.textContent).toContain("Your session may have ended. Sign in again, then reload.");
		expect(alert.textContent).not.toContain("Mount the handler");
		expect(alert.textContent).not.toContain("NO_HANDLER");
		expect(logged.mock.calls.flat().join(" ")).toContain("Mount the handler at that path");
	});

	it("offers to try again where the answer was not about who is asking", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		board(failing(404, "NO_HANDLER", SETUP));
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).not.toContain("Mount the handler");
		expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
	});
});

describe("a dashboard the handler refused", () => {
	it("says why in the handler's own words, which are written for the viewer", async () => {
		board(failing(403, "FORBIDDEN", "Only admins can see this dashboard."));
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain("Only admins can see this dashboard. (FORBIDDEN)");
	});
});
