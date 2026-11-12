import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	root: "web",
	plugins: [react()],
	build: { outDir: "../dist/client", emptyOutDir: true },
	server: { proxy: { "/api": "http://localhost:4317" } },
});
