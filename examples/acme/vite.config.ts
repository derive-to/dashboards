import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const input: Record<string, string> = {
	main: page("./web/index.html"),
	vue: page("./web/vue/index.html"),
};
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
			async generateBundle() {
				const [{ renderers }, { BUILTIN_RENDERERS }, { CHARTS_RENDERERS }] = await Promise.all([
					import("./web/renderers.ts"),
					import("derive-dashboards/react"),
					import("derive-dashboards/charts-react"),
				]);
				const reactKinds = JSON.stringify(Object.keys(renderers).toSorted());
				// The Vue adapter adds the full kit. Both pages share one schema endpoint.
				const vueKinds = JSON.stringify(
					Object.keys({ ...BUILTIN_RENDERERS, ...CHARTS_RENDERERS }).toSorted(),
				);
				if (reactKinds !== vueKinds) return;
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
