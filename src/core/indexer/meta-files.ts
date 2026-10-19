/**
 * Replore — Meta-files detector.
 * Section 8.1: README*, CONTRIBUTING*, CODE_OF_CONDUCT*, AI_POLICY*, SECURITY*,
 * CODEOWNERS, templates, workflows, package manifests.
 */

const META_FILE_PATTERNS = [
  /^README(\..+)?$/i,
  /^CONTRIBUTING(\..+)?$/i,
  /^CODE_OF_CONDUCT(\..+)?$/i,
  /^AI_POLICY(\..+)?$/i,
  /^SECURITY(\..+)?$/i,
  /^LICENSE(\..+)?$/i,
  /^CODEOWNERS$/i,
  /^\.github\/CODEOWNERS$/i,
  /^\.github\/PULL_REQUEST_TEMPLATE(\..+)?$/i,
  /^\.github\/ISSUE_TEMPLATE\/.+$/i,
  /^\.github\/workflows\/[^\/]+\.ya?ml$/i,
  /^package\.json$/i,
  /^requirements(\..+)?\.txt$/i,
  /^requirements\.txt$/i,
  /^Gemfile(\.lock)?$/i,
  /^composer\.json$/i,
  /^pyproject\.toml$/i,
  /^setup\.cfg$/i,
  /^tox\.ini$/i,
  /^Makefile$/i,
  /^justfile$/i,
  /^Cargo\.toml$/i,
  /^go\.mod$/i,
  /^\.nvmrc$/i,
  /^\.tool-versions$/i,
];

export function isMetaFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  return META_FILE_PATTERNS.some((pattern) => pattern.test(normalized));
}
