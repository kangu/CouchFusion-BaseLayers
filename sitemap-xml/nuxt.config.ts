import { fileURLToPath } from "node:url";

export default defineNuxtConfig({
    modules: [fileURLToPath(new URL("../database/register-http.ts", import.meta.url))],
    alias: {
        "#sitemap-xml": fileURLToPath(new URL(".", import.meta.url)),
    },
})
