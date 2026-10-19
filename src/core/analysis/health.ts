import { RepoHealthCheck } from "./types";
import { TreeFileEntry } from "../github/tree";

export function evaluateRepoHealth(
  metaFiles: Record<string, string>,
  tree: TreeFileEntry[],
  metaLicenseName?: string | null
): RepoHealthCheck {
  const metaPaths = Object.keys(metaFiles);
  const treePaths = tree.map((t) => t.path.toLowerCase());

  const hasReadme =
    metaPaths.some((p) => /^readme(\..+)?$/i.test(p)) ||
    treePaths.some((p) => p.startsWith("readme"));

  const hasContributing =
    metaPaths.some((p) => /^contributing(\..+)?$/i.test(p)) ||
    treePaths.some((p) => p.includes("contributing"));

  const hasLicense =
    Boolean(metaLicenseName) ||
    metaPaths.some((p) => /^license(\..+)?$/i.test(p)) ||
    treePaths.some((p) => p.includes("license"));

  const hasSecurity =
    metaPaths.some((p) => /^security(\..+)?$/i.test(p)) ||
    treePaths.some((p) => p.includes("security.md"));

  const hasCi =
    treePaths.some((p) => p.includes(".github/workflows/") || p.includes(".circleci") || p.includes(".travis.yml")) ||
    metaPaths.some((p) => p.includes(".github/workflows/"));

  let licenseName = metaLicenseName || null;
  if (!licenseName && hasLicense) {
    const licContent = metaFiles["LICENSE"] || metaFiles["LICENSE.md"] || "";
    if (licContent.includes("MIT License") || licContent.includes("MIT license")) {
      licenseName = "MIT";
    } else if (licContent.includes("Apache License")) {
      licenseName = "Apache-2.0";
    } else if (licContent.includes("GNU GENERAL PUBLIC LICENSE")) {
      licenseName = "GPL";
    } else {
      licenseName = "Open Source License";
    }
  }

  const checks: RepoHealthCheck["checks"] = [
    {
      id: "readme",
      label: "Project Documentation (README)",
      passed: hasReadme,
      importance: "high",
    },
    {
      id: "license",
      label: `Open Source License (${licenseName || "Missing"})`,
      passed: hasLicense,
      importance: "high",
    },
    {
      id: "contributing",
      label: "Contribution Guidelines (CONTRIBUTING.md)",
      passed: hasContributing,
      importance: "medium",
    },
    {
      id: "ci",
      label: "Automated CI/CD Workflows",
      passed: hasCi,
      importance: "medium",
    },
    {
      id: "security",
      label: "Security Policy (SECURITY.md)",
      passed: hasSecurity,
      importance: "low",
    },
  ];

  // Weightings: Readme (30), License (25), Contributing (20), CI (15), Security (10)
  let score = 0;
  if (hasReadme) score += 30;
  if (hasLicense) score += 25;
  if (hasContributing) score += 20;
  if (hasCi) score += 15;
  if (hasSecurity) score += 10;

  return {
    hasReadme,
    hasContributing,
    hasLicense,
    hasSecurity,
    hasCi,
    licenseName,
    healthScore: score,
    checks,
  };
}
