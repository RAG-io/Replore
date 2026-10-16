export interface GuideSection {
  id: string;
  title: string;
  summary: string;
  concepts: { term: string; explanation: string }[];
  commands?: { command: string; explanation: string }[];
}

export const BEGINNER_CONTRIBUTION_GUIDE: GuideSection[] = [
  {
    id: "concepts",
    title: "1. Fork vs Clone vs Upstream",
    summary:
      "Understanding the difference between the original repository, your GitHub copy, and your local machine.",
    concepts: [
      {
        term: "Upstream Repository",
        explanation:
          "The original open-source project hosted on GitHub (e.g., facebook/react). You usually do not have direct write/push access here.",
      },
      {
        term: "Fork",
        explanation:
          "Your personal copy of the upstream repository hosted on your GitHub profile. You have full write permissions to your fork.",
      },
      {
        term: "Clone / Local",
        explanation:
          "The copy of the repository downloaded to your local computer where you edit files, run tests, and commit code.",
      },
    ],
    commands: [
      {
        command: "git clone https://github.com/<your-username>/<repo>.git",
        explanation: "Downloads your fork to your computer.",
      },
      {
        command: "git remote add upstream https://github.com/<owner>/<repo>.git",
        explanation: "Connects your local repo to the original project so you can sync updates.",
      },
    ],
  },
  {
    id: "branching",
    title: "2. Working with Branches",
    summary: "Always isolate your bug fix or feature on a separate branch.",
    concepts: [
      {
        term: "Main / Default Branch",
        explanation:
          "The stable production branch. Never edit code directly on main; always keep it clean to pull upstream updates.",
      },
      {
        term: "Feature / Fix Branch",
        explanation:
          "A short-lived branch created specifically for one issue or pull request (e.g. fix/null-pointer-crash).",
      },
    ],
    commands: [
      {
        command: "git checkout -b fix/issue-123-description",
        explanation: "Creates and switches to a new feature branch.",
      },
      {
        command: "git branch",
        explanation: "Lists local branches and shows which one is active.",
      },
    ],
  },
  {
    id: "testing",
    title: "3. Running Tests & Linters",
    summary: "Ensuring your changes adhere to project standards and do not introduce regressions.",
    concepts: [
      {
        term: "Continuous Integration (CI)",
        explanation:
          "Automated bots (such as GitHub Actions) that build the code and run test suites whenever a PR is created.",
      },
      {
        term: "Linter / Formatter",
        explanation:
          "Tools like ESLint, Prettier, or Ruff that enforce code formatting and catch common bugs automatically.",
      },
    ],
  },
  {
    id: "pr-lifecycle",
    title: "4. Pull Requests & Code Review",
    summary: "How maintainers review your work and how to respond to feedback.",
    concepts: [
      {
        term: "Pull Request (PR)",
        explanation:
          "A proposal sent to the upstream project maintainers asking them to review and pull your branch into their main codebase.",
      },
      {
        term: "Code Review",
        explanation:
          "Maintainers leave comments or requested changes on your PR. This is a normal, collaborative part of open source!",
      },
      {
        term: "Squash & Merge",
        explanation:
          "Once approved, maintainers combine your commits into a single clean commit on the main branch.",
      },
    ],
  },
];
