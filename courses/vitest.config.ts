import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import vue from "@vitejs/plugin-vue";
export default defineConfig({
  plugins: [vue()],
  test: { server: { deps: { inline: [/@tiptap/] } }, environment: "node", include: ["tests/**/*.spec.ts"] },
  resolve: {
    dedupe: ["vue", "@vue/runtime-core", "@vue/runtime-dom", "@vue/reactivity"],
    alias: {
      "vue": fileURLToPath(new URL("../node_modules/vue", import.meta.url)),
      "@tiptap/vue-3": fileURLToPath(new URL("../../apps/paleologu-com/node_modules/@tiptap/vue-3/dist/index.js", import.meta.url)),
      "@tiptap": fileURLToPath(new URL("../../apps/paleologu-com/node_modules/@tiptap", import.meta.url)),
      "dompurify": fileURLToPath(new URL("../../apps/paleologu-com/node_modules/dompurify", import.meta.url)),
      "#imports": fileURLToPath(
        new URL("./tests/stubs/nuxt-imports.ts", import.meta.url),
      ),
      "#courses": fileURLToPath(new URL(".", import.meta.url)),
      "#database": fileURLToPath(new URL("../database", import.meta.url)),
    },
  },
});
