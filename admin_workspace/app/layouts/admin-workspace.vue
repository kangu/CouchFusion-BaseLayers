<script setup lang="ts">
import SidebarNavigation from "#admin-workspace/app/components/SidebarNavigation.vue";
import { useSidebarNavigation } from "#admin-workspace/app/composables/useSidebarNavigation";
import "#admin-workspace/app/assets/css/ledger.css";

const appConfig = useAppConfig();
const nuxtApp = useNuxtApp();
const authStore = useAuthStore();
const { user } = storeToRefs(authStore);

const adminWorkspaceConfig = computed(() => (appConfig.adminWorkspace ?? {}) as { themeClass?: string; footerText?: string; brandName?: string; siteName?: string });
const themeClass = computed(() =>
  typeof adminWorkspaceConfig.value.themeClass === "string"
    ? adminWorkspaceConfig.value.themeClass
    : "",
);
const { isLedgerTheme } = useAdminWorkspaceTheme();
/**
 * Accent classes per theme. The neutral set is what the shell renders by default, so Ledger never
 * flashes the classic orange before `ledger.css` applies (Ledger recolours from its own tokens).
 * Each set is complete, so no two colour utilities compete on one element.
 */
const NEUTRAL_ACCENT = {
  focusRing: "focus:ring-gray-400",
  avatar: "bg-gray-100 text-gray-700",
  menuIcon: "text-gray-500",
};
const CLASSIC_ACCENT = {
  focusRing: "focus:ring-orange-500",
  avatar: "bg-gradient-to-br from-orange-400 to-orange-600 text-white shadow-sm",
  menuIcon: "text-orange-500",
};
const accent = computed(() => (isLedgerTheme.value ? NEUTRAL_ACCENT : CLASSIC_ACCENT));
const brandName = computed(() => adminWorkspaceConfig.value.brandName ?? "Admin Workspace");
const siteName = computed(() => adminWorkspaceConfig.value.siteName ?? brandName.value);
const footerText = computed(
  () => adminWorkspaceConfig.value.footerText ?? `© ${new Date().getFullYear()} ${brandName.value}`,
);
const SIDEBAR_COLLAPSED_STORAGE_KEY = "adminWorkspace.sidebarCollapsed";
const SIDEBAR_PREPAINT_CLASS = "aw-sidebar-precollapsed";
const hasSiteLogo = computed(() => Boolean(nuxtApp.vueApp.component("SiteLogo")));
const hasToastNotification = computed(() => Boolean(nuxtApp.vueApp.component("ToastNotification")));
const userInitial = computed(() => {
  const username = (user.value?.name ?? "").trim();
  return username ? username.charAt(0).toUpperCase() : "U";
});

/**
 * localStorage is the only source of truth. It is unavailable during SSR, so both server and
 * client start expanded (keeping hydration in sync) and `onMounted` applies the stored value.
 * The head script below paints the collapsed shell before hydration to avoid a flash.
 */
const readSidebarCollapsedPreference = (): boolean => {
  if (!import.meta.client) {
    return false;
  }

  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

const sidebarCollapsed = ref(false);
const sidebarToggleLabel = computed(() => (
  sidebarCollapsed.value ? "Expand sidebar" : "Collapse sidebar"
));

const persistSidebarCollapsedPreference = (value: boolean) => {
  if (!import.meta.client) {
    return;
  }

  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, value ? "true" : "false");
  } catch {
    // Ignore storage failures; the interactive state still works for this session.
  }
};

useHead({
  script: [
    {
      key: "admin-workspace-sidebar-preference",
      // Runs on the first document parse only: on client-side navigation the document is already
      // loaded, so re-running would re-add the class after `onMounted` removed it.
      innerHTML: `;(function(){try{if(document.readyState==='loading'&&localStorage.getItem('${SIDEBAR_COLLAPSED_STORAGE_KEY}')==='true'){document.documentElement.classList.add('${SIDEBAR_PREPAINT_CLASS}');}}catch(error){}})();`,
      tagPosition: "head",
    },
  ],
});

useHead(() => ({ link: isLedgerTheme.value ? LEDGER_FONT_LINKS : [] }));


