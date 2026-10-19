import { DependencyItem, Ecosystem } from "./types";

/**
 * Extract declared dependencies across supported ecosystem manifests.
 */
export function extractDependencies(metaFiles: Record<string, string>): DependencyItem[] {
  const dependencies: DependencyItem[] = [];
  const seen = new Set<string>();

  const addDep = (name: string, version: string, ecosystem: Ecosystem, type: "runtime" | "dev" | "peer") => {
    const key = `${ecosystem}:${name.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      dependencies.push({
        name,
        version: cleanVersion(version),
        ecosystem,
        type,
      });
    }
  };

  // 1. Node.js (package.json)
  if (metaFiles["package.json"]) {
    try {
      const pkg = JSON.parse(metaFiles["package.json"]);
      if (pkg.dependencies && typeof pkg.dependencies === "object") {
        for (const [name, ver] of Object.entries(pkg.dependencies)) {
          addDep(name, String(ver), "npm", "runtime");
        }
      }
      if (pkg.devDependencies && typeof pkg.devDependencies === "object") {
        for (const [name, ver] of Object.entries(pkg.devDependencies)) {
          addDep(name, String(ver), "npm", "dev");
        }
      }
      if (pkg.peerDependencies && typeof pkg.peerDependencies === "object") {
        for (const [name, ver] of Object.entries(pkg.peerDependencies)) {
          addDep(name, String(ver), "npm", "peer");
        }
      }
    } catch {
      // Malformed package.json
    }
  }

  // 2. Python (requirements.txt and requirements-*.txt)
  for (const [path, content] of Object.entries(metaFiles)) {
    if (/^requirements(\..+)?\.txt$/i.test(path) || path.endsWith("requirements.txt")) {
      const isDev = /dev|test/i.test(path);
      const lines = content.split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("-")) continue;
        const match = trimmed.match(/^([a-zA-Z0-9_.-]+)(?:[=<>~!]+(.*))?$/);
        if (match && match[1]) {
          addDep(match[1], match[2] || "*", "PyPI", isDev ? "dev" : "runtime");
        }
      }
    }
  }

  // 3. Python (pyproject.toml)
  if (metaFiles["pyproject.toml"]) {
    parsePyprojectToml(metaFiles["pyproject.toml"], addDep);
  }

  // 4. Rust (Cargo.toml)
  if (metaFiles["Cargo.toml"]) {
    parseCargoToml(metaFiles["Cargo.toml"], addDep);
  }

  // 5. Go (go.mod)
  if (metaFiles["go.mod"]) {
    parseGoMod(metaFiles["go.mod"], addDep);
  }

  return dependencies;
}

function cleanVersion(raw: string): string {
  if (!raw || raw.trim() === "") return "*";
  const cleaned = raw.trim().replace(/^[\^~>=<]+/, "");
  return cleaned || "*";
}

function parseCargoToml(
  content: string,
  addDep: (name: string, ver: string, eco: Ecosystem, type: "runtime" | "dev") => void
) {
  const lines = content.split("\n");
  let currentSection: "dependencies" | "dev-dependencies" | "other" = "other";

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    if (line.startsWith("[")) {
      if (/^\[dependencies\]/i.test(line)) {
        currentSection = "dependencies";
      } else if (/^\[dev-dependencies\]/i.test(line)) {
        currentSection = "dev-dependencies";
      } else {
        currentSection = "other";
      }
      continue;
    }

    if (currentSection !== "other") {
      const match = line.match(/^([a-zA-Z0-9_-]+)\s*=\s*(.+)$/);
      if (match && match[1] && match[2]) {
        const name = match[1];
        const val = match[2].trim();
        let version = "*";
        if (val.startsWith('"') || val.startsWith("'")) {
          version = val.replace(/["']/g, "");
        } else if (val.includes("version")) {
          const vMatch = val.match(/version\s*=\s*["']([^"']+)["']/);
          if (vMatch && vMatch[1]) version = vMatch[1];
        }
        addDep(name, version, "crates.io", currentSection === "dev-dependencies" ? "dev" : "runtime");
      }
    }
  }
}

function parseGoMod(
  content: string,
  addDep: (name: string, ver: string, eco: Ecosystem, type: "runtime" | "dev") => void
) {
  const lines = content.split("\n");
  let inRequireBlock = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//")) continue;

    if (line.startsWith("require (")) {
      inRequireBlock = true;
      continue;
    }
    if (inRequireBlock && line === ")") {
      inRequireBlock = false;
      continue;
    }

    if (inRequireBlock) {
      const parts = line.split(/\s+/);
      if (parts.length >= 2 && parts[0] && parts[1]) {
        const isIndirect = line.includes("// indirect");
        addDep(parts[0], parts[1], "Go", isIndirect ? "dev" : "runtime");
      }
    } else if (line.startsWith("require ")) {
      const parts = line.slice(8).trim().split(/\s+/);
      if (parts.length >= 2 && parts[0] && parts[1]) {
        const isIndirect = line.includes("// indirect");
        addDep(parts[0], parts[1], "Go", isIndirect ? "dev" : "runtime");
      }
    }
  }
}

function parsePyprojectToml(
  content: string,
  addDep: (name: string, ver: string, eco: Ecosystem, type: "runtime" | "dev") => void
) {
  const lines = content.split("\n");
  let inDependencies = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    if (/^\[project\.dependencies\]/i.test(line) || /^dependencies\s*=\s*\[/i.test(line)) {
      inDependencies = true;
      continue;
    }

    if (inDependencies) {
      if (line.startsWith("]") || line.startsWith("[")) {
        inDependencies = false;
        continue;
      }
      const match = line.replace(/["',]/g, "").match(/^([a-zA-Z0-9_.-]+)(?:[=<>~!]+(.*))?$/);
      if (match && match[1]) {
        addDep(match[1], match[2] || "*", "PyPI", "runtime");
      }
    }
  }
}
