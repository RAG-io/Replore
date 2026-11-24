import { describe, it, expect } from "vitest";
import { parseRepoInput, createPermalink } from "../src/core/github/validate";

describe("parseRepoInput", () => {
  it("parses owner/repo string correctly", () => {
    expect(parseRepoInput("facebook/react")).toEqual({ owner: "facebook", repo: "react" });
  });

  it("parses full https://github.com/owner/repo URL correctly", () => {
    expect(parseRepoInput("https://github.com/expressjs/express")).toEqual({
      owner: "expressjs",
      repo: "express",
    });
  });

  it("strips .git extension", () => {
    expect(parseRepoInput("https://github.com/colinhacks/zod.git")).toEqual({
      owner: "colinhacks",
      repo: "zod",
    });
  });

  it("rejects input with fewer than two path segments", () => {
    expect(() => parseRepoInput("react")).toThrow(
      "INVALID_INPUT: Expected format owner/repo or https://github.com/owner/repo"
    );
    expect(() => parseRepoInput("https://github.com/react")).toThrow("INVALID_INPUT");
  });

  it("rejects non-github hosts", () => {
    expect(() => parseRepoInput("https://gitlab.com/owner/repo")).toThrow("INVALID_INPUT");
  });

  it("rejects path traversal attempts", () => {
    expect(() => parseRepoInput("../etc/passwd")).toThrow("INVALID_INPUT");
    expect(() => parseRepoInput("owner/..")).toThrow("INVALID_INPUT");
  });

  it("creates accurate permalinks", () => {
    const link = createPermalink("facebook", "react", "abc1234", "packages/react/src/React.js", 12, 24);
    expect(link).toBe("https://github.com/facebook/react/blob/abc1234/packages/react/src/React.js#L12-L24");
  });
});
