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

  it("parses functions, classes, and imports from Python source code", async () => {
    const pythonCode = `
import os, sys
from ..core import Engine
from .utils import helper

def calculate_metrics(data):
    return len(data)

class MetricCollector:
    def collect(self):
        return True
`;
    const result = await parseSourceFile("pkg/metrics.py", pythonCode);
    expect(result.language).toBe("Python");
    expect(result.symbols.some((s) => s.name === "calculate_metrics" && s.kind === "function")).toBe(true);
    expect(result.symbols.some((s) => s.name === "MetricCollector" && s.kind === "class")).toBe(true);
    expect(result.imports).toContain("os");
    expect(result.imports).toContain("sys");
    expect(result.imports).toContain("..core");
    expect(result.imports).toContain(".utils");
  });

  it("parses functions, structs, and imports from Go source code", async () => {
    const goCode = `
package main

import (
    "fmt"
    "net/http"
)

type ServerConfig struct {
    Port int
}

func StartServer(cfg ServerConfig) error {
    return nil
}
`;
    const result = await parseSourceFile("cmd/server/main.go", goCode);
    expect(result.language).toBe("Go");
    expect(result.symbols.some((s) => s.name === "StartServer" && s.kind === "function")).toBe(true);
    expect(result.symbols.some((s) => s.name === "ServerConfig" && s.kind === "type")).toBe(true);
    expect(result.imports).toContain("fmt");
    expect(result.imports).toContain("net/http");
  });

  it("extracts arrow function variable declarators and require imports in TS/JS", async () => {
    const jsCode = `
const path = require("path");
const fs = require("fs");

export const handleRequest = (req, res) => {
  return res.send("ok");
};

const internalWorker = function(task) {
  return task;
};
`;
    const result = await parseSourceFile("src/handler.js", jsCode);
    expect(result.symbols.some((s) => s.name === "handleRequest" && s.kind === "function")).toBe(true);
    expect(result.symbols.some((s) => s.name === "internalWorker" && s.kind === "function")).toBe(true);
    expect(result.imports).toContain("path");
    expect(result.imports).toContain("fs");
  });

  it("parses Flow-annotated JavaScript files with tsx grammar cleanly", async () => {
    const flowCode = `
// @flow
import type { Fiber } from "./ReactInternalTypes";
import { useState } from "react";

export function mountComponent(props: { id: string }): void {
  return;
}
`;
    const result = await parseSourceFile("packages/react/src/mount.js", flowCode);
    expect(result.symbols.some((s) => s.name === "mountComponent" && s.kind === "function")).toBe(true);
    expect(result.imports).toContain("./ReactInternalTypes");
    expect(result.imports).toContain("react");
  });
});
