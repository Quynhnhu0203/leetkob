#!/usr/bin/env node
// Fails a pull request that weakens the checks unless a teammate approved it.
//
//   node tools/check-test-edits.mjs <base> <head>     diff the two commits (CI)
//   node tools/check-test-edits.mjs --stdin           read a unified diff from stdin (tests)
//
// Adding tests is always fine. These need a human other than the PR author:
//   - a line removed or changed in test/, eval-own/, the CI workflows, vitest.config.ts or this file
//   - .skip / .only / .todo added to a test
//   - any change at all in eval/ (the published dev set)
// The approval is a GitHub review on the PR's latest commit. A label would not do: an assistant
// working under the author's account could add one, but GitHub lets nobody approve their own PR.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const NO_REMOVAL = ["test/", "eval-own/", ".github/workflows/"];
const NO_REMOVAL_FILES = ["vitest.config.ts", "tools/check-test-edits.mjs"];
const FROZEN = "eval/";
// At the start of the line, so a test that only mentions `it.skip` in a string is not flagged.
const DISABLED_TEST = /^\+\s*(?:it|test|describe)(?:\.\w+)*\.(?:skip|only|todo|skipIf|runIf)\b/;

function findEdits(diff) {
  const edits = [];
  let file = "";
  let inHunk = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      // With --no-renames both sides name the same path.
      const rest = line.slice("diff --git a/".length);
      file = rest.slice(0, (rest.length - " b/".length) / 2);
      inHunk = false;
      if (file.startsWith(FROZEN)) edits.push({ file, why: "eval/ is frozen", text: "" });
      continue;
    }
    if (line.startsWith("@@")) {
      inHunk = true;
      continue;
    }
    const guarded =
      NO_REMOVAL.some((dir) => file.startsWith(dir)) || NO_REMOVAL_FILES.includes(file);
    if (!guarded) continue;
    if (!inHunk) {
      if (/^(deleted file|Binary files)/.test(line)) edits.push({ file, why: line, text: "" });
      continue;
    }
    if (line.startsWith("-") && line.slice(1).trim() !== "") {
      edits.push({ file, why: "line removed or changed", text: line.slice(1).trim() });
    }
    if (line.startsWith("+") && file.startsWith("test/") && DISABLED_TEST.test(line)) {
      edits.push({ file, why: "test disabled", text: line.slice(1).trim() });
    }
  }
  return edits;
}

async function teammateApproval() {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER, PR_AUTHOR, HEAD_SHA } = process.env;
  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY || !PR_NUMBER || !PR_AUTHOR || !HEAD_SHA)
    return undefined;
  const latest = new Map();
  for (let page = 1; ; page++) {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPOSITORY}/pulls/${PR_NUMBER}/reviews?per_page=100&page=${page}`,
      {
        headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
      },
    );
    if (!res.ok) throw new Error(`GitHub reviews API answered ${res.status}`);
    const reviews = await res.json();
    for (const r of reviews) {
      // A later plain comment does not withdraw an approval.
      if (r.user && r.state !== "COMMENTED") latest.set(r.user.login, r);
    }
    if (reviews.length < 100) break;
  }
  // The repository is public, so a stranger can approve too: only teammates count.
  for (const [login, r] of latest) {
    if (
      login !== PR_AUTHOR &&
      r.state === "APPROVED" &&
      r.commit_id === HEAD_SHA &&
      ["OWNER", "MEMBER", "COLLABORATOR"].includes(r.author_association)
    ) {
      return login;
    }
  }
  return undefined;
}

const [base, head] = process.argv.slice(2);
if (base !== "--stdin" && (!base || !head)) {
  console.error("usage: check-test-edits.mjs <base> <head> | --stdin");
  process.exit(2);
}
const diff =
  base === "--stdin"
    ? readFileSync(0, "utf8")
    : execFileSync(
        "git",
        [
          "-c",
          "core.quotePath=false",
          "diff",
          "--no-renames",
          "--no-color",
          "--no-ext-diff",
        ].concat(["--src-prefix=a/", "--dst-prefix=b/", "--unified=0", `${base}...${head}`]),
        { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
      );

const edits = findEdits(diff);
if (edits.length === 0) {
  console.log("OK: no existing test, label or CI check was removed or changed.");
  process.exit(0);
}
console.log(`${edits.length} protected edit(s):`);
for (const e of edits.slice(0, 50)) console.log(`  ${e.file}: ${e.why}${e.text && `: ${e.text}`}`);
if (edits.length > 50) console.log(`  ... and ${edits.length - 50} more`);

const approver = await teammateApproval();
if (approver) {
  console.log(`OK: @${approver} approved the PR's latest commit.`);
  process.exit(0);
}
console.log(
  "::error::This PR changes existing tests, eval data or CI checks. A teammate other than the " +
    "author must approve its latest commit; then re-run this job.",
);
process.exit(1);
