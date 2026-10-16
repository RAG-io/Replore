import { z } from "zod";
import { getOrBuildRepoIndex, RepoIndex } from "../indexer/index-repo";
import { llmRouter } from "../llm/router";
import { PLAYBOOK_PROMPT } from "../llm/prompts/system";
import { env } from "../config/env";

export const CommandItemSchema = z.object({
  command: z.string(),
  source: z.object({
    path: z.string(),
    hint: z.string(),
  }),
  unverified: z.boolean().optional(),
});

export type CommandItem = z.infer<typeof CommandItemSchema>;

export const PlaybookSchema = z.object({
  prerequisites: z.array(z.string()),
  setup: z.array(CommandItemSchema),
  test: z.array(CommandItemSchema),
  lint: z.array(CommandItemSchema),
  build: z.array(CommandItemSchema),
  commit_conventions: z.string().nullable(),
  branch_naming: z.string().nullable(),
  pr_checklist: z.array(z.string()),
  review_process: z.string().nullable(),
  ai_policy: z.string().nullable(),
  where_to_get_help: z.array(z.string()),
  unknowns: z.array(z.string()),
});

export type Playbook = z.infer<typeof PlaybookSchema>;

// In-memory cache per repo commit
const playbookCache = new Map<string, Playbook>();

export async function generatePlaybook(
  owner: string,
  repo: string,
  token?: string
): Promise<Playbook> {
  const cacheKey = `${owner}/${repo}`;
  if (playbookCache.has(cacheKey)) {
    return playbookCache.get(cacheKey)!;
  }

  const index: RepoIndex = await getOrBuildRepoIndex(owner, repo, "HEAD", token);

  // 1. Deterministic extraction from meta_files
  const extractedSources: { path: string; content: string }[] = [];
  let dcoClaFound = false;
  let aiPolicyFound: string | null = null;

  for (const [filePath, content] of Object.entries(index.metaFiles)) {
    extractedSources.push({ path: filePath, content: content.slice(0, 4000) });

    if (/Signed-off-by|DCO|Contributor License Agreement|CLA/i.test(content)) {
      dcoClaFound = true;
    }

    const aiMatch = content.match(
      /[^\n.!?]*\b(AI-generated|LLM|Copilot|ChatGPT|generative)\b[^\n.!?]*/i
    );
    if (aiMatch) {
      aiPolicyFound = aiMatch[0].trim();
    }
  }

  // Helper: extract verbatim shell commands from markdown documents
  function extractVerbatimShellCommands(content: string, path: string): CommandItem[] {
    const commands: CommandItem[] = [];
    const codeBlockRegex = /```(?:bash|sh|shell|zsh)?\r?\n([\s\S]*?)```/g;
    let match;
    while ((match = codeBlockRegex.exec(content)) !== null) {
      if (!match[1]) continue;
      const lines = match[1].split("\n");
      for (const rawLine of lines) {
        const line = rawLine.trim().replace(/^[$#]\s*/, "");
        if (
          line &&
          !line.startsWith("#") &&
          (line.startsWith("npm ") ||
            line.startsWith("pnpm ") ||
            line.startsWith("yarn ") ||
            line.startsWith("pip ") ||
            line.startsWith("poetry ") ||
            line.startsWith("python ") ||
            line.startsWith("cargo ") ||
            line.startsWith("go "))
        ) {
          commands.push({
            command: line,
            source: { path, hint: "Verbatim command extracted from documentation" },
            unverified: false,
          });
        }
      }
    }
    return commands;
  }

  // Gather verbatim commands from README and CONTRIBUTING
  const docCommands: CommandItem[] = [];
  for (const [path, content] of Object.entries(index.metaFiles)) {
    if (path.toLowerCase().startsWith("readme") || path.toLowerCase().startsWith("contributing")) {
      docCommands.push(...extractVerbatimShellCommands(content, path));
    }
  }

  // 2. Prepare prompt
  const promptUser = `Repository: ${owner}/${repo}
DCO/CLA Mentioned: ${dcoClaFound ? "Yes" : "No"}
AI-use Policy Sentence Found: ${aiPolicyFound || "None"}

Available Meta Files:
${extractedSources
  .map(
    (s) =>
      `=== SOURCE: ${s.path} ===\n${s.content}\n=== END SOURCE ===`
  )
  .join("\n\n")}

Extract real setup, test, lint, and build instructions into the Playbook schema. Remember: EVERY command must be a verbatim substring of a source file above!`;

  let playbook: Playbook;
  try {
    const response = await llmRouter.generateJson({
      system: PLAYBOOK_PROMPT,
      user: promptUser,
      schema: PlaybookSchema,
      model: env.GEMINI_CHAT_MODEL,
      temperature: 0.1,
    });
    playbook = response.data;
  } catch {
    // Deterministic fallback if LLM is unavailable
    const setupCommands: CommandItem[] = [];
    const testCommands: CommandItem[] = [];

    // Prioritize verbatim commands found in documentation
    for (const cmd of docCommands) {
      if (cmd.command.includes("install") || cmd.command.includes("setup")) {
        setupCommands.push(cmd);
      } else if (cmd.command.includes("test")) {
        testCommands.push(cmd);
      }
    }

    // Python fallback
    if (index.metaFiles["requirements.txt"] && setupCommands.length === 0) {
      const readmePath = Object.keys(index.metaFiles).find((k) => k.toLowerCase().startsWith("readme"));
      const readmeContent = readmePath ? index.metaFiles[readmePath] : undefined;
      const readmeHasPip = Boolean(readmeContent?.includes("pip install -r requirements.txt"));

      setupCommands.push({
        command: "pip install -r requirements.txt",
        source: {
          path: readmeHasPip && readmePath ? readmePath : "requirements.txt",
          hint: readmeHasPip ? "Documented in README.md" : "Python dependencies manifest",
        },
      });
    }

    // Node.js fallback
    if (index.metaFiles["package.json"] && setupCommands.length === 0) {
      const hasPnpm = index.tree.some((f) => f.path.includes("pnpm-lock"));
      const hasYarn = index.tree.some((f) => f.path.includes("yarn.lock"));
      const installCmd = hasPnpm ? "pnpm install" : hasYarn ? "yarn install" : "npm install";

      setupCommands.push({
        command: installCmd,
        source: { path: "package.json", hint: "Package manifest" },
      });

      try {
        const pkg = JSON.parse(index.metaFiles["package.json"]);
        if (pkg.scripts?.test && testCommands.length === 0) {
          testCommands.push({
            command: hasPnpm ? "pnpm test" : hasYarn ? "yarn test" : "npm test",
            source: { path: "package.json", hint: `scripts.test: "${pkg.scripts.test}"` },
          });
        }
      } catch {
        // ignore
      }
    }

    playbook = {
      prerequisites: ["Git", "Node.js (LTS) or Python 3.10+"],
      setup: setupCommands,
      test: testCommands,
      lint: [],
      build: [],
      commit_conventions: "Use Conventional Commits (e.g. feat:, fix:) where applicable.",
      branch_naming: "feature/<descriptive-name> or fix/<issue-number>",
      pr_checklist: [
        "Include reference to Fixes #<issueNumber>",
        "Verify existing test suite passes",
        "Add new tests covering your changes",
      ],
      review_process: "Maintainers will review once CI passes.",
      ai_policy: aiPolicyFound,
      where_to_get_help: ["GitHub Discussions", "Issues section"],
      unknowns: ["Specific linter or build commands not explicitly defined in root manifests."],
    };
  }

  // 3. HARD ACCURACY RULE: Verbatim check!
  function verifyCommand(item: CommandItem): CommandItem {
    const sourceContent = index.metaFiles[item.source.path];
    if (!sourceContent) {
      return { ...item, unverified: true };
    }

    const normCmd = item.command.replace(/\s+/g, " ").trim();
    const normSource = sourceContent.replace(/\s+/g, " ");

    if (normSource.includes(normCmd)) {
      return { ...item, unverified: false };
    } else {
      return { ...item, unverified: true };
    }
  }

  const verifiedPlaybook: Playbook = {
    ...playbook,
    setup: playbook.setup.map(verifyCommand),
    test: playbook.test.map(verifyCommand),
    lint: playbook.lint.map(verifyCommand),
    build: playbook.build.map(verifyCommand),
    ai_policy: playbook.ai_policy || aiPolicyFound,
  };

  playbookCache.set(cacheKey, verifiedPlaybook);
  return verifiedPlaybook;
}