const {
  sections: navigationSections,
  mobileMenuOpen,
  toggleMobileMenu,
  closeMobileMenu,
} = useSidebarNavigation({
  hasRole: (role) => authStore.hasRole(role),
});

const route = useRoute();
const FOLD_SECTION_MIN_ITEMS = 4;

type NavigationSection = (typeof navigationSections.value)[number];

/** Ledger folds long sections (or ones marked `fold`) into one sidebar link and shows their pages as tabs. */
const isFoldedSection = (section: NavigationSection) =>
  section.fold === true ? section.items.length > 0 : section.items.length >= FOLD_SECTION_MIN_ITEMS;

/**
 * Ledger: sections without a `group` share one untitled list. Both themes: sections with a
 * `group` are listed together under the group name, where the group first appears.
 */
const sidebarSections = computed(() => {
  const blocks: Array<{ id: string; title: string; items: NavigationSection["items"] }> = [];
  const blockFor = (id: string, title: string) => {
    let block = blocks.find((item) => item.id === id);
    if (!block) {
      block = { id, title, items: [] };
      blocks.push(block);
    }
    return block;
  };

  for (const section of navigationSections.value) {
    const first = section.items[0];
    const items =
      isLedgerTheme.value && first && isFoldedSection(section)
        ? [{ ...first, label: section.title, activeRoutes: section.items.map((item) => item.route) }]
        : section.items;
    const block = section.group
      ? blockFor(`aw-group-${section.group.toLowerCase().replace(/\s+/g, "-")}`, section.group)
      : isLedgerTheme.value
        ? blockFor("aw-main", "")
        : blockFor(section.id, section.title);
    block.items.push(...items);
  }

  // The untitled main list always comes first.
  return blocks.filter((block) => block.items.length).sort((a, b) => Number(b.id === "aw-main") - Number(a.id === "aw-main"));
});

/** Section and item owning the current route (longest matching item route wins). */
const currentNavigation = computed(() => {
  let match: { section: (typeof navigationSections.value)[number]; item: (typeof navigationSections.value)[number]["items"][number] } | null = null;
  for (const section of navigationSections.value) {
    for (const item of section.items) {
      const matches = route.path === item.route || route.path.startsWith(`${item.route}/`);
      if (matches && (!match || item.route.length > match.item.route.length)) {
        match = { section, item };
      }
    }
  }
  return match;
});
const sectionTabs = computed(() => {
  const section = currentNavigation.value?.section;
  return isLedgerTheme.value && section && section.items.length > 1 && isFoldedSection(section) ? section.items : [];
});
const headerTitleOverride = useAdminWorkspaceHeaderState();
/** Page-provided title, else the folded section title, else the navigation label. */
const headerTitle = computed(() => {
  if (headerTitleOverride.value && headerTitleOverride.value.path === route.path && headerTitleOverride.value.title) {
    return headerTitleOverride.value.title;
  }
  if (!currentNavigation.value) {
    return "";
  }
  return sectionTabs.value.length ? currentNavigation.value.section.title : currentNavigation.value.item.label;
});
/** Page-provided parent; when set, the header reads `← Parent / Title`. */
const headerParent = computed(() => (
  headerTitleOverride.value && headerTitleOverride.value.path === route.path ? headerTitleOverride.value.parent : null
));
const brandInitial = computed(() => brandName.value.trim().charAt(0).toUpperCase());

const profileMenuOpen = ref(false);
const profileMenuRef = ref<HTMLElement | null>(null);

const closeProfileMenu = () => {
  profileMenuOpen.value = false;
};

const toggleProfileMenu = () => {
  profileMenuOpen.value = !profileMenuOpen.value;
};

const toggleSidebarCollapsed = () => {
  sidebarCollapsed.value = !sidebarCollapsed.value;
  persistSidebarCollapsedPreference(sidebarCollapsed.value);
};

/** ⌘\ or Ctrl+\ toggles the sidebar, as in most editors. */
const handleSidebarShortcut = (event: KeyboardEvent) => {
  if (event.key === "\\" && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    toggleSidebarCollapsed();
  }
};
onMounted(() => window.addEventListener("keydown", handleSidebarShortcut));
onBeforeUnmount(() => window.removeEventListener("keydown", handleSidebarShortcut));

const handleEditProfile = async () => {
  closeProfileMenu();
  await navigateTo("/profile");
};

