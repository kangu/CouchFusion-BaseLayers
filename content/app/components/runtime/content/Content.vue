<script lang="ts">
import {
    Fragment,
    computed,
    defineAsyncComponent,
    defineComponent,
    h,
    resolveComponent,
    toRaw,
} from "vue";
import type { AsyncComponentLoader, PropType, VNodeChild } from "vue";
import { useRoute, useRuntimeConfig } from "#imports";
import { kebabCase, pascalCase } from "./utils/case";
import { toHast } from "minimark/hast";
import type { MinimarkTree } from "minimark";
import type {
    ComponentResolverMap,
    GlobalComponentResolverEntry,
    HastElement,
    HastNode,
    HastRoot,
    HastText,
    Renderable,
} from "./types";
import { HTML_TAGS } from "./utils/htmlTags";
import { sanitizeHrefProps } from "#content/utils/safe-href";
import {
    CONTENT_NODE_I18N_KEY,
    mergeLocalizedValue,
    normalizeLocaleCode,
    parseNodeI18nState,
    resolveContentI18nConfig,
    resolveContentLocalePath,
} from "#content/utils/i18n";

const renderFunctions = ["render", "ssrRender", "__ssrInlineRender"] as const;

type RenderContext = {
    tags: Record<string, unknown>;
    resolvers: ComponentResolverMap;
    globalComponents: Record<string, GlobalComponentResolverEntry>;
    locale: string;
    defaultLocale: string;
    i18nEnabled: boolean;
};

type SlotRenderer = {
    name: string;
    children: VNodeChild[];
    nestedSlots: Record<string, () => VNodeChild[]>;
};

type SlotDefinition = { __slot: SlotRenderer };

type RenderedChildren = {
    nodes: VNodeChild[];
    slots: Record<string, () => VNodeChild[]>;
};

type NodeRenderResult =
    | VNodeChild
    | VNodeChild[]
    | SlotDefinition
    | null;

const isSlotDefinition = (value: unknown): value is SlotDefinition => {
    return Boolean(
        value &&
        typeof value === "object" &&
        "__slot" in (value as Record<string, unknown>),
    );
};

function getNodeTag(node: HastElement) {
    return (
        (node.tag as string | undefined) ??
        (node.tagName as string | undefined) ??
        (node as unknown as { name?: string }).name ??
        ""
    );
}

function getNodeProps(node: HastElement) {
    const raw =
        (node.props as Record<string, unknown> | undefined) ??
        (node.properties as Record<string, unknown> | undefined) ??
        {};
    return raw;
}

function shouldIgnoreMap(node: HastElement) {
    const props = getNodeProps(node);
    return typeof props.__ignoreMap !== "undefined";
}

function mapTagName(
    tag: string,
    node: HastElement,
    tags: RenderContext["tags"],
) {
    if (!tag || shouldIgnoreMap(node)) {
        return tag;
    }

    const mapped = tags[tag] ?? tags[pascalCase(tag)] ?? tags[kebabCase(tag)];

    return mapped ?? tag;
}

function normalizeClass(value: unknown) {
    if (Array.isArray(value)) {
        return value.filter(Boolean).join(" ");
    }
    return value;
}

const JSON_NUMBER_PATTERN = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

const isLikelyJsonString = (value: string) => {
    if (!value.length || value === "undefined") {
        return false;
    }
    const first = value[0];
    if (first === "{" || first === "[" || first === '"') {
        return true;
    }
    return (
        value === "true" ||
        value === "false" ||
        value === "null" ||
        JSON_NUMBER_PATTERN.test(value)
    );
};

