import { describe, expect, it } from "vitest";
import { repoCanonicalPath, repoMetadata } from "../src/lib/repo-metadata";
import { homeStructuredData, repoStructuredData } from "../src/lib/structured-data";

describe("repository SEO metadata", () => {
  it("canonicalizes the overview and keeps it indexable", () => {
    const metadata = repoMetadata("colinhacks", "zod", "overview");
    expect(metadata.alternates?.canonical).toBe("/colinhacks/zod");
    expect(metadata.robots).toBeUndefined();
    expect(metadata.openGraph?.url).toBe("/colinhacks/zod");
  });

  it("noindexes interactive tabs but keeps links followable", () => {
    const metadata = repoMetadata("colinhacks", "zod", "chat");
    expect(metadata.alternates?.canonical).toBe("/colinhacks/zod/chat");
    expect(metadata.robots).toEqual({ index: false, follow: true });
  });

  it("uses the /r prefix when the owner collides with a top-level route", () => {
    expect(repoCanonicalPath("app", "demo")).toBe("/r/app/demo");
    expect(repoCanonicalPath("app", "demo", "files")).toBe("/r/app/demo/files");
  });
});

describe("structured data", () => {
  it("links the landing entities by stable IDs", () => {
    const data = homeStructuredData("https://replore.test") as {
      "@graph": Array<Record<string, unknown>>;
    };
    expect(data["@graph"].map((item) => item["@type"])).toEqual([
      "WebSite",
      "Organization",
      "SoftwareApplication",
    ]);
    expect(data["@graph"][0]).toMatchObject({
      "@id": "https://replore.test/#website",
      url: "https://replore.test/",
    });
  });

  it("describes a repository and its breadcrumb on the canonical URL", () => {
    const data = repoStructuredData({
      owner: "colinhacks",
      repo: "zod",
      baseUrl: "https://replore.test",
    }) as { "@graph": Array<Record<string, unknown>> };

    expect(data["@graph"][0]).toMatchObject({
      "@type": "WebPage",
      url: "https://replore.test/colinhacks/zod",
    });
    expect(data["@graph"][1]).toMatchObject({
      "@type": "BreadcrumbList",
    });
  });
});
