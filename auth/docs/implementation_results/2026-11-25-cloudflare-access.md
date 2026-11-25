# Cloudflare Access sign-in

Protect the admin hostname with a Cloudflare Access application. Its ingress must require Access on every request and keep the origin private. The auth layer uses the verified assertion to select an existing CouchDB user. The administrator can manage links at `/admin/cloudflare-access`.

## Admin process settings

| Key | Value |
| --- | --- |
| `NUXT_CLOUDFLARE_ACCESS_ISSUER` | Team origin such as `https://example.cloudflareaccess.com` |
| `NUXT_CLOUDFLARE_ACCESS_AUDIENCE` | The application’s AUD tag |
| `NUXT_CLOUDFLARE_ACCESS_USERS` | Optional comma-separated exact usernames for accounts outside the site’s CouchDB login prefix |

Set a stable `runtimeConfig.public.appSlug` for the site. Set these environment keys in the admin deployment’s configuration overlay. The public site mode disables the integration. A restart picks up changes to issuer, audience or eligible usernames.

The management page accepts existing accounts with the site's login prefix, plus the explicitly configured usernames. Only an eligible user with the CouchFusion admin role can manage links. Granting a link grants that account's permissions. To bootstrap a site, sign in through a trusted private origin with an existing admin session or provision the first entry with CouchDB operator credentials. Store it in node configuration section `cf_access_<appSlug>`, keyed by the lowercase SHA-256 hex digest of the trimmed, lowercase email. Its string value is JSON containing `email` and `username`. The deployment uses a single CouchDB node. In a clustered setup these node settings need to be consistent on every serving node.

The server verifies RS256, issuer, audience, validity times and application identity before reading the email. Each asserted request resolves its mapping and current user. A short-lived CouchDB credential replaces any browser-supplied AuthSession on that request only. SSR and application APIs continue to use their existing role checks. Opening the root or login page with a mapped identity redirects to the site's configured admin landing page. Removing a mapping or deleting the user denies subsequent asserted requests. Sign-out redirects the browser to the Cloudflare Access logout endpoint.

Requests through other ingresses without an assertion retain the site's existing authentication behavior. Only publish the configured admin service through the protected ingress.

[Cloudflare application token validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)

The mapping page uses the admin workspace's Pages theme for the toolbar, primary action and mappings table. On narrow screens the form fields stack and the table scrolls within its container.
