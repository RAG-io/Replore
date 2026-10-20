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

  it("parses functions, structs, and traits from Rust source code", async () => {
    const rustCode = `
      pub fn calculate_hash(data: &str) -> u64 {
          42
      }

      pub struct Config {
          pub name: String,
      }

      pub enum Status {
          Active,
          Inactive,
      }

      pub trait Worker {
          fn execute(&self);
      }
    `;

    const result = await parseSourceFile("src/engine.rs", rustCode);

    expect(result.language).toBe("Rust");
    expect(result.symbols.some((s) => s.name === "calculate_hash" && s.kind === "function")).toBe(true);
    expect(result.symbols.some((s) => s.name === "Config" && s.kind === "class")).toBe(true);
    expect(result.symbols.some((s) => s.name === "Status" && s.kind === "type")).toBe(true);
    expect(result.symbols.some((s) => s.name === "Worker" && s.kind === "interface")).toBe(true);
  });

  it("identifies TSX files as TypeScript language", async () => {
    const tsxCode = `
      export function Button({ label }: { label: string }) {
        return <button>{label}</button>;
      }
    `;
    const result = await parseSourceFile("src/components/Button.tsx", tsxCode);
    expect(result.language).toBe("TypeScript");
    expect(result.symbols.some((s) => s.name === "Button" && s.kind === "function")).toBe(true);
  });
});
