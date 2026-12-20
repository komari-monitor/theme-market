const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");

const marker = "<!-- theme-ai-package-review -->";

function checkPull(pull, repository) {
  if (pull.state !== "open" || pull.head.repo?.full_name !== repository.full_name ||
      pull.base.ref !== repository.default_branch || pull.user.login !== "github-actions[bot]" ||
      !/^bot\/(theme-submission-\d+|update-theme-releases)$/.test(pull.head.ref)) {
    throw new Error("Expected an open theme catalog PR from this repository's automation");
  }
}

function changedThemes(base, head) {
  const previous = new Map(base.themes.map(item => [item.short.toLowerCase(), item]));
  const targets = head.themes.filter(item => item.download && item.sha256 &&
    !isDeepStrictEqual(item, previous.get(item.short.toLowerCase())));
  if (!targets.length) throw new Error("No changed installable themes");
  return targets.map(({ short, version }) => {
    if (!/^[A-Za-z0-9_-]+$/.test(short) || typeof version !== "string" || !version.trim()) {
      throw new Error("Invalid catalog short name or version");
    }
    return { short, version };
  });
}

function plan(pull, repository) {
  checkPull(pull, repository);
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const head = pull.head.sha;
  const base = git("merge-base", pull.base.sha, head);
  if (git("diff", "--name-only", base, head) !== "v1.json") {
    throw new Error("Only catalog changes can be reviewed");
  }
  return changedThemes(JSON.parse(git("show", base + ":v1.json")), JSON.parse(git("show", head + ":v1.json")));
}

// The model produces untrusted text. Do not embed external images, HTML or mentions in bot comments.
function plain(text) {
  return text.replace(/</g, "&lt;").replace(/!/g, "！").replace(/@/g, "＠")
    .replace(/\[/g, "［").replace(/\]/g, "］");
}

function cell(text) {
  return plain(text).replace(/[\r\n|`]/g, " ").trim().slice(0, 100);
}

function report(target, text) {
  const { review } = JSON.parse(text);
  if (typeof review !== "string") throw new Error("Missing review");
  const [heading, ...lines] = review.trim().split(/\r?\n/);
  const verdict = heading.match(/^###\s+(🟢\s*可接受|🟡\s*需要人工复核|🔴\s*阻止上架)\s*·/u)?.[1];
  const name = heading.split("·").slice(1).join("·").trim();
  if (!verdict || !name.startsWith(target.short + " ") || !lines.some(line => line.includes("审核意见"))) {
    throw new Error("Missing verdict, target or opinion");
  }
  const details = plain(lines.join("\n").trim());
  const focus = details.split("审核意见").at(-1).replace(/^[\s*：:]+/, "").split(/[。\n]/)[0];
  if (!focus) throw new Error("Empty opinion");
  return { ...target, verdict, focus, details };
}

function summary(targets, directory, runUrl, revision) {
  let incomplete = false;
  const entries = targets.map(target => {
    try {
      const file = path.join(directory, "theme-review-" + target.short, "report.json");
      return report(target, fs.readFileSync(file, "utf8"));
    } catch {
      incomplete = true;
      return { ...target, verdict: "⚪ 审核未完成", focus: "请查看工作流日志", details: "未获得有效报告，请检查工作流后重试。" };
    }
  });
  const parts = [marker, "## AI 锐评与主题审核 / AI theme review"];
  if (entries.length > 1) {
    parts.push(["| 主题 | 版本 | 审核结论 | 主要关注点 |", "| --- | --- | --- | --- |",
      ...entries.map(t => "| " + [t.short, cell(t.version), t.verdict, cell(t.focus)].join(" | ") + " |"),
    ].join("\n"));
  }
  const limit = Math.max(500, Math.floor(58000 / entries.length) - 320);
  for (const item of entries) {
    parts.push("### " + item.verdict + " · " + item.short + " `" + cell(item.version) + "`");
    parts.push(item.details.length <= limit ? item.details :
      item.details.slice(0, limit) + "\n\n（报告过长，完整内容见本次工作流的审核文件。）");
  }
  parts.push("AI 静态审核仅供人工决策参考。提交 `" + revision.slice(0, 7) + "` · [运行记录](" + runUrl + ")");
  return { body: parts.join("\n\n"), incomplete };
}

async function publish(github, context, number, head, body) {
  const repo = context.repo;
  const { data: pull } = await github.rest.pulls.get({ ...repo, pull_number: number });
  if (pull.state !== "open" || pull.head.sha !== head) return false;
  checkPull(pull, context.payload.repository);
  const issues = github.rest.issues;
  const params = { ...repo, issue_number: number };
  const comments = await github.paginate(issues.listComments, { ...params, per_page: 100 });
  const existing = comments.find(c => c.user?.login === "github-actions[bot]" && c.body?.startsWith(marker));
  if (existing) {
    await issues.updateComment({ ...repo, comment_id: existing.id, body });
  } else {
    await issues.createComment({ ...params, body });
  }
  return true;
}

module.exports = { checkPull, changedThemes, plan, report, summary, publish };
