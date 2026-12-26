import { fileURLToPath } from "node:url";

export default defineNuxtConfig({
  modules: [fileURLToPath(new URL("../database/register-http.ts", import.meta.url))],
  alias: {
    "#maintenance": fileURLToPath(new URL(".", import.meta.url)),
  },
  appConfig: {
    adminWorkspace: {
      sections: [
        {
          id: "maintenance",
          title: "Maintenance",
          requiresRoles: ["admin", "employee"],
          items: [
            {
              label: "Jobs",
              route: "/admin/maintenance/jobs",
              icon: "mdi:toolbox-outline",
              requiresRoles: ["admin", "employee"],
            },
            {
              label: "Clients",
              route: "/admin/maintenance/clients",
              icon: "mdi:office-building-outline",
              requiresRoles: ["admin"],
            },
            {
              label: "Notifications",
              route: "/admin/maintenance/notifications",
              icon: "mdi:bell-outline",
              requiresRoles: ["admin"],
            },
            {
              label: "Employees",
              route: "/admin/maintenance/employees",
              icon: "mdi:account-group-outline",
              requiresRoles: ["admin"],
            },
          ],
        },
      ],
    },
    uiNavigation: {
      sections: [
        {
          id: "maintenance",
          title: "Maintenance",
          requiresRoles: ["admin", "employee"],
          items: [
            {
              label: "Jobs",
              route: "/admin/maintenance/jobs",
              icon: "mdi:toolbox-outline",
              requiresRoles: ["admin", "employee"],
            },
            {
              label: "Clients",
              route: "/admin/maintenance/clients",
              icon: "mdi:office-building-outline",
              requiresRoles: ["admin"],
            },
            {
              label: "Notifications",
              route: "/admin/maintenance/notifications",
              icon: "mdi:bell-outline",
              requiresRoles: ["admin"],
            },
            {
              label: "Employees",
              route: "/admin/maintenance/employees",
              icon: "mdi:account-group-outline",
              requiresRoles: ["admin"],
            },
          ],
        },
      ],
    },
  },
});
