import { fileURLToPath } from "node:url";

import { createAdminWorkspaceTailwindSourcePlugin } from "./vite/tailwind-source.ts";

const adminWorkspaceAppDirectory = fileURLToPath(new URL("./app", import.meta.url));

export default defineNuxtConfig({
  alias: {
    "#admin-workspace": fileURLToPath(new URL(".", import.meta.url)),
  },
  imports: {
    dirs: [fileURLToPath(new URL("./app/composables", import.meta.url))],
  },
  vite: {
    plugins: [
      createAdminWorkspaceTailwindSourcePlugin(adminWorkspaceAppDirectory),
    ],
  },
});
