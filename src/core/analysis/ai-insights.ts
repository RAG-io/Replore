import { z } from "zod";
import { llmRouter } from "../llm/router";
import { env } from "../config/env";
import { AiArchitecturalInsights, DependencyItem } from "./types";

export const AiInsightsSchema = z.object({
  architecturalStyle: z.string(),
  coreModules: z.array(
    z.object({
      name: z.string(),
      purpose: z.string(),
    })
  ),
  keyDataFlow: z.string(),
  recommendedContributionAreas: z.array(z.string()),
  summary: z.string(),
});

interface GenerateInsightsInput {
  owner: string;
  repo: string;
  description: string | null;
  primaryLanguage: string | null;
  languages: { name: string; percentage: number }[];
  structure: { directory: string; moduleCount: number }[];
  hotspots: { path: string; lines: number; language: string }[];
  dependencies: DependencyItem[];
}

/**
 * Generate AI-powered architectural insights and contributor orientation.
 * Falls back to high-fidelity deterministic synthesis if LLM is unavailable.
 */
export async function generateArchitecturalInsights(
  input: GenerateInsightsInput
): Promise<AiArchitecturalInsights> {
  const { owner, repo, description, primaryLanguage, languages, structure, hotspots, dependencies } = input;

  const topDirs = structure.slice(0, 8).map((s) => `${s.directory} (${s.moduleCount} files)`).join(", ");
  const topLangs = languages.slice(0, 4).map((l) => `${l.name}: ${l.percentage}%`).join(", ");
  const topDeps = dependencies.slice(0, 15).map((d) => `${d.name} (${d.ecosystem})`).join(", ");
  const topHotspots = hotspots.slice(0, 5).map((h) => `${h.path} (${h.lines} lines, ${h.language})`).join(", ");

  const systemPrompt = `You are a Principal Software Architect providing an architectural briefing for developers exploring an open-source codebase.
Provide a high-level architectural evaluation of the given repository. Return pure valid JSON conforming strictly to the schema.`;

  const userPrompt = `Repository: ${owner}/${repo}
Description: ${description || "None provided"}
Primary Language: ${primaryLanguage || "Mixed"}
Languages: ${topLangs || "Unknown"}
Major Directories: ${topDirs || "None detected"}
Key Hotspot Files: ${topHotspots || "None"}
Key Dependencies: ${topDeps || "None"}

Please evaluate:
1. architecturalStyle: A concise label and explanation of the primary architecture pattern (e.g., "Modular App Router Monolith", "Layered Service Architecture", "CLI with Modular Subcommands").
2. coreModules: Array of 3 to 6 major modules/directories with their concrete technical responsibility in this codebase.
3. keyDataFlow: How data, state, or requests flow from entry point through the system.
4. recommendedContributionAreas: 3 to 4 concrete, actionable areas where new contributors can start making improvements.
5. summary: A 2-sentence executive summary of the repository design.`;

  try {
    const response = await llmRouter.generateJson({
      model: env.GEMINI_CHAT_MODEL,
      system: systemPrompt,
      user: userPrompt,
      schema: AiInsightsSchema,
      temperature: 0.2,
    });
    return response.data;
  } catch {
    // Deterministic fallback based on repository composition
    return generateDeterministicFallback(input);
  }
}

function generateDeterministicFallback(input: GenerateInsightsInput): AiArchitecturalInsights {
  const { owner, repo, primaryLanguage, structure, dependencies, hotspots } = input;

  const styleGuess = inferArchitectureStyle(primaryLanguage, structure, dependencies);

  const coreModules = structure.slice(0, 5).map((item) => ({
    name: item.directory,
    purpose: inferDirectoryPurpose(item.directory),
  }));

  if (coreModules.length === 0) {
    coreModules.push({
      name: "root",
      purpose: "Root repository files, configuration manifests, and documentation.",
    });
  }

  const primaryHotspot = hotspots[0]?.path || "entry point";

  return {
    architecturalStyle: styleGuess,
    coreModules,
    keyDataFlow: `Requests and execution flow from top-level configurations and ${primaryHotspot} through modular subsystems in ${structure.map((s) => s.directory).slice(0, 3).join(", ") || "the codebase"}.`,
    recommendedContributionAreas: [
      `Review core logic in ${primaryHotspot} for test coverage and edge cases.`,
      `Add type definitions and documentation in ${structure[0]?.directory || "src"}.`,
      "Inspect open issues tagged 'good first issue' or 'help wanted'.",
    ],
    summary: `${owner}/${repo} is organized as a ${styleGuess.toLowerCase()}. Core business logic is partitioned across ${structure.length || 1} directory modules with primary implementation in ${primaryLanguage || "TypeScript/JavaScript"}.`,
  };
}

function inferArchitectureStyle(
  lang: string | null,
  structure: { directory: string }[],
  deps: DependencyItem[]
): string {
  const depNames = new Set(deps.map((d) => d.name.toLowerCase()));
  const dirNames = new Set(structure.map((s) => s.directory.toLowerCase()));

  if (depNames.has("next") || dirNames.has("src/app") || dirNames.has("app")) {
    return "Next.js Full-Stack Web Application (App Router)";
  }
  if (depNames.has("react") || depNames.has("vue") || depNames.has("svelte")) {
    return "Single Page Application (Component-Driven UI)";
  }
  if (depNames.has("fastapi") || depNames.has("flask") || depNames.has("express") || depNames.has("koa")) {
    return "Layered RESTful Backend Service";
  }
  if (lang === "Rust") {
    return "High-Performance Rust Crate / Systems Engine";
  }
  if (lang === "Go") {
    return "Modular Go Service / Microservice Architecture";
  }
  if (dirNames.has("packages") || dirNames.has("apps")) {
    return "Multi-Package Monorepo Architecture";
  }
  return "Modular Layered Architecture";
}

function inferDirectoryPurpose(dir: string): string {
  const d = dir.toLowerCase();
  if (d.includes("core")) return "Core business logic, domain algorithms, and framework-independent utilities.";
  if (d.includes("components")) return "Reusable UI component primitives, layouts, and visual design elements.";
  if (d.includes("app") || d.includes("pages") || d.includes("routes")) return "Application routing, pages, navigation, and HTTP endpoint handlers.";
  if (d.includes("lib") || d.includes("utils")) return "Shared utility functions, client wrappers, and platform helpers.";
  if (d.includes("test") || d.includes("spec")) return "Automated unit, integration, and end-to-end regression test suites.";
  if (d.includes("config")) return "Environment variables, configuration schemas, and deployment settings.";
  if (d.includes("api")) return "API client contracts, endpoint handlers, and network transport adapters.";
  return `Primary subsystem handling ${dir} logic and module exports.`;
}
