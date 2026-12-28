import { describe, expect, it } from "vitest";
import {
  findUnsafeHrefs,
  isHrefPropKey,
  safeHref,
  sanitizeHrefProps,
} from "#content/utils/safe-href";
import { sanitiseIncomingDocument } from "../server/utils/content-documents";

describe("safeHref", () => {
  it("allows http(s), mailto, root-relative paths and fragments", () => {
    expect(safeHref("https://example.com/docs?q=1#top")).toBe("https://example.com/docs?q=1#top");
    expect(safeHref(" http://example.com ")).toBe("http://example.com");
    expect(safeHref("mailto:hello@example.com")).toBe("mailto:hello@example.com");
    expect(safeHref("/install/macos")).toBe("/install/macos");
    expect(safeHref("/a/b?c=d#e")).toBe("/a/b?c=d#e");
    expect(safeHref("#contact")).toBe("#contact");
  });

  it("rejects dangerous schemes, protocol-relative URLs, backslashes and control characters", () => {
    for (const value of [
      "",
      "   ",
      null,
      undefined,
      42,
      "javascript:alert(1)",
      " JavaScript:alert(1)",
      "javascript:alert(1)\n",
      "java\tscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "ftp://example.com/file",
      "//evil.example/path",
      "///evil.example/path",
      "/\\evil.example/path",
      "https://example.com\\@evil.example",
      "https:example.com",
      "https://",
      "mailto:",
      "#",
      "relative/path",
      "page.html",
    ]) {
      expect(safeHref(value), String(value)).toBeNull();
    }
  });
});

describe("isHrefPropKey", () => {
  it("recognises URL-bearing prop names, bound prefixes and suffixes", () => {
    for (const key of [
      "href",
      "url",
      "uri",
      "src",
      "action",
      "formAction",
      "poster",
      "guide",
      "repo",
      "issues",
      "shareUrl",
      "imageUrl",
      "thumbnailHref",
      ":href",
      "v-bind:href",
      ":__contentI18n:href",
    ]) {
      expect(isHrefPropKey(key), key).toBe(true);
    }
  });

  it("ignores display text and unrelated props including link labels", () => {
    for (const key of ["link", "linkLabel", "title", "text", "label", "className", ""]) {
      expect(isHrefPropKey(key), key).toBe(false);
    }
  });
});

describe("findUnsafeHrefs", () => {
  it("finds unsafe URLs directly, in bound JSON props, nested values and i18n state", () => {
    const storedBody = [
      ["a", { href: "javascript:alert(1)" }, "bad"],
      ["hero-block", { ":button": '{"href":"javascript:alert(2)"}' }],
      ["hero-block", { ":platforms": '[{"guide":"javascript:alert(3)"},{"guide":"https://example.com/ok"}]' }],
      ["hero-block", { cards: [{ url: "data:text/html,bad" }, { url: "/safe" }] }],
      [
        "hero-block",
        {
          __contentI18n: JSON.stringify({
            locales: {
              fr: { props: { primaryButton: { href: "javascript:alert(4)" } } },
            },
          }),
        },
      ],
      ["team-card", { link: "not a url, just display text" }],
    ];

    const issues = findUnsafeHrefs(storedBody);
    expect(issues.map((issue) => issue.path)).toEqual([
      "[0][1].href",
      '[1][1][":button"].href',
      '[2][1][":platforms"][0].guide',
      "[3][1].cards[0].url",
      "[4][1].__contentI18n.locales.fr.props.primaryButton.href",
    ]);
    expect(issues.every((issue) => safeHref(issue.value) === null)).toBe(true);
  });

  it("accepts safe hrefs, empty placeholders and non-URL display text", () => {
    expect(
      findUnsafeHrefs([
        ["a", { href: "https://example.com" }, "ok"],
        ["a", { href: "/local", title: "javascript: not a url prop" }, "ok"],
        ["a", { href: "" }, "empty"],
        ["a", { href: null }, "absent"],
        ["hero-block", { ":button": '{"href":"#contact","label":"Contact"}' }],
        ["hero-block", { ":__contentI18n": '{"locales":{"fr":{"props":{"href":"/fr/page"}}}}' }],
        ["mindarchy-organize", { link: "Read the notes" }],
      ]),
    ).toEqual([]);
  });
});

describe("sanitizeHrefProps", () => {
  it("drops unsafe URL props while preserving safe and non-URL props", () => {
    const clean = sanitizeHrefProps({
      title: "Hello",
      href: "javascript:alert(1)",
      src: "/image.png",
      button: { href: "https://example.com", label: "Go" },
      cards: [
        { url: "data:text/html,bad", label: "Bad" },
        { url: "/good", guide: "vbscript:msgbox(1)" },
      ],
      link: "display text",
    });

    expect(clean).toEqual({
      title: "Hello",
      src: "/image.png",
      button: { href: "https://example.com", label: "Go" },
      cards: [{ label: "Bad" }, { url: "/good" }],
      link: "display text",
    });
  });
});

describe("content document write validation", () => {
  it("rejects an unsafe URL with a 400 and the offending path", () => {
    let thrown: any;
    try {
      sanitiseIncomingDocument(
        {
          path: "/unsafe",
          title: "Unsafe",
          body: {
            type: "minimal",
            value: [["hero-block", { ":button": '{"href":"javascript:alert(1)"}' }]],
          },
        },
        { isCreate: true },
      );
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toMatchObject({
      statusCode: 400,
      statusMessage: 'Invalid URL in content at [0][1][":button"].href',
    });
  });

  it("rejects an unsafe URL merged from i18n props", () => {
    expect(() =>
      sanitiseIncomingDocument(
        {
          path: "/unsafe-i18n",
          body: {
            type: "minimal",
            value: [
              [
                "hero-block",
                {
                  href: "/safe",
                  __contentI18n: JSON.stringify({
                    locales: {
                      fr: { props: { href: "javascript:alert(1)" } },
                    },
                  }),
                },
              ],
            ],
          },
        },
        { isCreate: true },
      ),
    ).toThrow(/Invalid URL in content at \[0\]\[1\]\.__contentI18n\.locales\.fr\.props\.href/);
  });

  it("keeps safe links and fragments in saved content", () => {
    const saved = sanitiseIncomingDocument(
      {
        path: "/safe",
        title: "Safe",
        body: {
          type: "minimal",
          value: [
            ["a", { href: "https://example.com" }, "External"],
            ["a", { href: "/local" }, "Local"],
            ["a", { href: "#contact" }, "Contact"],
          ],
        },
      },
      { isCreate: true },
    );

    expect(saved.body.value).toHaveLength(3);
  });
});
