import { describe, expect, it } from "vitest";
import {
    createDocumentFromTree,
    type PageConfigInput,
} from "../../app/utils/contentBuilder";
import {
    contentToMinimalDocument,
    minimalToContentDocument,
} from "../../utils/page-documents";

describe("content builder document metadata", () => {
    const image = "https://example.com/social.jpg";
    const video = "https://example.com/intro.mp4";

    const dimensions = { videoWidth: 1200, videoHeight: 630, videoType: "video/mp4" };

    it.each([
        { seoImage: "", seoVideo: "", expected: { image: null, video: null } },
        { seoImage: "  ", seoVideo: ` ${video} `, expected: { image: null, video, ...dimensions } },
        { seoImage: ` ${image} `, seoVideo: "  ", expected: { image, video: null } },
    ])("keeps preview media stable after save ($seoImage, $seoVideo)", ({ seoImage, seoVideo, expected }) => {
        const document = createDocumentFromTree([], {
            path: "/",
            title: "Home",
            seoTitle: "Home",
            seoDescription: "Welcome",
            seoImage,
            seoVideo,
            seoVideoWidth: dimensions.videoWidth,
            seoVideoHeight: dimensions.videoHeight,
            seoVideoType: dimensions.videoType,
            navigation: true,
            extension: "md",
        });
        const saved = contentToMinimalDocument(minimalToContentDocument(document));

        expect(document.seo).toEqual(saved.seo);
        expect(document.seo).toMatchObject(expected);
    });

    it("preserves an existing document identity and publication state", () => {
        const config = {
            id: "page-career-compass-draft",
            path: "/career-compass/draft",
            title: "Draft Career Compass",
            seoTitle: "Draft Career Compass",
            seoDescription: "A draft assessment.",
            navigation: true,
            extension: "md",
            publicationState: "draft",
        } as PageConfigInput & {
            id: string;
            publicationState: "draft";
        };

        expect(createDocumentFromTree([], config)).toMatchObject({
            id: "page-career-compass-draft",
            publicationState: "draft",
        });
    });

    it("preserves route access metadata when serializing the builder document", () => {
        const config: PageConfigInput = {
            path: "/assessment",
            title: "Assessment",
            seoTitle: "Assessment",
            seoDescription: "Assessment flow",
            navigation: false,
            extension: "md",
            meta: {
                category: "journey",
                routeAccess: {
                    mode: "entry-session",
                    allowedFrom: ["/landing"],
                    redirectTo: "/landing",
                },
            },
        };

        expect(createDocumentFromTree([], config).meta).toEqual(config.meta);
    });
});
