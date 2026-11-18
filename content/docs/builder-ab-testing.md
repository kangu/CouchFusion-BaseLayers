# Setting up an A/B test in the builder

## Create B from your edits

1. Open a published page in `/k/` and select the locale you want to test.
2. Edit the page in the workbench. When editing text from the preview, choose **OK** to keep the edit pending. **Cancel** restores the value from the start of that focused edit. You can add a component, insert an item into a list, or change several properties on an existing item.
3. Choose **Save A/B** in the bottom Save bar. The confirmation window shows the number of changes and compares **A · Current page** with **B · Your edits**. Choose **Keep editing** to go back to the draft. For example, adding one component and changing an existing list item's label and destination gives three changes. The saved page supplies A, and the edited component tree supplies B.
4. Optionally name the scenario and choose a conversion goal, then choose **Start A/B test** to launch it. If the page and locale already have an active run, review the replacement confirmation. The previous run stays available in Analytics. Closing the review before confirmation keeps your edits in the workbench.
5. Use **View results**, or open **Admin → Analytics → Overview** and select your test name under **A/B testing** to compare A and B. To inspect the saved before/after list again, open **A/B testing** from the page actions menu and expand **Compare versions**. Page-level metadata, including SEO, is shared by both arms and can be saved separately.

## Configure a test from the page actions menu

Open the canonical page in `/k/`, select the locale in the translation menu, then choose **A/B testing** from the page actions menu. This action is available in apps with `runtimeConfig.public.content.experiments.enabled` set to `true`. Settings belong to the selected page and locale.

1. Give the experiment a name that describes what you are testing.
2. Choose the page for scenario B. **Use scenario A’s page** lets you run an A/A pilot by leaving both text fields empty. To test a heading on the same page, enter the unique existing text and its replacement in **Variant B text**. For a layout change, choose a second published public content page. **Edit scenario B in a new tab** opens its ordinary localized builder. You can create an alternative with **Duplicate** in the page actions menu.
3. Optionally choose a conversion goal from this site's analytics settings. **Run experiment** starts the 50/50 split when you click **Save experiment**. Leave it unchecked to save a paused configuration.
4. Follow **View results** to the run's analytics report. To end a test, open **A/B testing** and expand **Site-wide running tests**. Choose **Stop test**, select **A** or **B** for everyone, then confirm. Its results remain in Analytics. The selected snapshot serves visitors on that page and locale, including previous participants. To resume serving ordinary page edits, open that page’s test settings and confirm **Use the published page instead**.

The workbench preview shows **Page editor**, **Preview A**, and **Preview B** only while a test is running on the selected page and locale. Stopping the test returns the workbench to the editable draft and hides the switcher. The highlighted button identifies the current view. Switch back to **Page editor** for click-to-edit and unsaved changes. The previews show the frozen test versions.

If another editor saves first, the dialog offers **Reload settings**. Reload their version and reapply your changes.

## Enabling public delivery in another app

The radustanciu app extends both Content and Analytics. It exports the shared handler from `#content/runtime/experiments/delivery.get` at `GET /api/content/experiment-delivery`. Its public catch-all calls `useContentExperiment()`, awaits `ready` for SSR and merges `delivery.value.body` into the canonical document before rendering. The editorial page store continues to supply the original document and SEO. Pages without experiment routing retain their normal HTML cache policy. Running tests, saved winners and failed delivery lookups use private, no-store HTML. The delivery API always uses private, no-store.

Behind Cloudflare, use Cache Rules that respect origin cache headers. If you cache HTML, purge all cached URLs for the tested page and locale when launching a test, including any separately cached Nuxt payloads and cache-key variants. The workbench does not purge Cloudflare automatically. Browser-cached HTML can persist until its browser TTL expires. A fully static page requires a different delivery strategy.

The adapter sets a first-party, signed HttpOnly cookie per run for up to 90 days. The seven-day outcome window starts at assignment. DNT, GPC, crawler, prerender and builder-preview requests skip enrollment. Hosts that require an additional consent signal should check it before selecting a variant and before collecting its analytics. See the [analytics measurement rules](../../analytics/docs/self-hosted-analytics.md).

## Archive a stopped test

Choose **Archive test** beside **View results**. The test moves to **Archived tests** for that page and language. Its visitor routing and analytics history are preserved. Expand the archive to open results, or use **Restore to overview** to bring the current stopped test back into view. Older archived runs keep their results links after a new launch.
