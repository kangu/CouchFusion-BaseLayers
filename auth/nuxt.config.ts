import { fileURLToPath } from "node:url";

export default defineNuxtConfig({
  alias: {
    "#auth": fileURLToPath(new URL(".", import.meta.url)),
  },
  modules: ["@pinia/nuxt"],
  extends: ["../database"],
  plugins: [
    fileURLToPath(
      new URL("./plugins/register-layer-middleware", import.meta.url),
    ),
    //fileURLToPath(new URL('./plugins/ensure-login-ignored-prefix', import.meta.url))
  ],

  imports: {
    dirs: [
      // 'app/composables',
      fileURLToPath(new URL("./app/composables", import.meta.url)),
      fileURLToPath(new URL("./app/middleware", import.meta.url)),
      // 'middleware',
      // 'app/stores',
      fileURLToPath(new URL("./app/stores", import.meta.url)),
    ],
  },

  nitro: {
    routeRules: {
      // Do not enable blanket CORS on /api/**. Admin and auth routes are same-origin;
      // public cross-origin consumers should configure an explicit origin allowlist.
      // '/**': {headers: {'x-powered-by': 'my-org'}}
    },
  },

  runtimeConfig: {
    // Opt in per HTTPS consumer. Development and other sites keep AuthSession.
    authHostCookie: false,
    cloudflareAccessRedirectHome: true,
    cloudflareAccessIssuer: "",
    cloudflareAccessAudience: "",
    cloudflareAccessUsers: "",
    // Comma-separated IPs/CIDRs whose X-Real-IP header is trusted for login
    // limits and audit logs. Unset uses loopback/private proxy ranges; `none`
    // ignores X-Real-IP entirely.
    authTrustedProxies: process.env.NUXT_AUTH_TRUSTED_PROXIES || "",
    couchUrl: process.env.COUCHDB_URL || "http://localhost:5984",
    couchAdminAuth: process.env.COUCHDB_ADMIN_AUTH,
    // No cookie secret here: session cookies, Nostr and proof-of-work challenges use
    // CouchDB's own chttpd_auth/secret, read with COUCHDB_ADMIN_AUTH (session-cookie.ts).
    // Login session length in seconds (default one year). CouchDB `_config`
    // `cf_env_<slug>.auth_session_max_age_seconds` overrides it at runtime.
    authSessionMaxAgeSeconds:
      Number.parseInt(
        process.env.NUXT_AUTH_SESSION_MAX_AGE_SECONDS ||
          process.env.AUTH_SESSION_MAX_AGE_SECONDS ||
          "",
        10,
      ) || 31536000,
    // How long an emailed login code stays valid, in minutes (1–1440, default 60).
    // Admin-only apps can lower it with NUXT_AUTH_LOGIN_TOKEN_TTL_MINUTES; flows that email
    // codes for later use (order confirmations) rely on the generous default.
    authLoginTokenTtlMinutes:
      Number.parseInt(process.env.NUXT_AUTH_LOGIN_TOKEN_TTL_MINUTES || "", 10) || 60,
    nostrConfigSlug:
      process.env.NUXT_NOSTR_CONFIG_SLUG || process.env.NOSTR_CONFIG_SLUG || "",
    nostrConfigSection:
      process.env.NUXT_NOSTR_CONFIG_SECTION ||
      process.env.NOSTR_CONFIG_SECTION ||
      "",
    nostrSenderNsec:
      process.env.NUXT_NOSTR_SENDER_NSEC || process.env.NOSTR_SENDER_NSEC || "",
    nostrRelayList:
      process.env.NUXT_NOSTR_RELAY_LIST || process.env.NOSTR_RELAY_LIST || "",
    nostrDmMode:
      process.env.NUXT_NOSTR_DM_MODE || process.env.NOSTR_DM_MODE || "nip17",
    nostrChallengeTtlSeconds:
      Number.parseInt(
        process.env.NUXT_NOSTR_CHALLENGE_TTL_SECONDS ||
          process.env.NOSTR_CHALLENGE_TTL_SECONDS ||
          "300",
        10,
      ) || 300,
    proofOfWork: {
      enabled:
        process.env.NUXT_PROOF_OF_WORK_ENABLED ??
        process.env.PROOF_OF_WORK_ENABLED ??
        "true",
      secret:
        process.env.NUXT_PROOF_OF_WORK_SECRET ||
        process.env.PROOF_OF_WORK_SECRET ||
        "",
      difficulty: process.env.NUXT_PROOF_OF_WORK_DIFFICULTY || process.env.PROOF_OF_WORK_DIFFICULTY || undefined,
      difficultyBits:
        process.env.NUXT_PROOF_OF_WORK_DIFFICULTY_BITS ||
        process.env.PROOF_OF_WORK_DIFFICULTY_BITS
          ? Number.parseInt(
              process.env.NUXT_PROOF_OF_WORK_DIFFICULTY_BITS ||
                process.env.PROOF_OF_WORK_DIFFICULTY_BITS ||
                "",
              10,
            )
          : (
              process.env.NUXT_PROOF_OF_WORK_DIFFICULTY ||
              process.env.PROOF_OF_WORK_DIFFICULTY
                ? undefined
                : 18
            ),
      ttlSeconds:
        Number.parseInt(
          process.env.NUXT_PROOF_OF_WORK_TTL_SECONDS ||
            process.env.PROOF_OF_WORK_TTL_SECONDS ||
            "600",
          10,
        ) || 600,
    },
    public: {
      authLoginPath: "/login",
      authDefaultRedirectPath: "/builder",
      authLoginHeading: "CouchFusion Login",
      // Protected pages under these prefixes answer 404 to signed-out visitors instead of
      // redirecting to the login page (app/utils/hidden-paths.ts). Comma-separated; '' turns
      // it off. Default: the admin area, the content builder and its /k alias.
      authHiddenPaths: "/admin,/builder,/k",
    },
  },

  typescript: {
    strict: true,
  },

  hooks: {
    ready: async (nuxt) => {
      // Validate that the consuming application provides required runtime config
      const runtimeConfig = nuxt.options.runtimeConfig;

      if (!runtimeConfig.dbLoginPrefix) {
        throw new Error(
          `
🚨 Auth Layer Configuration Error:
The auth layer requires 'dbLoginPrefix' to be configured in your app's runtimeConfig.

Add this to your nuxt.config.ts:
runtimeConfig: {
  dbLoginPrefix: 'your-prefix-',
  // ... other config
}
                `.trim(),
        );
      }

      // Validate required environment variables
      if (!process.env.COUCHDB_ADMIN_AUTH) {
        throw new Error(
          `
🚨 Auth Layer Environment Error:
The auth layer requires 'COUCHDB_ADMIN_AUTH' environment variable to be set.

Set this environment variable with a base64-encoded admin credentials:
COUCHDB_ADMIN_AUTH=base64(username:password)

Example:
COUCHDB_ADMIN_AUTH=YWRtaW46cGFzc3dvcmQ=
                `.trim(),
        );
      }

      // No cookie secret to validate: it is read from CouchDB (chttpd_auth/secret) at runtime.

      // Validate base64 format
      try {
        const decoded = Buffer.from(
          process.env.COUCHDB_ADMIN_AUTH,
          "base64",
        ).toString("utf-8");
        if (!decoded.includes(":")) {
          throw new Error("Invalid format");
        }
      } catch (error) {
        throw new Error(
          `
🚨 Auth Layer Environment Error:
'COUCHDB_ADMIN_AUTH' must be a valid base64-encoded string in format 'username:password'.

Current value appears to be invalid.
Expected format: base64(username:password)
                `.trim(),
        );
      }
    },
  },
});
