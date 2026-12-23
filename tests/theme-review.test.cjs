const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { checkPull, changedThemes, report, summary, publish } = require("../scripts/theme-review.cjs");

const repo = { full_name: "owner/repo", default_branch: "main" };
const context = { repo: { owner: "owner", repo: "repo" }, payload: { repository: repo } };
const pull = {
  state: "open", user: { login: "github-actions[bot]" }, base: { ref: "main" },
  head: { ref: "bot/theme-submission-17", repo, sha: "revision" },
};
const target = { short: "Demo", version: "1.0" };
const cat = { ...target, download: "https://example.org", sha256: "123" };
function example(verdict) {
  return JSON.stringify({ review: "### " + verdict + " · Demo `1.0`\n\n> 💬 Example\n\n**审核意见**\n\n有说明。\n@user ![x](https://example.org) <img>" });
}

test("only same-repo bot catalog PRs", () => {
  checkPull(pull, repo);
  checkPull({ ...pull, head: { ...pull.head, ref: "bot/update-theme-releases" } }, repo);
  for (const other of [{ state: "closed" }, { user: { login: "other" } }, { base: { ref: "x" } },
    { head: { ...pull.head, repo: null } }, { head: { ...pull.head, ref: "other" } }]) {
    assert.throws(() => checkPull({ ...pull, ...other }, repo));
  }
});

test("only changed installable packages", () => {
  const base = { themes: [cat] };
  assert.throws(() => changedThemes(base, base));
  const head = { themes: [{ ...cat, sha256: "abc" }, { short: "Link" }, { ...cat, short: "Second" }] };
  assert.deepEqual(changedThemes(base, head), [target, { ...target, short: "Second" }]);
});

test("all verdicts, malformed report and wrong theme", () => {
  for (const verdict of ["🟢 可接受", "🟡 需要人工复核", "🔴 阻止上架"]) {
    const result = report(target, example(verdict));
    assert.equal(result.verdict, verdict);
    assert.equal(result.focus, "有说明");
    assert.doesNotMatch(result.details, /@user|!\[|<img/);
  }
  for (const bad of ["{}", "oops", example("unknown"), example("🟢 可接受").replace("Demo", "Other")]) {
    assert.throws(() => report(target, bad));
  }
});

test("batch summary preserves valid results on partial failure", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  fs.mkdirSync(path.join(dir, "theme-review-Demo"));
  fs.writeFileSync(path.join(dir, "theme-review-Demo", "report.json"), example("🟢 可接受"));
  const single = summary([target], dir, "url", "revision");
  assert.equal(single.incomplete, false);
  assert.equal(single.allAcceptable, true);
  assert.doesNotMatch(single.body, /主要关注点/);
  const batch = summary([target, { ...target, short: "Missing" }], dir, "url", "revision");
  assert.equal(batch.incomplete, true);
  assert.equal(batch.allAcceptable, false);
  assert.match(batch.body, /主要关注点/);
  assert.match(batch.body, /🟢 可接受/);
  assert.match(batch.body, /⚪ 审核未完成/);
  fs.mkdirSync(path.join(dir, "theme-review-Second"));
  fs.writeFileSync(path.join(dir, "theme-review-Second", "report.json"), example("🟢 可接受").replace("Demo", "Second"));
  assert.equal(summary([target, { ...target, short: "Second" }], dir, "url", "revision").allAcceptable, true);
  fs.writeFileSync(path.join(dir, "theme-review-Second", "report.json"), example("🟡 需要人工复核").replace("Demo", "Second"));
  assert.equal(summary([target, { ...target, short: "Second" }], dir, "url", "revision").allAcceptable, false);
});

test("post once, update existing bot review, skip stale heads", async () => {
  const comments = [];
  const issues = {
    createComment: ({ body }) => comments.push({ id: 42, user: pull.user, body }),
    updateComment: ({ comment_id, body }) => { assert.equal(comment_id, 42); comments[0].body = body; },
  };
  const api = { rest: { pulls: { get: () => ({ data: pull }) }, issues }, paginate: () => comments };
  const marker = "<!-- theme-ai-package-review -->";
  assert.equal(await publish(api, context, 18, "revision", marker + "A"), true);
  assert.equal(await publish(api, context, 18, "revision", marker + "B"), true);
  assert.equal(await publish(api, context, 18, "old", marker + "C"), false);
  assert.equal(comments.length, 1);
  assert.equal(comments[0].body, marker + "B");
});