const handleLogout = async () => {
  try {
    await authStore.logout();
  } finally {
    closeProfileMenu();
    await navigateTo("/");
  }
};

onMounted(() => {
  const handleKeydown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && mobileMenuOpen.value) {
      closeMobileMenu();
    }
  };

  document.addEventListener("keydown", handleKeydown);

  onUnmounted(() => {
    document.removeEventListener("keydown", handleKeydown);
    document.body.classList.remove("overflow-hidden");
  });
});

onMounted(() => {
  const handleClickOutside = (event: MouseEvent) => {
    if (
      profileMenuOpen.value &&
      profileMenuRef.value &&
      !profileMenuRef.value.contains(event.target as Node)
    ) {
      closeProfileMenu();
    }
  };

  const handleEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      closeProfileMenu();
    }
  };

  document.addEventListener("click", handleClickOutside);
  document.addEventListener("keydown", handleEscape);

  onUnmounted(() => {
    document.removeEventListener("click", handleClickOutside);
    document.removeEventListener("keydown", handleEscape);
  });
});

onMounted(async () => {
  sidebarCollapsed.value = readSidebarCollapsedPreference();
  persistSidebarCollapsedPreference(sidebarCollapsed.value);
  try {
    await nextTick();
  } finally {
    document.documentElement.classList.remove(SIDEBAR_PREPAINT_CLASS);
  }
});
</script>

