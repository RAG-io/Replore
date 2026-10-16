import { NextRequest, NextResponse } from "next/server";
import { getRepo, resolveCommitSha } from "@/core/github/repo";
import { getOrBuildRepoIndex } from "@/core/indexer/index-repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const authHeader = req.headers.get("authorization");
  const token = authHeader?.replace(/^Bearer\s+/i, "") || undefined;

  try {
    const meta = await getRepo(owner, repo, token);
    const commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch, token);
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);

    // Compute lines of code & symbols
    let totalLines = 0;
    let totalSymbols = 0;
    const fileStats: { path: string; lines: number; symbols: number; language: string }[] = [];

    for (const parsed of index.parsedFiles) {
      totalLines += parsed.lineCount;
      totalSymbols += parsed.symbols.length;
      fileStats.push({
        path: parsed.path,
        lines: parsed.lineCount,
        symbols: parsed.symbols.length,
        language: parsed.language,
      });
    }

    // Hotspots: top files by line count
    const hotspots = [...fileStats]
      .sort((a, b) => b.lines - a.lines)
      .slice(0, 10);

    // Language percentages
    const totalLangBytes = Object.values(index.languages).reduce((a, b) => a + b, 0);
    const languageBreakdown = Object.entries(index.languages).map(([name, bytes]) => ({
      name,
      percentage: totalLangBytes > 0 ? Math.round((bytes / totalLangBytes) * 1000) / 10 : 0,
    }));

    // Dependency analysis from metaFiles
    const dependencies: { name: string; version: string; type: "runtime" | "dev" }[] = [];
    if (index.metaFiles["package.json"]) {
      try {
        const pkg = JSON.parse(index.metaFiles["package.json"]);
        if (pkg.dependencies) {
          for (const [name, version] of Object.entries(pkg.dependencies)) {
            dependencies.push({ name, version: String(version), type: "runtime" });
          }
        }
        if (pkg.devDependencies) {
          for (const [name, version] of Object.entries(pkg.devDependencies)) {
            dependencies.push({ name, version: String(version), type: "dev" });
          }
        }
      } catch {
        // ignore malformed package.json
      }
    } else if (index.metaFiles["requirements.txt"]) {
      const lines = index.metaFiles["requirements.txt"].split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith("#")) {
          const match = trimmed.match(/^([a-zA-Z0-9_.-]+)(?:[=<>~]+(.*))?$/);
          if (match && match[1]) {
            dependencies.push({
              name: match[1],
              version: match[2] || "latest",
              type: "runtime",
            });
          }
        }
      }
    }

    // Architecture import graph edges between directories
    const directoryEdges: Record<string, Record<string, number>> = {};
    for (const parsed of index.parsedFiles) {
      const fromDir = parsed.path.includes("/")
        ? parsed.path.slice(0, parsed.path.lastIndexOf("/"))
        : "root";

      if (!directoryEdges[fromDir]) directoryEdges[fromDir] = {};

      for (const imp of parsed.imports) {
        if (imp.startsWith(".")) {
          // relative import: resolve to local path
          const toDir = imp.includes("/") ? imp.split("/")[1] || "local" : "local";
          directoryEdges[fromDir][toDir] = (directoryEdges[fromDir][toDir] || 0) + 1;
        } else {
          // external package import
          const pkgName = imp.startsWith("@")
            ? imp.split("/").slice(0, 2).join("/")
            : imp.split("/")[0] || "external";
          directoryEdges[fromDir][pkgName] = (directoryEdges[fromDir][pkgName] || 0) + 1;
        }
      }
    }

    return NextResponse.json({
      owner,
      repo,
      defaultBranch: meta.defaultBranch,
      description: meta.description,
      stars: meta.stars,
      forks: meta.forks,
      stats: {
        totalFiles: index.tree.length,
        linesOfCode: totalLines,
        symbolCount: totalSymbols,
        moduleCount: index.structure.length,
      },
      languages: languageBreakdown,
      structure: index.structure,
      hotspots,
      dependencies,
      directoryEdges,
    });
  } catch (err: unknown) {
    const msg = (err as Error).message || "";
    const status = (err as { status?: number }).status;
    const isRateLimit =
      status === 403 ||
      status === 429 ||
      msg.includes("rate limit") ||
      msg.includes("GITHUB_RATE_LIMITED");

    if (isRateLimit) {
      return NextResponse.json(
        {
          error: {
            code: "GITHUB_RATE_LIMITED",
            message: "GitHub API rate limit reached. Add a GITHUB_TOKEN in your .env.local for 5,000 req/hr.",
          },
        },
        { status: 429 }
      );
    }

    return NextResponse.json(
      { error: { code: "ANALYSIS_FAILED", message: msg } },
      { status: 500 }
    );
  }
}
