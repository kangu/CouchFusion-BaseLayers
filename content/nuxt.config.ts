import { fileURLToPath } from "node:url";
import { normalize } from "node:path";

export default defineNuxtConfig({
  alias: {
    "#content": fileURLToPath(new URL(".", import.meta.url)),
    // The local image field also imports these client helpers without the optional server plugin.
    "#imagekit": fileURLToPath(new URL("../imagekit", import.meta.url)),
  },

  extends: ["../database"],

  modules: [
    fileURLToPath(new URL("./utils/ignored-prefixes.server", import.meta.url)),
    fileURLToPath(new URL("./utils/sitemap-routes.server", import.meta.url)),
    fileURLToPath(new URL("./utils/register-builder-page", import.meta.url)),
    fileURLToPath(
      new URL("./utils/register-component-preview-pages", import.meta.url),
    ),
    fileURLToPath(new URL("./utils/component-registry-watch", import.meta.url)),
    // Dev-only, token-gated routes for the CouchFusion control plane (inert without env).
    fileURLToPath(
      new URL("./utils/register-control-plane-routes", import.meta.url),
    ),
    // Dev-only: preload each page's module graph in one go (fewer round trips over slow links).
    fileURLToPath(new URL("./utils/dev-module-preload", import.meta.url)),
  ],

  imports: {
    dirs: [
      fileURLToPath(new URL("./app/composables", import.meta.url)),
      fileURLToPath(new URL("./app/stores", import.meta.url)),
    ],
  },

  plugins: [
    fileURLToPath(
      new URL("./app/plugins/content-runtime-fonts", import.meta.url),
    ),
    fileURLToPath(
      new URL("./app/plugins/content-runtime-theme", import.meta.url),
    ),
    fileURLToPath(
      new URL("./app/plugins/content-locale-html-lang", import.meta.url),
    ),
    fileURLToPath(
      new URL(
        "./app/plugins/register-project-content-components",
        import.meta.url,
      ),
    ),
    fileURLToPath(
      new URL("./app/plugins/register-runtime-content-components", import.meta.url),
    ),
  ],

  runtimeConfig: {
    content: {
      runtimeStyling: {
        enabled: true,
        fonts: {
          enabled: true,
        },
        theme: {
          enabled: true,
        },
      },
      i18n: {
        defaultLocale: "en",
        locales: ["en"] as string[],
      },
    },
    public: {
      content: {
        experiments: { enabled: false },
        internalPages: false,
        runtimeStyling: {
          enabled: true,
          fonts: {
            enabled: true,
          },
          theme: {
            enabled: true,
          },
        },
        i18n: {
          defaultLocale: "en",
          locales: ["en"] as string[],
        },
        controlPlane: {
          // Comma-separated control-plane origins allowed to talk to the builder
          // bridge (NUXT_PUBLIC_CONTENT_CONTROL_PLANE_ORIGINS). Empty = bridge off.
          origins: "",
        },
      },
    },
  },

  appConfig: {
    adminWorkspace: {
      sections: [
        {
          id: "content",
          title: "Content",
          requiresRoles: ["admin"],
          items: [
            {
              label: "Pages",
              route: "/admin/pages",
              icon: "mdi:file-document-multiple-outline",
              requiresRoles: ["admin"],
            },
          ],
        },
      ],
    },
  },

  typescript: {
    strict: true,
  },

  hooks: {
    ready: async (nuxt) => {
      const runtimeConfig = nuxt.options.runtimeConfig;

      if (!runtimeConfig.dbLoginPrefix) {
        throw new Error(
          `
🚨 Content Layer Configuration Error:
The content layer requires 'dbLoginPrefix' to be configured in your app's runtimeConfig.

Add this to your nuxt.config.ts:
runtimeConfig: {
  dbLoginPrefix: 'your-prefix',
  // ... other config
}
                `.trim(),
        );
      }
    },
    "components:dirs": (dirs) => {
      const layerComponentsRoot = normalize(
        fileURLToPath(new URL("./app/components", import.meta.url)),
      );
      for (let index = 0; index < dirs.length; index += 1) {
        const entry = dirs[index];
        if (!entry) continue;
        const entryObject =
          typeof entry === "string"
            ? { path: entry }
            : { ...entry };
        if (
          entryObject.path &&
          normalize(entryObject.path).startsWith(layerComponentsRoot)
        ) {
          entryObject.extensions = ["vue"];
          dirs[index] = entryObject;
        }
      }
    },
    "components:extend": (components) => {
      const runtimeDir = normalize(
        fileURLToPath(new URL("./app/components/runtime", import.meta.url)),
      );
      const builderDir = normalize(
        fileURLToPath(new URL("./app/components/builder", import.meta.url)),
      );
      for (let index = components.length - 1; index >= 0; index -= 1) {
        const filePath = normalize(components[index]!.filePath);
        if (
          filePath.startsWith(runtimeDir) ||
          filePath.startsWith(builderDir)
        ) {
          components.splice(index, 1);
        }
      }
    },
  },

  devtools: { enabled: true },
});