<template>
  <div
    class="aw-shell min-h-screen bg-gray-50"
    :class="[themeClass, { 'aw-theme-ledger': isLedgerTheme, 'aw-sidebar-collapsed': sidebarCollapsed }]"
  >
    <aside
      class="aw-sidebar relative z-40 hidden lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:flex-col transition-[width] duration-300 ease-out"
      :class="sidebarCollapsed ? 'lg:w-[4.5rem]' : 'lg:w-64'"
    >
      <div
        class="aw-sidebar-surface flex flex-col flex-grow bg-white border-r border-gray-200 transition-[border-radius,box-shadow] duration-300 ease-out"
        :class="sidebarCollapsed ? 'overflow-visible shadow-[18px_0_40px_-32px_rgba(15,23,42,0.45)]' : 'overflow-y-auto'"
      >
        <div
          class="aw-sidebar-brand relative flex h-16 items-center border-b border-gray-200 transition-all duration-300 ease-out"
          :class="sidebarCollapsed ? 'justify-center px-3 py-4' : 'justify-between px-6 py-4'"
        >
          <div
            class="flex min-w-0 items-center"
            :class="sidebarCollapsed ? 'hidden' : ''"
          >
            <div
              class="h-8 min-w-0 rounded-sm flex items-center justify-center transition-all duration-300 ease-out"
              :class="sidebarCollapsed ? 'mr-0 w-10 overflow-hidden' : 'mr-3'"
            >
              <component
                :is="'SiteLogo'"
                v-if="hasSiteLogo"
                :site-name="siteName"
              />
              <span
                v-else-if="isLedgerTheme"
                class="aw-brand flex min-w-0 items-center"
              >
                <span class="aw-brand-mark" aria-hidden="true">{{ brandInitial }}</span>
                <span class="aw-sidebar-brand-text truncate">{{ brandName }}</span>
              </span>
              <span
                v-else
                class="aw-sidebar-brand-text truncate text-sm font-semibold text-gray-800 transition-all duration-200"
                :class="sidebarCollapsed ? 'w-0 opacity-0' : 'opacity-100'"
              >
                {{ brandName }}
              </span>
            </div>
          </div>
          <button
            type="button"
            class="aw-sidebar-collapse-toggle inline-flex h-8 w-8 flex-none items-center justify-center rounded-md text-gray-500 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
            :aria-label="sidebarToggleLabel"
            :title="`${sidebarToggleLabel} (⌘\\ / Ctrl+\\)`"
            :aria-pressed="sidebarCollapsed"
            @click="toggleSidebarCollapsed"
          >
            <!-- A panel icon, not a chevron: it shows/hides the sidebar and must not read as "back". -->
            <svg class="h-[1.125rem] w-[1.125rem]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
              <path d="M9.5 4.5v15" />
              <path v-if="sidebarCollapsed" d="M13.5 10l2 2-2 2" />
              <path v-else d="M15.5 10l-2 2 2 2" />
            </svg>
          </button>
        </div>

        <nav
          class="aw-sidebar-nav flex-1 transition-all duration-300 ease-out"
          :class="sidebarCollapsed ? 'overflow-visible px-3 py-5' : 'overflow-y-auto px-4 py-6'"
        >
          <SidebarNavigation
            :sections="sidebarSections"
            :collapsed="sidebarCollapsed"
          />
        </nav>

        <div
          class="aw-sidebar-footer border-t border-gray-200 transition-all duration-300 ease-out"
          :class="sidebarCollapsed ? 'px-3 py-3' : 'px-6 py-4'"
        >
          <p
            class="aw-sidebar-footer-text truncate text-xs text-gray-400 transition-all duration-200"
            :class="sidebarCollapsed ? 'opacity-0' : 'opacity-100'"
          >
            {{ footerText }}
          </p>
        </div>
      </div>
    </aside>

    <Transition
      enter-active-class="transition-all duration-300 ease-out"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition-all duration-300 ease-in"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="mobileMenuOpen"
        class="aw-mobile-overlay fixed inset-0 z-50 lg:hidden"
      >
        <div
          class="aw-mobile-backdrop fixed inset-0 bg-black bg-opacity-50"
          @click="closeMobileMenu"
        />

        <Transition
          enter-active-class="transition-transform duration-300 ease-out"
          enter-from-class="-translate-x-full"
          enter-to-class="translate-x-0"
          leave-active-class="transition-transform duration-300 ease-in"
          leave-from-class="translate-x-0"
          leave-to-class="-translate-x-full"
        >
          <div class="aw-mobile-panel relative flex flex-col w-full h-full bg-white shadow-xl">
            <div class="aw-mobile-panel-brand flex items-center justify-between p-6 border-b border-gray-200">
              <div class="flex items-center">
                <component
                  :is="'SiteLogo'"
                  v-if="hasSiteLogo"
                  :site-name="siteName"
                />
                <span
                  v-else
                  class="text-sm font-semibold text-gray-800"
                >
                  {{ brandName }}
                </span>
              </div>
              <button
                class="p-2 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 focus:outline-none focus:ring-2"
                :class="accent.focusRing"
                aria-label="Close menu"
                @click="closeMobileMenu"
              >
                <svg
                  class="h-6 w-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            <nav class="aw-mobile-nav flex-1 px-6 py-6 overflow-y-auto">
              <SidebarNavigation
                :sections="sidebarSections"
                variant="mobile"
                @navigate="closeMobileMenu"
              />
            </nav>

            <div class="aw-mobile-footer px-6 py-4 border-t border-gray-200">
              <p class="aw-mobile-footer-text text-xs text-gray-400">
                {{ footerText }}. All rights reserved.
              </p>
            </div>
          </div>
        </Transition>
      </div>
    </Transition>

    <div
      class="aw-main flex flex-col min-h-screen transition-[margin] duration-300 ease-out"
      :class="sidebarCollapsed ? 'lg:ml-[4.5rem]' : 'lg:ml-64'"
    >
      <header class="aw-header bg-white shadow-sm border-b border-gray-200 lg:static lg:overflow-y-visible">
        <div class="max-w-7xl mx-auto px-4">
          <div class="relative flex justify-between h-16">
            <div class="absolute inset-y-0 left-0 flex items-center lg:hidden">
              <button
                class="inline-flex items-center justify-center p-2 rounded-md text-gray-400 hover:text-gray-500 hover:bg-gray-100"
                @click="toggleMobileMenu"
              >
                <span class="sr-only">Open main menu</span>
                <svg
                  class="h-6 w-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M4 6h16M4 12h16M4 18h16"
                  />
                </svg>
              </button>
            </div>

            <div class="flex-1 flex items-center justify-center px-2 sm:ml-2 lg:justify-start">
              <div class="max-w-[calc(100vw-10rem)] w-full lg:max-w-md">
                <nav
                  v-if="headerParent"
                  class="aw-header-crumb"
                  aria-label="Breadcrumb"
                >
                  <NuxtLink
                    :to="headerParent.to"
                    class="aw-header-back"
                    :aria-label="`Back to ${headerParent.label}`"
                    :title="`Back to ${headerParent.label}`"
                  >
                    <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" /></svg>
                  </NuxtLink>
                  <NuxtLink
                    :to="headerParent.to"
                    class="aw-header-parent"
                  >
                    {{ headerParent.label }}
                  </NuxtLink>
                  <span class="aw-header-sep" aria-hidden="true">/</span>
                  <h1 class="aw-header-title truncate">{{ headerTitle }}</h1>
                </nav>
                <h1
                  v-else-if="isLedgerTheme && headerTitle"
                  class="aw-header-title truncate"
                >
                  {{ headerTitle }}
                </h1>
              </div>
            </div>

            <!-- Optional page-owned action, centered independently of the title/profile widths. -->
            <div id="aw-header-center" class="aw-header-center" />

            <div class="absolute inset-y-0 right-0 flex items-center pr-2 sm:static sm:inset-auto sm:ml-6 sm:pr-0">
              <div
                id="aw-header-actions"
                class="aw-header-actions"
              />
              <div
                ref="profileMenuRef"
                class="relative ml-3"
              >
                <button
                  type="button"
                  class="aw-header-profile-trigger flex items-center justify-center rounded-full bg-white text-sm focus:outline-none focus:ring-2 focus:ring-offset-2 overflow-hidden h-9 w-9"
                  :class="accent.focusRing"
                  aria-label="User menu"
                  aria-haspopup="true"
                  :aria-expanded="profileMenuOpen"
                  @click="toggleProfileMenu"
                >
                  <div
                    class="h-full w-full rounded-full flex items-center justify-center font-semibold"
                    :class="accent.avatar"
                  >
                    {{ userInitial }}
                  </div>
                </button>

                <Transition
                  enter-active-class="transition ease-out duration-150"
                  enter-from-class="opacity-0 -translate-y-2"
                  enter-to-class="opacity-100 translate-y-0"
                  leave-active-class="transition ease-in duration-100"
                  leave-from-class="opacity-100 translate-y-0"
                  leave-to-class="opacity-0 -translate-y-2"
                >
                  <div
                    v-if="profileMenuOpen"
                    class="aw-header-profile-menu absolute right-0 z-20 mt-3 w-48 origin-top-right rounded-lg border border-gray-200 bg-white shadow-lg focus:outline-none"
                    role="menu"
                  >
                    <div class="py-1">
                      <button
                        type="button"
                        class="flex w-full items-center px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                        role="menuitem"
                        @click="handleEditProfile"
                      >
                        <Icon
                          name="mdi:account-edit"
                          class="mr-3 h-4 w-4"
                          :class="accent.menuIcon"
                        />
                        Edit Profile
                      </button>
                      <button
                        type="button"
                        class="flex w-full items-center px-4 py-2 text-sm text-red-600 hover:bg-red-50"
                        role="menuitem"
                        @click="handleLogout"
                      >
                        <Icon
                          name="mdi:logout"
                          class="mr-3 h-4 w-4"
                        />
                        Log Out
                      </button>
                    </div>
                  </div>
                </Transition>
              </div>
            </div>
          </div>
        </div>
      </header>

      <nav
        v-if="sectionTabs.length"
        class="aw-section-tabs"
        :aria-label="`${currentNavigation?.section.title} pages`"
      >
        <NuxtLink
          v-for="tab in sectionTabs.filter((item) => item.tab !== 'action')"
          :key="tab.route"
          :to="tab.route"
          class="aw-section-tab"
          :class="{ 'aw-section-tab-active': tab.route === currentNavigation?.item.route }"
          :aria-current="tab.route === currentNavigation?.item.route ? 'page' : undefined"
        >
          {{ tab.label }}
        </NuxtLink>
        <span v-if="sectionTabs.some((item) => item.tab === 'action')" class="aw-section-tabs-actions">
          <NuxtLink
            v-for="tab in sectionTabs.filter((item) => item.tab === 'action')"
            :key="tab.route"
            :to="tab.route"
            class="aw-section-tab-action"
            :class="{ 'aw-section-tab-action-active': tab.route === currentNavigation?.item.route }"
            :aria-current="tab.route === currentNavigation?.item.route ? 'page' : undefined"
          >
            <Icon :name="tab.icon || 'mdi:plus'" size="1rem" />
            {{ tab.label }}
          </NuxtLink>
        </span>
      </nav>

      <main class="aw-content flex-1 overflow-y-auto focus:outline-none bg-gray-50">
        <div class="aw-content-inner py-6">
          <div class="aw-content-container max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <slot />
          </div>
        </div>
      </main>
    </div>

    <component
      :is="'ToastNotification'"
      v-if="hasToastNotification"
    />
  </div>
