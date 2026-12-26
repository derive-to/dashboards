// @vitest-environment happy-dom
import { PGlite } from "@electric-sql/pglite";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createTables } from "derive-dashboards";
import {
	createDashboardsClient,
	Dashboard,
	DashboardsProvider,
	type KindView,
} from "derive-dashboards/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { billingApp } from "./billing/app.ts";
import { views as billing } from "./billing/views.tsx";
import { goalApp } from "./goal/app.ts";
import { views as goal } from "./goal/views.tsx";
import { storeOf } from "./host.ts";
import { newsApp } from "./news/app.ts";
import { type Asked, storiesOf } from "./news/stories.ts";
import { views as news } from "./news/views.tsx";
import { wardApp } from "./ward/app.ts";
import { views as ward } from "./ward/views.tsx";

// Each sample app whole: its page draws its widgets from its own server's answers, and a person
// edits them. Nothing here is a fake but the network between the two.

const db = new PGlite();
const ORIGIN = "http://127.0.0.1:47330";

beforeAll(async () => {
	await createTables(storeOf(db));
	const newsroom = async (url: string) => {
		const asked = new URL(url, ORIGIN).searchParams.get("asked") ?? "{}";
		await Promise.resolve();
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what the view under test sends
		return Response.json(storiesOf(JSON.parse(asked) as Asked));
	};
	vi.stubGlobal("fetch", vi.fn<typeof newsroom>(newsroom));
});
afterEach(cleanup);
afterAll(async () => {
	vi.unstubAllGlobals();
	await db.close();
});

type App = {
	name: string;
	handler: (request: Request) => Promise<Response>;
	onExplore?: () => void;
};

/** The paths the page under test asked its server for, in order. */
const asked: string[] = [];

function open({ name, handler, ...props }: App, kinds: readonly KindView[], context?: object) {
	asked.length = 0;
	const client = createDashboardsClient({
		baseURL: `/api/${name}`,
		fetch: (url, init) => {
			const path = url instanceof Request ? url.url : url;
			asked.push(new URL(path, ORIGIN).pathname);
			const request = new Request(new URL(path, ORIGIN), init);
			request.headers.set("origin", ORIGIN);
			return handler(request);
		},
	});
	return render(
		<DashboardsProvider client={client} kinds={kinds} context={context} locale="en-US">
			<Dashboard id={`default:${name}`} {...props} />
		</DashboardsProvider>,
	);
}
const press = async (name: string | RegExp) => {
	fireEvent.click(await screen.findByRole("button", { name }));
};
const tile = async (title: string) => {
	const heading = await screen.findByRole("heading", { name: title });
	const found = heading.closest<HTMLElement>(".dd-tile");
	if (found === null) throw new Error(`No tile is titled ${title}`);
	return found;
};

describe("opening a page", () => {
	const APPS = [
		["ward", wardApp, ward, "Surgery"],
		["goal", goalApp, goal, "Season so far"],
		["news", newsApp, news, "What readers opened."],
		["billing", billingApp, billing, "Starter"],
	] as const;
	it.each(APPS)("asks the %s server once, for all it draws", async (name, app, kinds, shown) => {
		const page = open({ name, handler: app(db).handler }, kinds);
		expect((await screen.findAllByText(shown)).length).toBeGreaterThan(0);
		await waitFor(() => {
			expect(page.container.querySelector("[aria-busy=true]")).toBeNull();
		});
		expect(asked).toEqual([`/api/${name}/dashboards/open`]);
	});

	it("asks once too where its tiles open in Explore", async () => {
		open({ name: "billing", handler: billingApp(db).handler, onExplore: () => {} }, billing);
		await screen.findAllByRole("button", { name: /Explore/u });
		expect(asked).toEqual(["/api/billing/dashboards/open"]);
	});
});

