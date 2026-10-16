import { describe, it, expect } from "vitest";
import { parseSourceFile } from "../src/core/indexer/parser";

describe("web-tree-sitter parser", () => {
  it("parses functions and classes from TypeScript source code", async () => {
    const code = `
      export class StateManager {
        constructor() {}

        public updateState(delta: number): boolean {
          return true;
        }
      }

      export function createStore(): StateManager {
        return new StateManager();
      }
    `;

    const result = await parseSourceFile("src/store.ts", code);

    expect(result.language).toBe("TypeScript");
    expect(result.symbols.some((s) => s.name === "StateManager" && s.kind === "class")).toBe(true);
    expect(result.symbols.some((s) => s.name === "updateState" && s.kind === "method")).toBe(true);
    expect(result.symbols.some((s) => s.name === "createStore" && s.kind === "function")).toBe(true);
  });
});
