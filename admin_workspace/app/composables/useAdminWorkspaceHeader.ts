import type { MaybeRefOrGetter } from "vue";

/** The page one level up, shown before the title with a back arrow. */
export interface AdminWorkspaceHeaderParent {
  label: string;
  to: string;
}

interface AdminWorkspaceHeaderTitle {
  path: string;
  title: string;
  parent: AdminWorkspaceHeaderParent | null;
}

/** Title override for the admin header, tied to the route that set it. */
export const useAdminWorkspaceHeaderState = () =>
  useState<AdminWorkspaceHeaderTitle | null>("aw-header-title", () => null);

/**
 * Show a custom title in the admin header for the current page instead of the
 * navigation label. Page actions can be teleported into `#aw-header-actions`.
 *
 * Pass `parent` on detail pages: the header then reads `← Parent / Title`, and both the
 * arrow and the parent label link back to it.
 */
export const useAdminWorkspaceHeaderTitle = (
  title: MaybeRefOrGetter<string>,
  options: { parent?: MaybeRefOrGetter<AdminWorkspaceHeaderParent | null | undefined> } = {},
) => {
  const route = useRoute();
  const state = useAdminWorkspaceHeaderState();
  const path = route.path;

  watchEffect(() => {
    state.value = { path, title: toValue(title), parent: toValue(options.parent) ?? null };
  });
};