describe("the ward map", () => {
	it("draws each ward's free beds, the short ones marked, and one opens", async () => {
		open({ name: "ward", handler: wardApp(db).handler }, ward);
		const surgery = await screen.findByText("Surgery");
		expect(surgery.closest("li")?.dataset["short"]).toBe("true");
		expect(screen.getAllByRole("listitem")).toHaveLength(4);
		expect(surgery.parentElement?.querySelector("[data-drill]")).toBeTruthy();
	});

	it("changes what is short in the tile, one step to undo", async () => {
		open({ name: "ward", handler: wardApp(db).handler }, ward);
		await press("Edit");
		await press(/^Edit Free beds by ward/u);
		const field = await screen.findByLabelText("Short at");
		fireEvent.change(field, { target: { value: "1" } });
		fireEvent.change(field, { target: { value: "0" } });
		await waitFor(() => {
			expect(screen.getByText("Surgery").closest("li")?.dataset["short"]).toBe("false");
		});
		fireEvent.keyDown(field, { key: "Escape" });
		await press(/^Undo/u);
		await waitFor(() => {
			expect(screen.getByText("Surgery").closest("li")?.dataset["short"]).toBe("true");
		});
	});
});

describe("the sales goal", () => {
	const shop = { shop: "Harbour Street" };
	it("draws a goal that was met in the shop's words, and a season with none", async () => {
		open({ name: "goal", handler: goalApp(db).handler }, goal, shop);
		expect(await screen.findByText("Harbour Street did it")).toBeTruthy();
		const none = await tile("Season with no goal");
		expect(within(none).queryByRole("progressbar")).toBeNull();
	});

	it("starts a new one from the open shop, made on its own page", async () => {
		open({ name: "goal", handler: goalApp(db).handler }, goal, shop);
		await press("Edit");
		await press("+ Add widget");
		await press(/Sales goal/u);
		expect(await screen.findByDisplayValue("Harbour Street goal")).toBeTruthy();
		fireEvent.click(await screen.findByLabelText("Beat last season"));
		await press(/^(?:Add|Save)/u);
		const made = await tile("Harbour Street goal");
		expect(await within(made).findByRole("progressbar")).toBeTruthy();
	});
});

describe("the newsroom", () => {
	it("reads words written in an older shape, and stories from its own server", async () => {
		open({ name: "news", handler: newsApp(db).handler }, news);
		expect(await screen.findByText("What readers opened.")).toBeTruthy();
		expect(await screen.findByText("Bridge reopens after winter repairs")).toBeTruthy();
		await press("4 of 6");
		expect(await screen.findByText("Council backs the river path")).toBeTruthy();
		await press("Readers");
		await waitFor(() => {
			expect(vi.mocked(fetch).mock.lastCall?.[0]).toContain("readers");
		});
	});

	it("writes the words in place", async () => {
		open({ name: "news", handler: newsApp(db).handler }, news);
		await press("Edit");
		await screen.findByRole("button", { name: "Edit Words" });
		fireEvent.click(screen.getByText("What readers opened."));
		const words = await screen.findByLabelText("Words");
		fireEvent.change(words, { target: { value: "Read this first." } });
		fireEvent.keyDown(words, { key: "Escape" });
		expect(await screen.findByText("Read this first.")).toBeTruthy();
	});
});

describe("the billing table", () => {
	it("draws the library's table its own way, a formula beside its money", async () => {
		open({ name: "billing", handler: billingApp(db).handler }, billing);
		const row = (await screen.findByText("Business")).closest("tr");
		expect(row?.textContent).toMatch(/^Business\$[\d,.]+\$[\d,.]+[\d.]+%$/u);
		expect(row?.closest("table")?.className).toContain("house");
	});

	it("keeps the currency in its own data, and a copy keeps it too", async () => {
		open({ name: "billing", handler: billingApp(db).handler }, billing);
		await press("Edit");
		await press("Billed, column options");
		await press("Show in EUR");
		await waitFor(() => {
			expect(screen.getByText("Business").closest("tr")?.textContent).toContain("€");
		});
		await press("Arrange By plan");
		fireEvent.click(await screen.findByText("Duplicate"));
		await waitFor(() => {
			expect(document.querySelectorAll(".house")).toHaveLength(2);
		});
		await waitFor(() => {
			const tables = [...document.querySelectorAll(".house tbody")];
			expect(tables.map((table) => table.textContent.includes("€"))).toEqual([true, true]);
		});
	});
});
