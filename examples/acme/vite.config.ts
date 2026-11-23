import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Two pages of one sample: the React app at / and the same app in Vue at /vue/.
export default defineConfig({
	root: "web",
	plugins: [react(), vue(), tailwindcss()],
	resolve: { alias: { "@": page("./web") } },
	build: {
		outDir: "../dist/client",
		emptyOutDir: true,
		rolldownOptions: {
			input: { main: page("./web/index.html"), vue: page("./web/vue/index.html") },
		},
	},
	server: { proxy: { "/api": "http://localhost:4317" } },
});
