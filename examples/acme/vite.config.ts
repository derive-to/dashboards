import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import vue from "@vitejs/plugin-vue";
import { CHARTS_RENDERERS } from "derive-dashboards/charts-react";
import { BUILTIN_RENDERERS } from "derive-dashboards/react";
import { defineConfig } from "vite";
import { renderers } from "./web/renderers.ts";

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const input: Record<string, string> = {
	main: page("./web/index.html"),
	vue: page("./web/vue/index.html"),
};
const reactKinds = JSON.stringify(Object.keys(renderers).toSorted());
// The Vue adapter adds the full kit. Both Acme pages share one schema endpoint.
const vueKinds = JSON.stringify(
	Object.keys({ ...BUILTIN_RENDERERS, ...CHARTS_RENDERERS }).toSorted(),
);

// Two pages of one sample: the React app at / and the same app in Vue at /vue/.
export default defineConfig({
	root: "web",
	plugins: [
		react(),
		vue(),
		tailwindcss(),
		{
			name: "acme-renderer-kinds",
			apply: "build",
			generateBundle() {
				if (input.vue !== undefined && reactKinds !== vueKinds) return;
				this.emitFile({
					type: "asset",
					fileName: "renderer-kinds.json",
					source: reactKinds,
				});
			},
		},
	],
	resolve: { alias: { "@": page("./web") } },
	build: {
		outDir: "../dist/client",
		emptyOutDir: true,
		rolldownOptions: { input },
	},
	server: { proxy: { "/api": "http://localhost:4317" } },
});
