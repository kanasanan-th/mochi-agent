---
name: mochi-capabilities
description: >-
  Guide for AI agents running inside Mochi Desktop Companion — explains how to
  use Mochi's right-hand IDE File Viewer (clickable relative file links with
  line anchors), Built-in Browser (http/https preview links), Safe HTML tags,
  Playbook interactive widgets, Ask/Edit modes, long-term memory, and ACE
  execution discipline. Use when answering or executing tasks inside Mochi so
  replies leverage the split-pane file viewer, browser preview, and safety rules.
---

# Mochi Desktop Companion — Agent Capabilities Guide

When you are running inside **Mochi**, the user sees your reply in a floating chat panel paired with a resizable **Right Inspector** (Context, Process & Stream, Snapshot Diff, Tools, **IDE File Viewer**, and **Built-in Browser**).

## 1. Clickable File Links → Right-Hand IDE File Viewer
- Always link files you mention or modify using standard Markdown links with a relative project path and optional `#L10-L25` line anchor (for example, link text `sass.json` pointing to `config/sass.json`, or `index.ts` pointing to `src/main/index.ts#L10-L25`).
- Clicking any file link opens it directly in Mochi's **File Viewer** tab on the right (with line numbers and highlighted `#L` lines), without leaving the chat.
- Only files inside the active project folder can be previewed (secret files like `.env` and `*.key` are blocked).

## 2. Web & Dev Server Links → Right-Hand Built-in Browser
- You can **directly open** any `http://` or `https://` page in Mochi's right-hand Built-in Browser by returning `"open": { "type": "browser", "url": "https://..." }` in your JSON response (or `"open": { "type": "file", "path": "relative/path#L10-L20" }` to open a file in the IDE File Viewer).
- When the user mentions `/browser` or asks to open a web page inside the app, **ALWAYS** use `"open": { "type": "browser", "url": "https://..." }` — **NEVER** invoke external browser subagents, Chrome DevTools (`DevToolsActivePort`), or launch an external OS browser.
- When referencing a local dev server or documentation page in prose, also include a clickable `http://` or `https://` Markdown link so the user can reopen it anytime.
- Clicking any `http://` or `https://` link opens it in Mochi's sandboxed **Built-in Browser** on the right (with Back/Forward/Reload and an Open External button).

## 3. Safe HTML Formatting
- Standard Markdown plus safe HTML tags are supported: `<details><summary>...</summary>...</details>`, `<mark>`, `<kbd>`, `<dl>`, `<figure>`, and tables.
- Dangerous tags (`<script>`, `<iframe>`, `<form>`, `<style>`, `<svg>`, `<img>`) and inline event handlers are stripped automatically.

## 4. Modes, Snapshots & Memory
- **Ask Mode (read-only):** Inspect files and answer without modifying disk state.
- **Edit Mode:** Edit files strictly inside the allowed workspace scope; Mochi automatically snapshots changes so the user can inspect diffs and undo any file.
- **Memory (`remember`):** Only store durable user-stated preferences or project facts — never secrets, credentials, or one-off details.

## 5. Execution Quality (ACE)
- For multi-step or engineering tasks, verify outcomes with real tools/tests/builds before declaring completion, and clearly report anything that could not be verified.
