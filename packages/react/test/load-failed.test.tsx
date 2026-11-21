import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Dashboard,
	DashboardList,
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

/** The client's account of a path nothing answered at. Each is told to the console once, so each test has its own. */
const setup = (path: string) =>
	`No dashboards handler answered ${path} (401). Mount the handler at that path.`;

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
		board(failing(401, "NO_HANDLER", setup("/a/get")));
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain("This dashboard could not be loaded.");
		expect(alert.textContent).toContain("Your session may have ended. Sign in again, then reload.");
		expect(alert.textContent).not.toContain("Mount the handler");
		expect(alert.textContent).not.toContain("NO_HANDLER");
		expect(logged.mock.calls.flat().join(" ")).toContain("Mount the handler at that path");
	});

	it("says the page is not set up, and offers no retry that could never pass, where nothing is mounted at the path", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		board(failing(404, "NO_HANDLER", setup("/b/get")));
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain(
			"This page is not set up to load it. The browser's console says why.",
		);
		expect(alert.textContent).not.toContain("Mount the handler");
		expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
		expect(logged.mock.calls.flat().join(" ")).toContain("Mount the handler at that path");
	});

	it("offers to try again where the answer was a server's that may pass", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		board(failing(502, "NO_HANDLER", setup("/c/get")));
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).not.toContain("Mount the handler");
		expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
	});
});

describe("an action no handler answered for", () => {
	it("tells a signed-out editor to sign in again, not where to mount the handler", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		const client: DashboardsClient = {
			...fakeClient([]),
			listDashboards: () => Promise.resolve({ dashboards: [], can: { create: true } }),
			newDashboard: () =>
				Promise.reject(new DashboardsError(401, { code: "NO_HANDLER", message: setup("/d/new") })),
		};
		render(
			<DashboardsProvider client={client} locale="en-US">
				<DashboardList onOpen={() => {}} />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "+ New dashboard" }));
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toBe("Your session may have ended. Sign in again, then reload.");
		expect(logged.mock.calls.flat().join(" ")).toContain("Mount the handler at that path");
	});
});

describe("an action something in front of the handler could not answer for just now", () => {
	const making = (status: number, path: string): DashboardsClient => ({
		...fakeClient([]),
		listDashboards: () => Promise.resolve({ dashboards: [], can: { create: true } }),
		newDashboard: () =>
			Promise.reject(new DashboardsError(status, { code: "NO_HANDLER", message: setup(path) })),
	});
	const pressNew = async (client: DashboardsClient) => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		render(
			<DashboardsProvider client={client} locale="en-US">
				<DashboardList onOpen={() => {}} />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "+ New dashboard" }));
		return (await screen.findByRole("alert")).textContent;
	};

	it("says the server is busy where it said to wait: it was reached", async () => {
		expect(await pressNew(making(429, "/e/new"))).toBe(
			"The server is busy. Try again in a moment.",
		);
	});

	it("says the server failed where it did", async () => {
		expect(await pressNew(making(502, "/f/new"))).toBe("Something went wrong on the server.");
	});
});

describe("a dashboard the handler could not answer for just now", () => {
	it("offers to try again and says waiting helps: a refusal for asking too often passes later", async () => {
		board(failing(429, "RATE_LIMITED", "Too many requests."));
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain("The server is busy. Try again in a moment.");
		expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
	});

	it("offers to try again and says the fault is the server's, for a failure of its own", async () => {
		board(failing(500, "INTERNAL", "boom"));
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain("Something went wrong on the server.");
		expect(alert.textContent).not.toContain("boom");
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
