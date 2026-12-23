import { createDashboardsClient, Dashboard, DashboardsProvider } from "derive-dashboards/react";
import { createRoot } from "react-dom/client";
import { views as billing } from "./billing/views.tsx";
import { views as goal } from "./goal/views.tsx";
import { views as news } from "./news/views.tsx";
import { views as ward } from "./ward/views.tsx";
import "derive-dashboards/react/theme.css";
import "./style.css";

/** Each app: its kinds as it draws them, and what its page tells its dashboards. */
const APPS = {
	ward: { kinds: ward, context: undefined },
	goal: { kinds: goal, context: { shop: "Harbour Street" } },
	news: { kinds: news, context: undefined },
	billing: { kinds: billing, context: undefined },
};

const at = window.location.pathname.slice(1);
const name = at === "goal" || at === "news" || at === "billing" ? at : "ward";
const { kinds, context } = APPS[name];
const client = createDashboardsClient({ baseURL: `/api/${name}` });
const root = document.querySelector("#root");
if (root !== null)
	createRoot(root).render(
		<DashboardsProvider client={client} kinds={kinds} context={context} viewerKey="sample">
			<nav>
				{Object.keys(APPS).map((app) => (
					<a key={app} href={`/${app}`} aria-current={app === name ? "page" : undefined}>
						{app}
					</a>
				))}
			</nav>
			<Dashboard id={`default:${name}`} />
		</DashboardsProvider>,
	);
