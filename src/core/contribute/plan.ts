import { getIssue } from "../github/issues";
import { explainIssue } from "../issues/explain";
import { generatePlaybook } from "./playbook";
import { evaluateClaimSignals } from "../issues/signals";

export interface PlanStep {
  title: string;
  detail: string;
  commands?: { command: string; source?: string }[];
  doneWhen: string;
}

export interface ContributionPlan {
  issueNumber: number;
  warnings: string[];
  steps: PlanStep[];
  branchName: string;
  commitMessage: string;
  prTitle: string;
  prDescriptionMarkdown: string;
  checklist: string[];
}

export async function generateContributionPlan(
  owner: string,
  repo: string,
  issueNumber: number,
  token?: string
): Promise<ContributionPlan> {
  const issue = await getIssue(owner, repo, issueNumber, token);
  const explanation = await explainIssue(owner, repo, issueNumber, token);
  const playbook = await generatePlaybook(owner, repo, token);
  const signals = evaluateClaimSignals(issue);

  // 1. Deterministic warnings
  const warnings: string[] = [];
  const assigned = signals.find((s) => s.type === "assigned");
  if (assigned) {
    warnings.push(`Warning: Issue is already ${assigned.label}`);
  }
  const linkedPr = signals.find((s) => s.type === "has_pr");
  if (linkedPr) {
    warnings.push("Warning: There is already a cross-referenced PR in the timeline.");
  }
  const stale = signals.find((s) => s.type === "stale");
  if (stale) {
    warnings.push("Note: This issue has been inactive for over 12 months.");
  }
  if (playbook.ai_policy) {
    warnings.push(`AI-Use Policy Notice: "${playbook.ai_policy}"`);
  }

  // 2. Generate branch and PR metadata
  const sanitizedTitle = issue.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 30)
    .replace(/^-|-$/g, "");
  const branchName = `fix/issue-${issue.number}-${sanitizedTitle}`;
  const prTitle = `fix: ${issue.title.slice(0, 60)}`;
  const commitMessage = `fix: resolve issue #${issue.number}\n\n${issue.title}\n\nFixes #${issue.number}`;

  const prDescriptionMarkdown = `## Description
This PR addresses issue #${issue.number}: ${issue.title}.

${explanation.plain_summary}

## Changes Proposed
- Investigated and addressed affected paths: ${explanation.likely_affected_files.map((f) => f.path).join(", ") || "specified files"}.
- Verified locally.

Fixes #${issue.number}
`;

  // 3. Fixed contribution skeleton with deterministic code-generated git commands
  const steps: PlanStep[] = [
    {
      title: "1. Check signals & claim the issue",
      detail:
        "Verify nobody is actively working on the issue. Leave a brief comment on the issue stating your intent to work on it.",
      doneWhen: "You've checked the conversation timeline and confirmed it is open for contribution.",
    },
    {
      title: "2. Fork the repository on GitHub",
      detail: `Visit https://github.com/${owner}/${repo} and click the "Fork" button in the upper right to create a copy under your personal account.`,
      doneWhen: "You have a fork at https://github.com/<your-username>/" + repo,
    },
    {
      title: "3. Clone your fork and add upstream remote",
      detail: "Clone your personal fork to your local machine and set the original repository as 'upstream'.",
      commands: [
        {
          command: `git clone https://github.com/<your-username>/${repo}.git`,
          source: "Git convention",
        },
        {
          command: `cd ${repo}`,
          source: "Local workspace",
        },
        {
          command: `git remote add upstream https://github.com/${owner}/${repo}.git`,
          source: "Git convention",
        },
      ],
      doneWhen: "Running `git remote -v` lists both origin (your fork) and upstream.",
    },
    {
      title: "4. Install dependencies & run test suite",
      detail: "Set up the local environment and verify that the existing tests pass before making any changes.",
      commands: [
        ...(playbook.setup.length > 0
          ? playbook.setup.map((s) => ({ command: s.command, source: s.source.path }))
          : [{ command: "npm install", source: "package.json" }]),
        ...(playbook.test.length > 0
          ? playbook.test.map((t) => ({ command: t.command, source: t.source.path }))
          : [{ command: "npm test", source: "package.json" }]),
      ],
      doneWhen: "Dependencies are installed and baseline tests pass.",
    },
    {
      title: "5. Create a new branch",
      detail: "Always make changes in a dedicated branch, never directly on main.",
      commands: [
        {
          command: `git checkout -b ${branchName}`,
          source: "Branch naming convention",
        },
      ],
      doneWhen: "Running `git branch` shows you are on the new branch.",
    },
    {
      title: "6. Reproduce the problem & inspect affected files",
      detail: `Read the likely affected files:\n${explanation.likely_affected_files
        .map((f) => `- ${f.path}: ${f.why}`)
        .join("\n")}`,
      doneWhen: "You understand where the logic fails and can reproduce the behavior.",
    },
    {
      title: "7. Implement your fix",
      detail: "Make the minimal changes needed to resolve the issue. Keep changes focused and adhere to repo code style.",
      doneWhen: "Code changes are in place and local tests compile cleanly.",
    },
    {
      title: "8. Run tests & linters",
      detail: "Verify your fix doesn't break existing tests, and add a new test covering the edge case.",
      commands: [
        ...(playbook.test.length > 0
          ? playbook.test.map((t) => ({ command: t.command, source: t.source.path }))
          : [{ command: "npm test", source: "package.json" }]),
        ...(playbook.lint.length > 0
          ? playbook.lint.map((l) => ({ command: l.command, source: l.source.path }))
          : []),
      ],
      doneWhen: "All tests and linters pass cleanly with 0 errors.",
    },
    {
      title: "9. Commit your changes",
      detail: "Write a clear, concise commit message referencing the issue number.",
      commands: [
        {
          command: `git add .`,
          source: "Git",
        },
        {
          command: `git commit -m "${commitMessage.split("\n")[0]}"`,
          source: "Commit convention",
        },
      ],
      doneWhen: "Changes are committed locally.",
    },
    {
      title: "10. Push branch and open Pull Request",
      detail: `Push to your fork and visit https://github.com/${owner}/${repo} to open a Pull Request using the draft title and description below.`,
      commands: [
        {
          command: `git push -u origin ${branchName}`,
          source: "Git",
        },
      ],
      doneWhen: "Your Pull Request is opened on GitHub with 'Fixes #" + issue.number + "'.",
    },
  ];

  return {
    issueNumber: issue.number,
    warnings,
    steps,
    branchName,
    commitMessage,
    prTitle,
    prDescriptionMarkdown,
    checklist: [
      `Reference Fixes #${issue.number} in description`,
      "Ensure all existing test suites pass",
      "Add automated tests covering the reported bug",
      "Follow repository code style and linters",
    ],
  };
}