</template>

<style scoped>
@media (min-width: 1024px) {
  :global(html.aw-sidebar-precollapsed) .aw-sidebar {
    width: 4.5rem;
    transition: none !important;
  }

  :global(html.aw-sidebar-precollapsed) .aw-main {
    margin-left: 4.5rem;
    transition: none !important;
  }

  :global(html.aw-sidebar-precollapsed) .aw-sidebar-surface,
  :global(html.aw-sidebar-precollapsed) .aw-sidebar-nav,
  :global(html.aw-sidebar-precollapsed) .aw-sidebar-brand,
  :global(html.aw-sidebar-precollapsed) .aw-sidebar-footer {
    transition: none !important;
  }

  :global(html.aw-sidebar-precollapsed) .aw-sidebar-surface,
  :global(html.aw-sidebar-precollapsed) .aw-sidebar-nav {
    overflow: visible;
  }

  :global(html.aw-sidebar-precollapsed) .aw-sidebar-brand {
    justify-content: center;
    padding: 1rem 0.75rem;
  }

  :global(html.aw-sidebar-precollapsed) .aw-sidebar-brand > div,
  :global(html.aw-sidebar-precollapsed) .aw-sidebar-footer-text,
  :global(html.aw-sidebar-precollapsed) :deep(.aw-nav-section-title),
  :global(html.aw-sidebar-precollapsed) :deep(.aw-nav-label) {
    clip: rect(0 0 0 0);
    height: 1px;
    opacity: 0;
    overflow: hidden;
    position: absolute;
    white-space: nowrap;
    width: 1px;
  }

  :global(html.aw-sidebar-precollapsed) .aw-sidebar-nav {
    padding: 1.25rem 0.75rem;
  }

  :global(html.aw-sidebar-precollapsed) .aw-sidebar-footer {
    padding: 0.75rem;
  }

  :global(html.aw-sidebar-precollapsed) :deep(.aw-nav-items) {
    display: grid;
    gap: 0.5rem;
  }

  :global(html.aw-sidebar-precollapsed) :deep(.aw-nav-link-desktop) {
    border-radius: 1rem;
    justify-content: center;
    padding: 0.75rem 0;
  }

  :global(html.aw-sidebar-precollapsed) :deep(.aw-nav-icon-desktop) {
    height: 1.5rem;
    margin-right: 0;
    width: 1.5rem;
  }
}