function normalizeProps(
    raw: Record<string, unknown>,
    localeContext: Pick<RenderContext, "locale" | "defaultLocale" | "i18nEnabled">,
) {
    const props = { ...raw };
    const boundEntries: Record<string, unknown> = {};
    const rawNodeI18n = props[CONTENT_NODE_I18N_KEY];

    if ("__ignoreMap" in props) {
        delete props.__ignoreMap;
    }
    delete props[CONTENT_NODE_I18N_KEY];

    for (const key of Object.keys(props)) {
        if (key.startsWith("__builder")) {
            delete props[key];
            continue;
        }
        if (key.startsWith("__content")) {
            delete props[key];
            continue;
        }
        if (key.startsWith(":") && key.length > 1) {
            const targetKey = key.slice(1);
            const value = props[key];

            if (typeof value === "string") {
                const trimmed = value.trim();
                if (!trimmed.length || trimmed === "undefined") {
                    delete props[key];
                    continue;
                }

                if (!isLikelyJsonString(trimmed)) {
                    boundEntries[targetKey] = value;
                    delete props[key];
                    continue;
                }

                try {
                    boundEntries[targetKey] = JSON.parse(trimmed);
                } catch (error) {
                    const reason =
                        error instanceof Error
                            ? error.message
                            : String(error);
                    const incompleteJson =
                        reason.includes("Unexpected end of JSON input");
                    if (!incompleteJson) {
                        console.warn(
                            `[content-layer] Failed to parse bound prop JSON: ${targetKey} (${reason})`,
                        );
                    }
                    boundEntries[targetKey] = value;
                }
            } else {
                boundEntries[targetKey] = value;
            }

            delete props[key];
        }
    }

    if ("className" in props && !("class" in props)) {
        props.class = props.className;
    }
    if ("class" in props) {
        props.class = normalizeClass(props.class);
    }
    if ("style" in props && Array.isArray(props.style)) {
        props.style = props.style.join(";");
    }

    delete props.className;

    if (Object.keys(boundEntries).length > 0) {
        Object.assign(props, boundEntries);
    }

    if (
        localeContext.i18nEnabled &&
        localeContext.locale !== localeContext.defaultLocale
    ) {
        const i18nState = parseNodeI18nState(rawNodeI18n);
        const localeState = i18nState.locales?.[localeContext.locale];
        const localeProps = localeState?.props;

        if (localeProps && typeof localeProps === "object") {
            for (const [rootKey, patchValue] of Object.entries(localeProps)) {
                props[rootKey] = mergeLocalizedValue(
                    props[rootKey],
                    patchValue,
                );
            }
        }
    }

    return props;
}

function normalizeComponent(candidate: unknown): unknown {
    if (!candidate) {
        return candidate;
    }

    if (typeof candidate === "object") {
        if (
            renderFunctions.some((fn) =>
                Object.hasOwnProperty.call(candidate, fn),
            )
        ) {
            return candidate;
        }
        if ("__asyncLoader" in (candidate as Record<string, unknown>)) {
            return candidate;
        }
        if ("setup" in (candidate as Record<string, unknown>)) {
            return defineAsyncComponent(() =>
                Promise.resolve(candidate as Renderable),
            );
        }
    }

    if (typeof candidate === "function") {
        return defineAsyncComponent(candidate as AsyncComponentLoader);
    }

    return candidate;
}

function resolveComponentReference(
    target: unknown,
    ctx: RenderContext,
): unknown {
    if (typeof target === "string") {
        const trimmed = target.trim();
        const lower = trimmed.toLowerCase();

        if (lower === "template") {
            return Fragment;
        }

        if (HTML_TAGS.has(lower)) {
            return lower;
        }

        const resolverEntry = ctx.resolvers[target];
        if (resolverEntry) {
            return resolveComponentReference(resolverEntry, ctx);
        }

        try {
            const resolved = resolveComponent(target, false);
            if (resolved && resolved !== target) {
                return normalizeComponent(resolved);
            }
        } catch {
            // ignore component resolution errors and fall back to raw tag
        }

        return target;
    }

    return normalizeComponent(target);
}

const warnedGlobalOverrideKeys = new Set<string>();

const safeStringify = (value: unknown): string => {
    try {
        return JSON.stringify(value);
    } catch {
        return String(value);
    }
};

const mergeGlobalAndLocalProps = (
    alias: string,
    globalDefaults: Record<string, unknown>,
    localProps: Record<string, unknown>,
) => {
    const merged = {
        ...globalDefaults,
        ...localProps,
    };

    const overriddenKeys: string[] = [];
    for (const [key, localValue] of Object.entries(localProps)) {
        if (!Object.hasOwn(globalDefaults, key)) {
            continue;
        }
        const globalValue = globalDefaults[key];
        if (safeStringify(globalValue) === safeStringify(localValue)) {
            continue;
        }
        overriddenKeys.push(key);
    }

    if (import.meta.dev && overriddenKeys.length > 0) {
        const warningId = `${alias}:${overriddenKeys.sort().join(",")}`;
        if (!warnedGlobalOverrideKeys.has(warningId)) {
            warnedGlobalOverrideKeys.add(warningId);
            console.warn(
                `[content-layer] Global component "${alias}" has local prop overrides (${overriddenKeys.join(
                    ", ",
                )}). Local overrides are allowed and take precedence.`,
            );
        }
    }

    return merged;
};

const resolveGlobalDefaultsForLocale = (
    entry: GlobalComponentResolverEntry,
    locale: string,
): Record<string, unknown> => {
    const shared = entry.defaultProps ?? {};
    const byLocale = entry.defaultPropsByLocale;
    if (!byLocale || typeof byLocale !== "object") {
        return shared;
    }
    const localeDefaults = byLocale[locale];
    if (!localeDefaults || typeof localeDefaults !== "object") {
        return shared;
    }
    return {
        ...shared,
        ...localeDefaults,
    };
};

function flattenNamedSlots(
    slots: Record<string, () => VNodeChild[]>,
): VNodeChild[] {
    return Object.values(slots).flatMap((renderer) => renderer());
}

