/** @vitest-environment jsdom */

import { describe, expect, it, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import ContentDocument from "../../app/components/runtime/content/Content.vue";
import type { HastElement, HastRoot, HastText } from "../../app/components/runtime/content/types";

const LinkCard = defineComponent({
  name: "TestLinkCard",
  inheritAttrs: false,
  props: {
    title: { type: String, default: undefined },
    href: { type: String, default: undefined },
    action: { type: Object, default: undefined },
  },
  setup(props) {
    return () =>
      h("article", { class: "link-card" }, [
        h("h2", props.title ?? ""),
        props.href ? h("a", { class: "card-link", href: props.href }, "Card link") : null,
        ...(props.action?.href
          ? [h("a", { class: "action-link", href: props.action.href }, "Action")]
          : []),
      ]);
  },
});

const textNode = (value: string): HastText => ({
  type: "text",
  value,
});

const elementNode = (
  tagName: string,
  properties: Record<string, unknown> = {},
  children: HastElement["children"] = [],
): HastElement => ({
  type: "element",
  tagName,
  properties,
  children,
});

const anchor = (properties: Record<string, unknown>, label: string): HastElement =>
  elementNode("a", properties, [textNode(label)]);

describe("Content runtime href sanitization", () => {
  beforeEach(() => {
    const i18n = { defaultLocale: "en", locales: ["en", "fr"] };
    const runtimeConfig = {
      dbLoginPrefix: "test-safe-href-runtime",
      content: { i18n },
      public: { content: { i18n } },
    };
    (globalThis as any).useRuntimeConfig = () => runtimeConfig;
    (globalThis as any).useAppConfig = () => ({ content: {} });
    (globalThis as any).useRoute = () => ({ path: "/fr/page" });
  });

  it("strips unsafe HTML hrefs after bound JSON props are parsed", async () => {
    const body: HastRoot = {
      type: "root",
      children: [
        anchor({ href: "javascript:alert(1)" }, "Direct unsafe"),
        anchor({ ":href": '"javascript:alert(2)"' }, "Bound unsafe"),
        anchor({ ":href": '"javascript:alert(3)"', title: "Safe title" }, "Bound unsafe object"),
        anchor({ href: "https://example.com/ok" }, "Safe external"),
        anchor({ href: "/local" }, "Safe local"),
        anchor({ href: "#contact" }, "Safe fragment"),
      ],
    };

    const wrapper = mount(ContentDocument, {
      props: {
        value: { id: "safe-href-html", body },
      },
    });
    await flushPromises();

    const anchors = wrapper.findAll("a");
    expect(anchors).toHaveLength(6);
    for (const index of [0, 1, 2]) {
      expect(anchors[index]!.attributes("href")).toBeUndefined();
    }
    expect(anchors[3]!.attributes("href")).toBe("https://example.com/ok");
    expect(anchors[4]!.attributes("href")).toBe("/local");
    expect(anchors[5]!.attributes("href")).toBe("#contact");
  });

  it("strips unsafe hrefs from component objects before rendering", async () => {
    const body: HastRoot = {
      type: "root",
      children: [
        elementNode("link-card", {
          title: "Safe",
          href: "javascript:alert(1)",
          ":action": '{"href":"javascript:alert(2)","label":"Act"}',
        }),
        elementNode("link-card", {
          title: "Mixed",
          ":action": '{"href":"https://example.com/ok","label":"Act"}',
        }),
      ],
    };

    const wrapper = mount(ContentDocument, {
      props: {
        value: { id: "safe-href-card", body },
        components: { "link-card": LinkCard },
      },
    });
    await flushPromises();

    const cards = wrapper.findAll("article.link-card");
    expect(cards).toHaveLength(2);
    expect(cards[0]!.find("a.card-link").exists()).toBe(false);
    expect(cards[0]!.find("a.action-link").exists()).toBe(false);
    expect(cards[1]!.find("a.action-link").attributes("href")).toBe("https://example.com/ok");
  });

  it("sanitizes URLs introduced by locale prop merging", async () => {
    const i18nProps = JSON.stringify({
      locales: {
        fr: {
          props: {
            href: "javascript:alert(1)",
            action: { href: "javascript:alert(2)" },
          },
        },
      },
    });
    const body: HastRoot = {
      type: "root",
      children: [
        anchor(
          {
            href: "/safe-default",
            __contentI18n: JSON.stringify({
              locales: {
                fr: { props: { href: "javascript:alert(1)" } },
              },
            }),
          },
          "Localized anchor",
        ),
        elementNode("link-card", {
          href: "/safe-default",
          ":action": '{"href":"/safe-action"}',
          __contentI18n: i18nProps,
        }),
      ],
    };

    const wrapper = mount(ContentDocument, {
      props: {
        value: { id: "safe-href-i18n", body },
        locale: "fr",
        components: { "link-card": LinkCard },
      },
    });
    await flushPromises();

    const anchorEl = wrapper.find("a");
    expect(anchorEl.attributes("href")).toBeUndefined();

    const card = wrapper.find("article.link-card");
    expect(card.find("a.card-link").exists()).toBe(false);
    expect(card.find("a.action-link").exists()).toBe(false);
  });

  it("keeps safe localized URLs", async () => {
    const body: HastRoot = {
      type: "root",
      children: [
        anchor(
          {
            href: "/default",
            __contentI18n: JSON.stringify({
              locales: {
                fr: { props: { href: "/fr/page" } },
              },
            }),
          },
          "Localized safe anchor",
        ),
      ],
    };

    const wrapper = mount(ContentDocument, {
      props: {
        value: { id: "safe-href-i18n-ok", body },
        locale: "fr",
      },
    });
    await flushPromises();

    expect(wrapper.find("a").attributes("href")).toBe("/fr/page");
  });
});