</style>

<style scoped>
.aw-header-crumb { display: flex; align-items: center; gap: 0.5rem; min-width: 0; }
.aw-header-back {
  display: inline-flex; flex: none; align-items: center; justify-content: center;
  width: 2rem; height: 2rem; border: 1px solid rgb(229 231 235); border-radius: 0.5rem;
  color: rgb(55 65 81); background: #fff; transition: border-color 150ms, color 150ms;
}
.aw-header-back:hover, .aw-header-back:focus-visible { border-color: rgb(156 163 175); color: rgb(17 24 39); outline: none; }
.aw-header-parent { flex: none; color: rgb(75 85 99); font-size: 0.9375rem; text-decoration: none; white-space: nowrap; }
.aw-header-parent:hover { color: rgb(17 24 39); text-decoration: underline; text-underline-offset: 3px; }
.aw-header-sep { flex: none; color: rgb(209 213 219); }
.aw-header-crumb .aw-header-title { min-width: 0; }
@media (max-width: 639px) { .aw-header-parent, .aw-header-sep { display: none; } }
.aw-header-center { position: absolute; inset-inline-start: 50%; top: 50%; transform: translate(-50%, -50%); }
.aw-header-center:empty { display: none; }
@media (max-width: 639px) {
  .aw-header-center { inset-inline-start: auto; inset-inline-end: 3.5rem; transform: translateY(-50%); }
}
</style>