function renderChildren(
    nodes: HastNode[] | undefined,
    ctx: RenderContext,
): RenderedChildren {
    const response: RenderedChildren = {
        nodes: [],
        slots: {},
    };

    if (!nodes?.length) {
        return response;
    }

    for (const node of nodes) {
        const output = renderNode(node, ctx);

        if (output === null || typeof output === "undefined") {
            continue;
        }

        if (Array.isArray(output)) {
            response.nodes.push(...output);
            continue;
        }

        if (isSlotDefinition(output)) {
            const { name, children, nestedSlots } = output.__slot;
            response.slots[name] = () => [
                ...children,
                ...flattenNamedSlots(nestedSlots),
            ];
            continue;
        }

        response.nodes.push(output);
    }

    return response;
}

const extractSlotName = (props: Record<string, unknown>): string | null => {
    for (const key of Object.keys(props)) {
        if (key === "v-slot" || key === "slot") {
            const value = props[key];
            if (typeof value === "string" && value.trim().length > 0) {
                return value.trim();
            }
            return "default";
        }
        if (key.startsWith("v-slot:")) {
            return key.slice(7) || "default";
        }
        if (key.startsWith("#")) {
            return key.slice(1) || "default";
        }
    }
    return null;
};

function mergeChildrenAndSlots(
    rendered: RenderedChildren,
): VNodeChild[] {
    return [
        ...rendered.nodes,
        ...flattenNamedSlots(rendered.slots),
    ];
}

function renderNode(
    node: HastNode,
    ctx: RenderContext,
): NodeRenderResult {
    if (!node) {
        return null;
    }

    if (node.type === "root") {
        return mergeChildrenAndSlots(renderChildren(node.children, ctx));
    }

    if (node.type === "text") {
        return (node as HastText).value ?? "";
    }

    if (node.type === "comment") {
        return null;
    }

    if (node.type === "element") {
        const element = node as HastElement;
        const rawTag = getNodeTag(element);
        const mapped = mapTagName(rawTag, element, ctx.tags);
        const globalEntry = ctx.globalComponents[rawTag] ?? null;
        const componentTarget = globalEntry?.component || mapped;
        const component = resolveComponentReference(componentTarget, ctx);
        const localProps = normalizeProps(getNodeProps(element), {
            locale: ctx.locale,
            defaultLocale: ctx.defaultLocale,
            i18nEnabled: ctx.i18nEnabled,
        });
        const globalDefaults = globalEntry
            ? resolveGlobalDefaultsForLocale(globalEntry, ctx.locale)
            : {};
        const mergedProps = globalEntry
            ? mergeGlobalAndLocalProps(
                  rawTag,
                  globalDefaults,
                  localProps,
              )
            : localProps;
        // Runs after bound JSON parsing and locale merging, so every URL prop
        // that reaches a component or HTML element has passed safeHref().
        const props = sanitizeHrefProps(mergedProps);
        const isTemplate =
            typeof rawTag === "string" && rawTag.toLowerCase() === "template";

        if (isTemplate) {
            const slotName = extractSlotName(props);
            const renderedTemplate = renderChildren(element.children, ctx);

            if (!slotName) {
                return mergeChildrenAndSlots(renderedTemplate);
            }

            return {
                __slot: {
                    name: slotName,
                    children: renderedTemplate.nodes,
                    nestedSlots: renderedTemplate.slots,
                },
            };
        }

        const children = renderChildren(element.children, ctx);
        const hasDefaultChildren = children.nodes.length > 0;
        const hasNamedSlots = Object.keys(children.slots).length > 0;
        const isIntrinsic =
            typeof component === "string" || component === Fragment;

        if (!hasDefaultChildren && !hasNamedSlots) {
            return h(component as any, props);
        }

        if (isIntrinsic) {
            const intrinsicChildren = mergeChildrenAndSlots(children);
            return intrinsicChildren.length
                ? h(component as any, props, intrinsicChildren)
                : h(component as any, props);
        }

        const slotObject: Record<string, () => VNodeChild[]> = {};

        if (hasDefaultChildren) {
            slotObject.default = () => children.nodes;
        }

        for (const [name, renderer] of Object.entries(children.slots)) {
            slotObject[name] = renderer;
        }

        if (Object.keys(slotObject).length === 0) {
            return h(component as any, props);
        }

        return h(component as any, props, slotObject);
    }

    if (node.children?.length) {
        return mergeChildrenAndSlots(renderChildren(node.children, ctx));
    }

    return null;
}

