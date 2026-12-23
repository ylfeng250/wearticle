---
name: wx-publish-article
description: >-
  Use this skill when the user asks to upload images, create or update WeChat Official Account drafts,
  preview or send mass messages, or publish an article to the 「华东野老」 WeChat Official Account
  using the local wearticle CLI.
---

# 微信公众号文章推送工作流 (`wx-publish-article`)

本技能定义如何使用本仓库内的 `bin/wearticle.js` 将图文或图片帖推送到「华东野老」微信公众号草稿箱（以及可选的预览/群发操作），并在完成后衔接历史归档。

以下所有命令默认在 `wearticle` 仓库根目录执行（自动读取同目录 `config.json`，也可通过 `--config <path>` 或环境变量 `WECHAT_APPID` / `WECHAT_SECRET` 传入）。

---

## 步骤 1：检查凭证与出口 IP 连通性

在执行任何写入操作前，先验证 `access_token` 可用：

```bash
node bin/wearticle.js token
```

- 返回脱敏后的 `access_token`（`cache` 或 `remote`）即表示凭证和 IP 白名单均正常。
- 若返回 **`errcode=40164`**：将报错信息中提示的公网 IP 告知用户，请其添加到微信后台「设置与开发 → 基本配置 → IP白名单」后再重试。
- 严禁读取并打印 `config.json` 中的明文 `secret`。

---

## 步骤 2：按主题风格转微信 HTML（含文首导读与阅读时长）

本账号默认使用 **「朱砂人文」（`#a63a2b`）** 排版风格，技术类深拆博客支持切换 `--theme olive`（**「橄榄绿技术博客」** `#4a6741`，完整规范见 [references/cinnabar-style.md](./references/cinnabar-style.md)）。

**文首导读规范（必做）**：
- 每篇文章开头均需标注估算字数与阅读时长（`md2wx.mjs` 按中文字符 + 英文词数约 `400 字/分钟` + 图表阅读时间自动估算，并在 `--json` 中返回 `wordCount` 与 `readingMinutes`）。
- 中长文（≥ 1,200 字）须在 `# 标题` 后、正文首段前加入 `## 1 分钟速览`（3～5 条核心结论要点），帮助赶时间的读者快速把握全文；脚本会将其自动渲染为文首导读卡，不占用正文 `01` 编号。

推送前核对以下平台硬限：

| 字段 | 约束 |
| --- | --- |
| 标题 (`title`) | 图文建议 ≤ 32 字（≤ 64 字节）；`newspic` 图片帖严格 ≤ 32 字 |
| 作者 (`author`) | 默认 `"华东野老"`（≤ 16 字） |
| 摘要 (`digest`) | ≤ 120 UTF-8 字节；未传时微信自动截取正文开头 |
| 正文 (`content`) | 少于 20,000 字符；**仅支持内联 `style`**，不可含 `<style>`、`<link>`、`<script>` 或事件属性 |
| 封面 (`thumb_media_id`) | 普通图文 (`news`) **必填**，且必须是永久素材 `media_id`（优先 2.35:1 比例，如 900×383） |
| 正文图片 | 必须先上传至微信图床（`mmbiz.qpic.cn`），禁止保留本地路径或未上传的外链 |

使用内置转换脚本 [scripts/md2wx.mjs](./scripts/md2wx.mjs) 将 Markdown 一键转为微信内联 HTML（默认 `--theme cinnabar` 朱砂人文，技术深拆可选 `--theme olive` 橄榄绿；默认跳过正文重复 H1，因为微信草稿箱顶部会自动渲染 `title`）：

```bash
# 先提取文章元数据（含自动估算的 wordCount / readingMinutes）与待上传本地图片列表
node .agents/skills/wx-publish-article/scripts/md2wx.mjs \
  <article.md> [--theme cinnabar|olive] --json
```

> **宽表与预览建议**：
> - 若文章含 3～4 列以上文字密集型对比矩阵，优先用 HTML + Headless Chrome 渲染为同主题 2x 高清卡片 PNG 嵌入正文，避免微信移动端表格错乱或空白过大。
> - 推送前如需人工审阅，可结合 `--include-header` 构造「浅色 / 微信暗黑 / 双模式并排」预览页并用 `html_preview` + `html_render` 核对无误后再上传推送。

---

## 步骤 3：上传正文配图并生成最终 HTML

对步骤 2 提取出的每一张本地正文图片，执行：

