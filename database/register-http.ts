import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Resolve from the consumer. The layers live outside its node_modules tree,
// and two apps in the same workspace can use different versions of Nuxt.
export default async function registerHttp(_options: unknown, nuxt: any) {
  nuxt.options.alias["#database"] ??= fileURLToPath(new URL(".", import.meta.url));
  const app = createRequire(join(nuxt.options.rootDir, "package.json"));
  const host = createRequire(app.resolve("nuxt/package.json"));
  const kit = await import(pathToFileURL(host.resolve("@nuxt/kit")).href);
  // Older Nuxt versions have no getNitroVersion and only support Nitro 2.
  if (kit.getNitroVersion?.(nuxt) !== 3) return;

  nuxt.options.alias["#database/http"] = fileURLToPath(new URL("./http-nitro3.ts", import.meta.url));

  // Nuxt scans the module directory for build-time code. The HTTP entries
  // are typed by the server project with its runtime aliases instead.
  const node = nuxt.options.typescript.nodeTsConfig ??= {};
  node.exclude ??= [];
  node.exclude.push(fileURLToPath(new URL("./http*.ts", import.meta.url)));

  // The generated client route types also reference server handlers. Resolve
  // their imports from the consuming app in both TypeScript projects.
  const vue = nuxt.options.typescript.tsConfig ??= {};
  const server = nuxt.options.typescript.serverTsConfig ??= {};
  for (const config of [vue, server]) {
    config.compilerOptions ??= {};
    const paths = config.compilerOptions.paths ??= {};
    for (const id of ["nuxt/server", "nitro/h3"]) {
      paths[id] ??= [app.resolve(id)];
    }
  }
  // With no app/ directory, Database's root is included in the Vue project.
  // Exclude the inactive H3 v1 entry from the Nitro 3 app.
  vue.exclude ??= [];
  vue.exclude.push(fileURLToPath(new URL("./http.ts", import.meta.url)));
}
