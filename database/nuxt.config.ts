import { fileURLToPath } from "node:url";

export default defineNuxtConfig({
  // This layer provides shared database utilities and CouchDB functionality
  // Available to all layers and apps that extend this layer

  alias: {
    "#database": fileURLToPath(new URL(".", import.meta.url)),
  },
  runtimeConfig: {
    datasync: {
      // Comma/whitespace-separated allowed remote sync hosts. Empty = disabled.
      allowedHosts: "",
    },
  },
  modules: [
    fileURLToPath(new URL("./register-http.ts", import.meta.url)),
    fileURLToPath(new URL("./utils/register-layout", import.meta.url)),
  ],
  appConfig: {
    adminWorkspace: {
      sections: [
        {
          id: "database",
          title: "Database",
          requiresRoles: ["admin"],
          items: [
            {
              label: "Data Sync",
              route: "/admin/datasync",
              icon: "mdi:database-sync",
            },
          ],
        },
      ],
    },
    uiNavigation: {
      sections: [
        {
          id: "database",
          title: "Database",
          requiresRoles: ["admin"],
          items: [
            {
              label: "Data Sync",
              route: "/admin/datasync",
              icon: "mdi:database-sync",
            },
          ],
        },
      ],
    },
  },
});