export default defineComponent({
    name: "Content",
    props: {
        value: {
            type: Object as PropType<Record<string, unknown>>,
            required: true,
        },
        excerpt: {
            type: Boolean,
            default: false,
        },
        tag: {
            type: String,
            default: "div",
        },
        components: {
            type: Object as PropType<Record<string, unknown>>,
            default: () => ({}),
        },
        data: {
            type: Object as PropType<Record<string, unknown>>,
            default: () => ({}),
        },
        class: {
            type: [String, Object] as PropType<
                string | Record<string, unknown>
            >,
            default: undefined,
        },
        componentResolvers: {
            type: Object as PropType<ComponentResolverMap>,
            default: () => ({}),
        },
        globalComponents: {
            type: Array as PropType<GlobalComponentResolverEntry[]>,
            default: () => ([]),
        },
        locale: {
            type: String,
            default: undefined,
        },
        defaultLocale: {
            type: String,
            default: undefined,
        },
    },
    setup(props, { slots }) {
        const debug = import.meta.dev || (import.meta as ImportMeta & { preview?: boolean }).preview;
        const runtimeConfig = useRuntimeConfig();
        const route = useRoute();
        const contentI18nConfig = computed(() =>
            resolveContentI18nConfig(
                (runtimeConfig.public?.content?.i18n ?? (import.meta.server ? runtimeConfig.content?.i18n : undefined)),
            ),
        );
        const resolvedDefaultLocale = computed(
            () =>
                normalizeLocaleCode(props.defaultLocale) ??
                contentI18nConfig.value.defaultLocale,
        );
        const resolvedLocale = computed(() => {
            const overrideLocale = normalizeLocaleCode(props.locale);
            if (
                overrideLocale &&
                contentI18nConfig.value.locales.includes(overrideLocale)
            ) {
                return overrideLocale;
            }

            const routePath =
                typeof route.path === "string" && route.path.length
                    ? route.path
                    : "/";
            return resolveContentLocalePath(
                routePath,
                contentI18nConfig.value,
            ).locale;
        });

        const body = computed<HastRoot | undefined>(() => {
            const value = props.value || {};
            let contentBody =
                (value.body as Record<string, unknown> | undefined) || value;

            if (props.excerpt && "excerpt" in value && value.excerpt) {
                contentBody = value.excerpt as Record<string, unknown>;
            }

            if (
                contentBody &&
                typeof (contentBody as Record<string, unknown>).type ===
                    "string"
            ) {
                const bodyType = (contentBody as Record<string, unknown>).type;
                if (bodyType === "minimal" || bodyType === "minimark") {
                    return toHast({
                        type: "minimark",
                        value: (contentBody as { value: MinimarkTree["value"] })
                            .value,
                    }) as unknown as HastRoot;
                }
                if (
                    bodyType === "root" &&
                    Array.isArray(
                        (contentBody as { children?: unknown[] }).children,
                    )
                ) {
                    return contentBody as unknown as HastRoot;
                }
            }

            return undefined;
        });

        const isEmpty = computed(() => !body.value?.children?.length);

        const data = computed(() => {
            const { body: _body, excerpt: _excerpt, ...rest } = props.value;
            return {
                ...rest,
                ...props.data,
            };
        });

        const tags = computed(() => toRaw(props.components));
        const resolvers = computed(() => toRaw(props.componentResolvers));
        const globalComponents = computed<
            Record<string, GlobalComponentResolverEntry>
        >(() => {
            const byId: Record<string, GlobalComponentResolverEntry> = {};
            for (const entry of props.globalComponents || []) {
                if (!entry || !entry.id || !entry.component) {
                    continue;
                }
                if (entry.enabled === false) {
                    continue;
                }
                byId[entry.id] = entry;
            }
            return byId;
        });

        return () => {
            const ctx: RenderContext = {
                tags: (tags.value || {}) as Record<string, unknown>,
                resolvers: (resolvers.value || {}) as ComponentResolverMap,
                globalComponents: globalComponents.value,
                locale: resolvedLocale.value,
                defaultLocale: resolvedDefaultLocale.value,
                i18nEnabled: contentI18nConfig.value.enabled,
            };

            if (!body.value || isEmpty.value) {
                const slotProps = {
                    body: body.value,
                    data: data.value,
                    "data-content-id": debug
                        ? (props.value as Record<string, unknown>).id
                        : undefined,
                };
                return slots.empty ? slots.empty(slotProps) : null;
            }

            const rootChildren = renderChildren(body.value.children, ctx);
            const renderedRootChildren = mergeChildrenAndSlots(rootChildren);
            const rootProps: Record<string, unknown> = {};
            if (props.class !== undefined) {
                rootProps.class = props.class;
            }
            if (debug && (props.value as Record<string, unknown>).id) {
                rootProps["data-content-id"] = (
                    props.value as Record<string, unknown>
                ).id;
            }

            return renderedRootChildren.length
                ? h(props.tag, rootProps, renderedRootChildren)
                : h(props.tag, rootProps);
        };
    },
});
</script>
