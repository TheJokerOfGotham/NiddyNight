#!/usr/bin/env node
/**
 * Mechanical documentation checks, no dependencies:  node scripts/check-docs.mjs
 *  - relative Markdown links resolve, including #heading anchors in .md targets
 *  - repository paths written as `code` in the knowledge-base docs exist
 *  - every file in docs/ is linked from docs/INDEX.md
 *  - every `paths:` glob in .claude/rules/ matches at least one file
 * It says nothing about whether the prose is true.
 */
import * as fs from "node:fs";
const { existsSync, readdirSync, readFileSync } = fs;
const globSync = fs.globSync; // Node 22+; the glob check is skipped on 20
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const list = (dir) => readdirSync(join(root, dir)).filter((f) => f.endsWith(".md")).map((f) => `${dir}/${f}`);
const rules = list(".claude/rules");
const docs = ["CLAUDE.md", "README.md", ...list("docs"), ...rules];
// Historical records may name files that have since been removed, so only these get the path check.
const pathChecked = new Set(
  ["INDEX", "PROJECT_OVERVIEW", "ARCHITECTURE", "CODEBASE_MAP", "SYSTEMS", "DATA_FLOW", "COMPONENTS", "API_REFERENCE",
   "CONFIGURATION", "DEVELOPMENT_WORKFLOW", "TESTING", "DECISIONS", "TROUBLESHOOTING"].map((n) => `docs/${n}.md`).concat("CLAUDE.md"),
);

const prose = (text) => text.replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, "");
const anchors = (text) => {
  const seen = new Map();
  return new Set([...prose(text).matchAll(/^#{1,6}\s+(.+)$/gm)].map(([, h]) => {
    const slug = h.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    return n ? `${slug}-${n}` : slug;
  }));
};

const problems = [];
let links = 0, paths = 0;
for (const doc of docs) {
  const text = prose(read(doc));
  for (const [, target] of text.replace(/`[^`\n]*`/g, "").matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z]+:/i.test(target)) continue;
    links++;
    const [file, anchor] = target.split("#");
    const abs = file ? resolve(root, dirname(doc), file) : join(root, doc);
    if (!existsSync(abs)) { problems.push(`${doc}: broken link ${target}`); continue; }
    if (anchor && abs.endsWith(".md") && !anchors(readFileSync(abs, "utf8")).has(anchor)) problems.push(`${doc}: missing heading ${target}`);
  }
  if (!pathChecked.has(doc)) continue;
  for (const [, p] of text.matchAll(/`((?:client|server|shared|tests|scripts|docs|\.claude)\/[^`\s]*)`/g)) {
    if (/[*<>{}]/.test(p) || /(^|\/)(dist|\.env)(\/|$)/.test(p)) continue;
    paths++;
    if (!existsSync(join(root, p))) problems.push(`${doc}: path does not exist: ${p}`);
  }
}

const index = read("docs/INDEX.md");
for (const d of list("docs")) {
  const name = relative("docs", d);
  if (name !== "INDEX.md" && !index.includes(`](${name}`)) problems.push(`docs/INDEX.md: does not link ${d}`);
}

for (const rule of rules) {
  const front = read(rule).match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  for (const [, glob] of front.matchAll(/^\s*-\s*"([^"]+)"/gm)) {
    if (globSync && globSync(glob, { cwd: root }).length === 0) problems.push(`${rule}: paths glob matches nothing: ${glob}`);
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`docs ok: ${docs.length} files, ${links} links, ${paths} paths`);
