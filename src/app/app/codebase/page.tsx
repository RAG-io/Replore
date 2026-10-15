"use client";

import { useState } from "react";
import Link from "next/link";

interface FileNode {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: FileNode[];
  size?: string;
  lines?: number;
}

const FILE_TREE: FileNode[] = [
  {
    name: "packages",
    path: "packages",
    type: "dir",
    children: [
      {
        name: "react",
        path: "packages/react",
        type: "dir",
        children: [
          {
            name: "src",
            path: "packages/react/src",
            type: "dir",
            children: [
              {
                name: "React.js",
                path: "packages/react/src/React.js",
                type: "file",
                size: "4.8 KB",
                lines: 84,
              },
              {
                name: "ReactHooks.js",
                path: "packages/react/src/ReactHooks.js",
                type: "file",
                size: "6.2 KB",
                lines: 112,
              },
              {
                name: "ReactElement.js",
                path: "packages/react/src/ReactElement.js",
                type: "file",
                size: "8.1 KB",
                lines: 168,
              },
            ],
          },
          {
            name: "index.d.ts",
            path: "packages/react/index.d.ts",
            type: "file",
            size: "18.4 KB",
            lines: 390,
          },
          {
            name: "package.json",
            path: "packages/react/package.json",
            type: "file",
            size: "1.2 KB",
            lines: 45,
          },
        ],
      },
      {
        name: "react-dom",
        path: "packages/react-dom",
        type: "dir",
        children: [
          {
            name: "src",
            path: "packages/react-dom/src",
            type: "dir",
            children: [
              {
                name: "ReactDOMRoot.js",
                path: "packages/react-dom/src/ReactDOMRoot.js",
                type: "file",
                size: "5.4 KB",
                lines: 96,
              },
            ],
          },
        ],
      },
      {
        name: "react-reconciler",
        path: "packages/react-reconciler",
        type: "dir",
        children: [
          {
            name: "src",
            path: "packages/react-reconciler/src",
            type: "dir",
            children: [
              {
                name: "ReactFiberWorkLoop.js",
                path: "packages/react-reconciler/src/ReactFiberWorkLoop.js",
                type: "file",
                size: "48.2 KB",
                lines: 1240,
              },
            ],
          },
        ],
      },
    ],
  },
  {
    name: "package.json",
    path: "package.json",
    type: "file",
    size: "3.4 KB",
    lines: 92,
  },
  {
    name: "CONTRIBUTING.md",
    path: "CONTRIBUTING.md",
    type: "file",
    size: "7.1 KB",
    lines: 140,
  },
];

const CODE_SNIPPET = `/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import {
  useState,
  useReducer,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useContext,
  useId,
} from './ReactHooks';

import {
  createElement,
  createFactory,
  cloneElement,
  isValidElement,
} from './ReactElement';

import {Component, PureComponent} from './ReactBaseClasses';
import {createContext} from './ReactContext';
import {forwardRef} from './ReactForwardRef';
import {memo} from './ReactMemo';

export {
  Component,
  PureComponent,
  createContext,
  forwardRef,
  memo,
  createElement,
  cloneElement,
  isValidElement,
  useState,
  useEffect,
  useContext,
  useReducer,
  useCallback,
  useMemo,
  useRef,
  useId,
};`;

