import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  plugins: [
    react(),
    tailwind(),
    {
      name: "deployment-revision",
      transformIndexHtml() {
        const revision = process.env.VERCEL_GIT_COMMIT_SHA;
        if (/^[a-f0-9]{40}$/i.test(revision || ""))
          return [
            {
              tag: "meta",
              attrs: { name: "revision", content: revision },
              injectTo: "head",
            },
          ];
      },
    },
  ],
  server: { host: "localhost", strictPort: true },
});
