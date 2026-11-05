/**
 * Replore — Meta-files detector.
 * Section 8.1: bounded source inputs for deterministic indexing. This list is
 * intentionally not a general documentation collector: obsolete contribution
 * and issue-template capture belongs to the removed workflow surface.
 */

const META_FILE_PATTERNS = [
  /^README(\..+)?$/i,
  /^LICENSE(\..+)?$/i,
  /^\.github\/workflows\/[^\/]+\.ya?ml$/i,
  /^package\.json$/i,
  /^requirements(\..+)?\.txt$/i,
  /^setup\.cfg$/i,
  /^Pipfile$/i,
  /^Cargo\.toml$/i,
  /^go\.mod$/i,
  /^Gemfile$/i,
  /^composer\.json$/i,
  /^pyproject\.toml$/i,
  /^pom\.xml$/i,
  /^build\.gradle(?:\.kts)?$/i,
  /^Makefile$/i,
  /^justfile$/i,
  /^Dockerfile(?:\..+)?$/i,
  /^docker-compose(?:\..+)?\.ya?ml$/i,
  /^tsconfig\.json$/i,
  /^jsconfig\.json$/i,
  /^\.nvmrc$/i,
  /^\.tool-versions$/i,
  /^\.python-version$/i,
];

export function isMetaFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  return META_FILE_PATTERNS.some((pattern) => pattern.test(normalized));
}
