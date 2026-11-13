import { describe, it, expect } from "vitest";
import { parseSourceFile, extractRegexImports, extractRegexSymbols, stripComments } from "../src/core/indexer/parser";

describe("Flow Tolerance & Error-Tolerant Parser (§8.1 / Phase 4.2)", () => {
  it("extracts imports from Flow-typed files with import typeof and import type", async () => {
    const code = `
      // @flow
      import typeof React from "react";
      import type { Fiber, FiberRoot } from "./ReactInternalTypes";
      import { useState, useEffect } from "react";
      import * as Scheduler from "scheduler";

      export function updateContainer(): void {
        return;
      }
    `;

    const result = await parseSourceFile("packages/react-reconciler/src/ReactFiberReconciler.js", code);
    expect(result.imports).toContain("react");
    expect(result.imports).toContain("./ReactInternalTypes");
    expect(result.imports).toContain("scheduler");
    expect(result.symbols.some((s) => s.name === "updateContainer" && s.kind === "function")).toBe(true);
  });

  it("handles Flow exact object types {| |} and nullable types ?Type cleanly", async () => {
    const code = `
      // @flow
      import type { Context } from "./Context";

      type Props = {|
        id: ?string,
        count: number,
        callback: ?() => void,
      |};

      opaque type ComponentId = string;

      export function Render(props: Props): boolean {
        return true;
      }
    `;

    const result = await parseSourceFile("packages/react/src/Render.js", code);
    expect(result.imports).toContain("./Context");
    expect(result.symbols.some((s) => s.name === "Props" && s.kind === "type")).toBe(true);
    expect(result.symbols.some((s) => s.name === "Render" && s.kind === "function")).toBe(true);
  });

  it("extracts re-exports (export ... from) and dynamic imports", async () => {
    const code = `
      export { default as ReactSharedInternals } from "./ReactSharedInternals";
      export { useState, useReducer } from "./ReactHooks";
      export * from "./ReactElement";
      export * as Flags from "./ReactFlags";

      export function loadAsync(): Promise<void> {
        return import("./AsyncModule").then((m) => m.run());
      }
    `;

    const result = await parseSourceFile("packages/react/index.js", code);
    expect(result.imports).toContain("./ReactSharedInternals");
    expect(result.imports).toContain("./ReactHooks");
    expect(result.imports).toContain("./ReactElement");
    expect(result.imports).toContain("./ReactFlags");
    expect(result.imports).toContain("./AsyncModule");
  });

  it("extracts Flow component syntax as function symbol", async () => {
    const code = `
      // @flow
      import type { Node } from "react";

      component Header(title: string, subtitle: ?string) {
        return <div title={title}>{subtitle}</div>;
      }
    `;

    const result = await parseSourceFile("packages/react/src/Header.js", code);
    expect(result.symbols.some((s) => s.name === "Header" && s.kind === "function")).toBe(true);
    expect(result.imports).toContain("react");
  });

  it("recovers symbols and imports even when tree-sitter produces ERROR nodes", async () => {
    const brokenCode = `
      // @flow
      import { type Foo, typeof Bar, %checks } from "./unusual-flow";
      import { legitimateImport } from "./legit";

      function validFunction() {
        return 42;
      }

      // Syntax error with mismatched tokens
      const bad = ({[<>>>
    `;

    const result = await parseSourceFile("packages/react/src/broken.js", brokenCode);
    expect(result.hasParseErrors).toBe(true);
    expect(result.imports).toContain("./legit");
    expect(result.symbols.some((s) => s.name === "validFunction" && s.kind === "function")).toBe(true);
  });

  it("strips comments before extracting regex imports so fake imports in comments are ignored", () => {
    const commentedCode = `
      // import "fake-single-line";
      /*
        import "fake-multi-line-1";
        const x = require("fake-require");
      */
      import { real } from "./real-module";
      const y = require("./real-require");
    `;

    const stripped = stripComments(commentedCode);
    expect(stripped).not.toContain("fake-single-line");
    expect(stripped).not.toContain("fake-multi-line-1");
    expect(stripped).not.toContain("fake-require");

    const imports = extractRegexImports(commentedCode);
    expect(imports).toContain("./real-module");
    expect(imports).toContain("./real-require");
    expect(imports).not.toContain("fake-single-line");
    expect(imports).not.toContain("fake-multi-line-1");
    expect(imports).not.toContain("fake-require");
  });

  it("extracts symbols using regex fallback for components and functions", () => {
    const code = `
      component Card(title: string) { return <div>{title}</div>; }
      function calculateTotal(items: number[]) { return 0; }
      class Container {}
    `;
    const symbols = extractRegexSymbols(code);
    expect(symbols.some((s) => s.name === "Card" && s.kind === "function")).toBe(true);
    expect(symbols.some((s) => s.name === "calculateTotal" && s.kind === "function")).toBe(true);
    expect(symbols.some((s) => s.name === "Container" && s.kind === "class")).toBe(true);
  });

  it("never throws an uncaught error on malformed input", async () => {
    const malformed = "\x00\x01\x02\x03\xff\xfe random garbage binary << >> {{ }}";
    const result = await parseSourceFile("src/garbage.ts", malformed);
    expect(result).toBeDefined();
    expect(result.path).toBe("src/garbage.ts");
    expect(result.language).toBe("TypeScript");
    expect(Array.isArray(result.symbols)).toBe(true);
    expect(Array.isArray(result.imports)).toBe(true);
  });
});