export default function CodebasePage() {
  const [selectedFile, setSelectedFile] = useState("packages/react/src/React.js");
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({
    packages: true,
    "packages/react": true,
    "packages/react/src": true,
  });
  const [showExplanation, setShowExplanation] = useState(false);

  const toggleFolder = (path: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [path]: !prev[path],
    }));
  };

  const renderTree = (nodes: FileNode[], depth = 0) => {
    return nodes.map((node) => {
      const isExpanded = expandedFolders[node.path];
      const isSelected = selectedFile === node.path;

      if (node.type === "dir") {
        return (
          <div key={node.path} className="select-none">
            <div
              onClick={() => toggleFolder(node.path)}
              className="flex items-center gap-1.5 py-1 px-2 rounded-md hover:bg-[var(--color-bg-hover)] text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer transition-colors"
              style={{ paddingLeft: `${depth * 12 + 8}px` }}
            >
              <span className="text-[10px] text-[var(--color-text-tertiary)]">
                {isExpanded ? "▼" : "▶"}
              </span>
              <span className="text-xs">📁</span>
              <span className="font-mono text-xs">{node.name}</span>
            </div>
            {isExpanded && node.children && (
              <div>{renderTree(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      return (
        <div
          key={node.path}
          onClick={() => setSelectedFile(node.path)}
          className={`flex items-center gap-1.5 py-1 px-2 rounded-md text-xs cursor-pointer transition-colors ${
            isSelected
              ? "bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] font-medium border border-[rgba(0,180,216,0.3)]"
              : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]"
          }`}
          style={{ paddingLeft: `${depth * 12 + 16}px` }}
        >
          <span className="text-xs">📄</span>
          <span className="font-mono text-xs truncate">{node.name}</span>
        </div>
      );
    });
  };

  const codeLines = CODE_SNIPPET.split("\n");

  return (
    <div className="flex h-full bg-[var(--color-bg-base)] overflow-hidden">
      {/* Left Column: File Tree */}
      <div
        className="w-64 sm:w-72 flex-shrink-0 border-r border-[var(--color-border-default)] flex flex-col bg-[var(--color-bg-sidebar)] select-none"
      >
        <div className="p-3.5 border-b border-[var(--color-border-default)] flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider">
            Files (facebook/react)
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--color-bg-overlay)] text-[var(--color-brand-primary)]">
            main
          </span>
        </div>
        <div className="p-2 overflow-y-auto flex-1 space-y-0.5">
          {renderTree(FILE_TREE)}
        </div>
      </div>

      {/* Center Column: Source Code Viewer */}
      <div className="flex-1 flex flex-col min-w-0 bg-[var(--color-bg-base)] overflow-hidden">
        {/* Top File Breadcrumb Bar */}
        <div
          className="px-5 py-3 border-b border-[var(--color-border-default)] flex items-center justify-between flex-shrink-0"
          style={{ background: "var(--color-bg-surface)" }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs text-[var(--color-text-tertiary)]">📄</span>
            <span
              className="text-xs font-mono truncate"
              style={{ color: "var(--color-text-primary)" }}
            >
              {selectedFile}
            </span>
            <span className="text-[11px] text-[var(--color-text-tertiary)]">
              (84 lines • 4.8 KB)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowExplanation(!showExplanation)}
              className="btn-brand text-xs py-1 px-3 cursor-pointer flex items-center gap-1.5"
            >
              <span>✨</span>
              <span>{showExplanation ? "Hide Explanation" : "Explain this file"}</span>
            </button>
            <Link
              href="/app/chat"
              className="btn-outline text-xs py-1 px-3 no-underline hidden sm:inline-flex"
            >
              Chat
            </Link>
          </div>
        </div>

        {/* Code Content Area */}
        <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed bg-[var(--color-bg-base)]">
          <div className="min-w-full inline-block">
            {codeLines.map((line, idx) => (
              <div key={idx} className="flex hover:bg-[rgba(255,255,255,0.02)] py-0.5">
                <span
                  className="w-10 pr-4 text-right select-none flex-shrink-0 text-[var(--color-text-muted)]"
                >
                  {idx + 1}
                </span>
                <span
                  className="text-[var(--color-text-primary)] whitespace-pre"
                  style={{
                    color: line.startsWith("import") || line.startsWith("export")
                      ? "var(--color-brand-primary-light)"
                      : line.startsWith(" *") || line.startsWith("/*") || line.startsWith(" */")
                      ? "var(--color-text-tertiary)"
                      : line.includes("from")
                      ? "var(--color-warning)"
                      : "var(--color-text-primary)",
                  }}
                >
                  {line}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Column: Symbol Outline & Explanation */}
      <div className="w-72 lg:w-80 flex-shrink-0 border-l border-[var(--color-border-default)] flex flex-col bg-[var(--color-bg-card)] overflow-y-auto">
        <div className="p-3.5 border-b border-[var(--color-border-default)]">
          <span className="text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider">
            Symbol Outline & Repo Map
          </span>
        </div>

        <div className="p-4 space-y-5 text-xs">
          {showExplanation && (
            <div className="p-3.5 rounded-xl border border-[var(--color-border-accent)] bg-[rgba(0,180,216,0.08)] space-y-2 animate-fade-in">
              <span className="text-xs font-bold text-[var(--color-brand-primary)] flex items-center gap-1">
                ✨ File Role & Architecture
              </span>
              <p className="text-[11px] text-[var(--color-text-secondary)] m-0 leading-normal">
                `packages/react/src/React.js` acts as the main re-export barrel for public hook primitives and element creation helpers consumed by React end users.
              </p>
              <div className="text-[10px] font-mono text-[var(--color-text-tertiary)] pt-1 border-t border-[var(--color-border-muted)]">
                Citation: [[packages/react/src/React.js:1-68]]
              </div>
            </div>
          )}

          {/* Exported Symbols */}
          <div className="space-y-2">
            <span className="text-[11px] font-semibold text-[var(--color-text-tertiary)] uppercase">
              Exported Primitives
            </span>
            <div className="space-y-1">
              {[
                { name: "useState", type: "function", line: "L24" },
                { name: "useEffect", type: "function", line: "L31" },
                { name: "createElement", type: "function", line: "L62" },
                { name: "Component", type: "class", line: "L48" },
                { name: "createContext", type: "function", line: "L52" },
                { name: "memo", type: "function", line: "L56" },
              ].map((symbol) => (
                <div
                  key={symbol.name}
                  className="flex items-center justify-between p-2 rounded-lg bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)] hover:border-[var(--color-border-accent)] transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] px-1 rounded bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] font-mono">
                      {symbol.type}
                    </span>
                    <span className="font-mono text-xs text-[var(--color-text-primary)]">
                      {symbol.name}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-[var(--color-text-tertiary)]">
                    {symbol.line}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