```bash
node bin/wearticle.js media upload-img <本地图片路径> --json
```

- 将每张图片的 `原始路径 -> 微信图床 url` 整理为 JSON 映射文件（如 `/tmp/img-map.json`），然后执行转换：

```bash
node .agents/skills/wx-publish-article/scripts/md2wx.mjs \
  <article.md> \
  --theme cinnabar \
  --image-map /tmp/img-map.json \
  -o /tmp/<slug>.html
# 技术类深拆切换橄榄绿：将 --theme cinnabar 改为 --theme olive
# 如需关闭自动字数/阅读时长提示，可追加 --no-reading-meta
```

- 若无正文图片，直接省略 `--image-map` 参数即可生成 `/tmp/<slug>.html`。
- 注意：**不要**修改 `wx_blog` 归档用的 Markdown 原文中的本地相对路径，仅替换提交给微信草稿箱的 HTML 正文。

---

## 步骤 4：创建或更新微信公众号草稿

### 场景 A：新建普通图文草稿 (`news`)

若已有本地封面图片，使用 `--cover` 让 CLI 自动调用 `/cgi-bin/material/add_material?type=image` 上传并写入草稿：

```bash
# 先 dry-run 校验参数与 JSON 结构
node bin/wearticle.js draft add \
  --title "<文章标题>" \
  --author "华东野老" \
  --digest "<文章摘要>" \
  --content-file /tmp/<slug>.html \
  --cover <本地封面图路径> \
  --dry-run

# 确认无误后正式提交
node bin/wearticle.js draft add \
  --title "<文章标题>" \
  --author "华东野老" \
  --digest "<文章摘要>" \
  --content-file /tmp/<slug>.html \
  --cover <本地封面图路径> \
  --open-comment
```

若复用了已上传的封面图，将 `--cover` 换为 `--thumb-media-id <media_id>`（可通过 `media list --type image` 查找已有封面）。

### 场景 B：新建小绿书图片帖草稿 (`newspic`)

```bash
node bin/wearticle.js draft add \
  --article-type newspic \
  --title "<标题≤32字>" \
  --content "<纯文本配文>" \
  --images "<图1路径>,<图2路径>" \
  --open-comment
```

### 场景 C：修改已有草稿 (`draft update`)

```bash
node bin/wearticle.js draft update <draft_media_id> \
  --index 0 \
  --title "<更新后标题>" \
  --author "华东野老" \
  --digest "<更新后摘要>" \
  --content-file /tmp/<slug>.html \
  --thumb-media-id <thumb_media_id>
```

记录返回的草稿 `media_id` 与封面 `thumb_media_id`（后续归档需要）。

---

## 步骤 5：回查校验（必做）

提交草稿后，必须回查以确认微信服务端已正确保存标题、中文内容、封面和图片：

```bash
node bin/wearticle.js draft get <draft_media_id>
```

检查清单：
- [ ] `title`、`author`、`digest` 中文显示正常，无乱码或截断
- [ ] `thumb_media_id` 非空
- [ ] `draft get --json` 中 `content` 的所有 `<img>` 均已落盘为 `mmbiz.qpic.cn` 地址
- [ ] 清理 `/tmp/<slug>.html` 等临时转换文件

---

## 步骤 6：预览、发布提示与群发安全门禁

- **微信后台发布（默认）**：个人主体公众号不具备 `freepublish` API 权限。校验完成后，明确告知用户草稿 `media_id`，请用户到 [微信公众平台](https://mp.weixin.qq.com) 草稿箱检查排版并手动点击发布。
- **可选预览消息**（如账号具备权限）：
  ```bash
  node bin/wearticle.js mass preview \
    --towxname <微信号> --type mpnews --media-id <media_id>
  ```
- **群发与删除门禁**：`mass sendall`、`draft delete`、`media delete`、`mass delete` 均不可逆，执行前必须先 `--dry-run` 并取得用户明确确认（删除命令需显式传入 `--yes`）。

---

## 步骤 7：联动历史归档（必做）

每次成功创建或更新草稿后，**立即切换到 [`wx-blog-archive`](../wx-blog-archive/SKILL.md) 技能**，将本文 Markdown、本地配图与元数据（含 `draft_media_id`、不含 `tempkey=` 临时链接）写入本地 `wx_blog` 归档仓库，同步更新 `INDEX.md` 与 `articles.json`，并推送至 GitHub 存档。
