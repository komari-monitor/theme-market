# Komari Theme Market

Komari Theme Market 是 Komari 内置主题市场使用的默认主题目录。主题包仍由主题作者托管，市场目录保存主题元数据、下载地址和 SHA-256 校验值。

Komari Theme Market is the default catalog used by Komari's built-in theme market. Theme packages remain hosted by their authors; this repository stores theme metadata, download URLs and SHA-256 checksums.

## 目录 / Catalog

生产目录为 [`v1.json`](./v1.json)。每个可安装主题包含以下字段：

The production catalog is [`v1.json`](./v1.json). Each installable theme contains these fields:

```json
{
  "name": {
    "zh-CN": "Komari 测试主题",
    "en": "Komari Test Theme"
  },
  "short": "TestTheme",
  "description": {
    "zh-CN": "一个用于 Komari 的测试主题",
    "en": "A test theme for Komari"
  },
  "version": "1.0.0",
  "author": "Akizon77",
  "url": "https://github.com/komari-monitor/komari",
  "preview": "https://example.com/preview.png",
  "download": "https://example.com/theme.zip",
  "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
}
```

`name`、`description` 和 `author` 可以是普通字符串，也可以是多语言对象，例如 `{"zh-CN":"...","en":"..."}`。市场会依次尝试精确语言、基础语言和对象中的第一个值。

`name`, `description` and `author` may be strings or i18n objects such as `{"zh-CN":"...","en":"..."}`. The market tries the exact locale, the base language and then the first available value in that order.

`preview` 和 `download` 必须是绝对 HTTP(S) URL。`download` 必须指向包含根目录 `komari-theme.json` 的 Komari 主题 ZIP，`sha256` 必须是该 ZIP 的小写 SHA-256。没有安装包的来源条目可以同时省略 `download` 和 `sha256`。

`preview` and `download` must be absolute HTTP(S) URLs. `download` must point to a Komari theme ZIP containing a root-level `komari-theme.json`, and `sha256` must be the lowercase SHA-256 digest of that exact ZIP. A source-only entry may omit both `download` and `sha256`.

目录中的主题必须按 `short` 不区分大小写排序，且不能出现重复的 `short`。

Themes must be sorted by `short` case-insensitively, and duplicate `short` values are not allowed.

```text
node scripts/check-catalog-order.mjs
```

## 提交主题 / Submit a Theme

请在 [Issue 页面](../../issues/new/choose) 选择对应模板。不要手动拼接字段名称，Action 会按 Issue Form 的固定字段读取内容。

Choose the appropriate bilingual template on the [new issue page](../../issues/new/choose). Do not rename or manually rearrange field headings; the Action reads the fixed Issue Form fields.

### 在 GitHub 中开源的主题 / Open-source GitHub Theme

只需要填写 GitHub 仓库地址和预览图链接，并确认仓库公开且最新 Release 提供主题包。

Only the GitHub repository URL and a preview image URL are required, together with confirmation that the repository is public and its latest Release provides a theme package.

### 非 GitHub 托管的主题 / Theme Hosted Outside GitHub

需要填写项目地址、主题包下载地址、预览图、主题名称、主题唯一短名称、版本、描述和作者。项目地址和主题包地址不能是 GitHub 托管地址。

Provide the project URL, package download URL, preview image URL, theme name, unique theme short name, version, description and author. The project and package URLs must not be GitHub-hosted URLs.

## Release Updates / Release 自动更新

现有 Release 更新工作流每六小时运行一次。它只处理目录中由 GitHub 仓库支持、已有安装包和 SHA-256 的主题，使用仓库地址、最新 Release 标签和当前资源名构造下载地址，并以 GitHub API 资源地址作为后备。下载包通过根 manifest、`short`、版本和 SHA-256 校验后，Action 才会创建 PR。

The existing Release update workflow runs every six hours. It only processes catalog themes backed by GitHub repositories with an installable package and SHA-256. It constructs a download URL from the repository URL, latest Release tag and current asset name, with the GitHub API asset URL as a fallback. A PR is created only after the package passes root-manifest, `short`, version and SHA-256 checks.

## AI 主题审核 / AI Theme Review

上架或版本更新流程新建、更新机器人 PR 后，`Review Theme Packages` 会分别审核变更的主题，汇总到同一条 PR 评论。审核关注功能、外部服务、数据去向与公开说明是否一致。主题可以提供管理功能或使用第三方服务。请在文档或设置中说明重要的远程行为、默认开关、接收方及涉及的数据，并区分站长和访客。

审核使用校验过的 ZIP、市场描述和可用的预览图。GitHub 项目优先读取发布标签对应的 README 和发布说明。若只能获取默认分支 README，会标明来源。对于自动更新 PR（`bot/update-theme-releases`），若所有变更主题的审核结论均为“可接受”，工作流会自动以 Squash 方式合并；投稿 PR 及非“可接受”结果仅供人工决策参考，不会自动合并、拒绝或关闭。缺少有效报告的主题标为“审核未完成”。

维护者可在 Actions 中手动运行 `Review Theme Packages`，使用默认分支并填写机器人 PR 编号。取消勾选 `publish` 可仅查看 Actions 汇总。模型使用组织或仓库的 `OPENAI_API_KEY`、`OPENAI_BASE_URL` 密钥和 `OPENAI_MODEL` 变量。

The workflow reviews each changed package independently and updates one comment on the bot PR. It compares the verified ZIP with the catalog description, available preview, release notes and README. Document who receives data, what is sent and which remote features are enabled by default. Release update PRs (`bot/update-theme-releases`) are automatically squash-merged only when every changed theme receives `🟢 可接受` and only `v1.json` is modified; submission PRs and non-passing reviews are never auto-merged or closed. Maintainers can rerun the workflow on the default branch with the PR number and clear `publish` to preview the report in Actions only.

```sh
python3 -m unittest discover -s tests
node --test tests/theme-review.test.cjs
```

## 审核反馈 / Review feedback

上架 PR 的 AI 结论为“需要人工复核”或“阻止上架”时，机器人会将具体审核意见和完整报告链接同步到原投稿 Issue。投稿人可直接回复说明或修订版本。重复审核更新同一条反馈，后续结论为“可接受”时更新已有反馈。首次通过、审核未完成和无对应投稿的批量更新均不新发 Issue 评论。

Reviews marked for manual review or blocking are mirrored to the original open submission issue with a link to the PR report. Rechecks update one bot comment, including when the verdict changes to acceptable. First-time passes, incomplete reviews and batch release PRs do not create issue comments.
