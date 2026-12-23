# 华东野老微信公众号工作流指南 (AGENTS.md)

本工作区用于运营个人微信公众号 **「华东野老」**，通过两个本地仓库协同完成「写作 / 排版 → 推送到微信草稿箱 → 历史文章归档 → 推送 GitHub 备份」闭环。

## 本地仓库布局

| 角色 | 相对路径 / 环境变量 | 远程仓库 | 说明 |
| --- | --- | --- | --- |
| 推送工具 (CLI) | `.`（当前仓库根目录） | `https://github.com/ylfeng250/wearticle` | 零依赖 Node.js CLI（`bin/wearticle.js`），负责图片上传、草稿箱管理与群发操作 |
| 历史归档仓库 | `../wx_blog`（可用 `WX_BLOG_REPO` 覆盖） | `https://github.com/ylfeng250/wx_blog` | 保存「华东野老」历史图文 Markdown、`*.assets/` 配图、`INDEX.md` 与 `articles.json` |

## 技能路由（按任务按需激活）

本工作区在 `.agents/skills/` 下配置了两个专职技能，执行对应任务前**必须先阅读对应 `SKILL.md`**：

1. **文章推送与草稿管理** → 激活 [`wx-publish-article`](.agents/skills/wx-publish-article/SKILL.md)
   - 触发场景：上传正文图片/封面图、创建或更新微信公众号草稿（普通图文 `news` / 小绿书 `newspic`）、查询/管理草稿箱、发送预览消息或群发消息。
2. **历史文章管理与 GitHub 存档** → 激活 [`wx-blog-archive`](.agents/skills/wx-blog-archive/SKILL.md)
   - 触发场景：检索历史文章/防重复选题/参考历史写作风格、将新写或新推送的文章按规范归档到历史仓库（默认 `../wx_blog`，可用 `WX_BLOG_REPO` 指定）、同步 `INDEX.md` 与 `articles.json`、执行 `git commit && git push` 备份到 GitHub。

## 标准端到端流程

当用户要求「把某篇文章推送到公众号并归档」时，按以下顺序串联两个技能：

1. **（可选）查重与参考**：使用 `wx-blog-archive` 检索归档仓库的 `INDEX.md`，确认未撞题并保持「华东野老」一贯风格。
2. **推送至公众号草稿箱**：按 `wx-publish-article` 流程，先用 `node bin/wearticle.js media upload-img` 上传正文图片，再通过内置脚本 `.agents/skills/wx-publish-article/scripts/md2wx.mjs` 将 Markdown 转为默认 **「朱砂人文」（`#a63a2b`）** 微信内联 HTML，随后用 `node bin/wearticle.js draft add --cover ...`（或 `draft update`）写入草稿箱，并执行 `draft get` 回查校验。
3. **归档并推送 GitHub**：按 `wx-blog-archive` 流程，将 Markdown 原文与本地配图保存到 `${WX_BLOG_REPO:-../wx_blog}/YYYY/MM/YYYY-MM-DD-标题.md` 及同名 `.assets/` 目录，运行归档同步脚本更新 `INDEX.md` 与 `articles.json`，最后提交并推送到 `origin main`。
4. **人工最终发布**：由于个人主体公众号无 `freepublish` API 权限，草稿校验并归档完成后，提示用户前往 [微信公众平台](https://mp.weixin.qq.com) 草稿箱预览并手动发布；发布后如有永久文章链接，可回填至 `wx_blog` 对应文章的 `source` 字段并再次推送。

## 硬性约束与安全红线

- **严禁泄露凭证**：`./config.json`、`.env` 与 `~/.cache/wearticle/token-cache.json` 含公众号密钥，绝不可提交到任何 Git 仓库，也不要在输出中打印原始 `secret` 或完整 `access_token`。
- **严禁写入临时预览链接**：微信 `draft get` 返回的 URL 含 `tempkey=`（临时链接，会过期），**禁止**将其写入 `wx_blog` 的 frontmatter `source` 或 `articles.json`；未正式发布时 `source` 留空字符串 `""`。
- **默认排版风格固定为「朱砂人文」（技术类文章可选「橄榄绿」）**：推送微信公众号图文时，默认使用 `wx-publish-article` 内置的朱砂红配色（主色 `#a63a2b`），若用户指定技术博客风格可切换 `--theme olive`（主色 `#4a6741`），详见 `.agents/skills/wx-publish-article/references/cinnabar-style.md`，通过 `scripts/md2wx.mjs` 自动转换，禁止在草稿 HTML 中写入 `<style>` 标签。
- **文首必附「字数与阅读时长估算 + 1 分钟速览」导读卡**：每篇文章开头都需标注估算字数与阅读时长（按正文中文字符 + 英文词数约 400 字/分钟，叠加配图/表格消化时间向上取整）；凡是偏长文章（建议 ≥ 1,200 字，或包含多章节技术拆解），必须在正文开头加入 `## 1 分钟速览` 概要模块（3～5 条高密度要点），让没时间通读全文的读者 1 分钟领略核心意思。`scripts/md2wx.mjs` 会自动计算字数/阅读时长并渲染为统一导读卡（不占用正文 `01` 编号）。
- **正文图片必须走微信图床**：写入草稿 HTML 的 `<img>` 必须先通过 `media upload-img` 上传为 `mmbiz.qpic.cn` 链接；封面图必须通过 `media add-material`（或 `draft add --cover`）上传为永久素材。
- **高风险操作必须先确认**：执行 `draft delete`、`media delete`、`mass delete` 或 `mass sendall`（尤其是 `--all`）前，必须先用 `--dry-run` 展示影响范围并获得用户明确确认。
- **每次更新归档必同步 GitHub**：凡是对 `wx_blog` 做了新增、修改或回填操作，必须先通过校验脚本检查目录与索引一致，再 `git commit` 并 `git push origin main`。
