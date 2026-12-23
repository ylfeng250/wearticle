---
name: wx-blog-archive
description: >-
  Use this skill when the user asks to search historical articles, avoid duplicate topics,
  reference past writing style, archive a newly written or updated WeChat article into the local
  wx_blog repository, update INDEX.md and articles.json, or commit and push wx_blog to GitHub.
---

# 微信公众号历史文章管理与归档工作流 (`wx-blog-archive`)

本技能管理本地历史文章仓库 `WX_BLOG_REPO`（默认为当前 `wearticle` 仓库的同级目录 `../wx_blog`，对应远程 `https://github.com/ylfeng250/wx_blog`），确保「华东野老」每篇新推送或更新的文章都按统一规范落盘、同步索引，并及时推送到 GitHub 作为永久存档。

配套脚本：[sync-archive.mjs](./scripts/sync-archive.mjs)（支持通过环境变量 `WX_BLOG_REPO` 或 `--repo <path>` 指定归档仓库路径）。

---

## 仓库目录与格式规范

```text
${WX_BLOG_REPO:-../wx_blog}/
├── README.md
├── INDEX.md                           # 统计数字 + 按 ### YYYY/MM 倒序排列的总目
├── articles.json                      # 历史文章元数据数组（最新在前）
└── YYYY/
    └── MM/
        ├── YYYY-MM-DD-文章标题.md     # Markdown 正文（含 YAML frontmatter）
        └── YYYY-MM-DD-文章标题.assets/
            ├── 001-配图说明.png
            └── 002-配图说明.png
```

### Frontmatter 规范

新归档文章必须包含以下 YAML frontmatter：

```yaml
---
title: "文章标题"
author: "华东野老"
date: "YYYY-MM-DD"
source: ""
draft_media_id: "<草稿 media_id，如已推送至草稿箱>"
cover: "<封面图微信 URL 或留空>"
status: "draft"
---
```

- `status`：`draft`（已推送至草稿箱待发布）或 `published`（已在公众号正式发布；历史抓取旧文保持 `ok`）。
- `source`：仅填写**正式发布后的永久文章链接**（`https://mp.weixin.qq.com/s/...`）。**绝对禁止写入带 `tempkey=` 的微信临时预览链接**；未发布时保持 `""`。
- 配图路径：Markdown 正文中使用同目录相对路径 `![](YYYY-MM-DD-文章标题.assets/001-xxx.png)`，并将图片文件复制到该 `.assets/` 目录（不要只引用 `/tmp/` 或外部易失效图床）。
- 文件名安全：避免在文件名中使用 `/`、`\`、`\0` 等非法路径字符。

---

## 场景 A：检索历史文章 / 查重 / 参考风格

写作或选题前，先用脚本检索历史文章，避免重复选题，也可打开相近历史文章参考「华东野老」的口吻与结构：

```bash
node .agents/skills/wx-blog-archive/scripts/sync-archive.mjs \
  search "<关键词>" --limit 20
```

如需查看近期发文脉络，直接阅读 `${WX_BLOG_REPO:-../wx_blog}/INDEX.md` 顶部最近月份列表。

---

## 场景 B：归档新文章或更新已有文章

### 1. 拉取远程最新状态

在修改归档仓库前先确保本地与 GitHub 同步：

```bash
WX_BLOG="${WX_BLOG_REPO:-../wx_blog}"
git -C "$WX_BLOG" status --short
git -C "$WX_BLOG" pull --rebase origin main
```

### 2. 写入 Markdown 与本地配图

1. 确定日期 `YYYY-MM-DD`（默认为当天或文章发表日期）与标题，创建目录 `"$WX_BLOG/YYYY/MM/"`。
2. 如文章包含配图，创建 `"$WX_BLOG/YYYY/MM/YYYY-MM-DD-文章标题.assets/"`，按 `001-`、`002-` 编号拷贝图片（封面图也可顺手保存为 `cover.png`/`cover.jpg` 备份）。
3. 写入 `"$WX_BLOG/YYYY/MM/YYYY-MM-DD-文章标题.md"`（带完整 YAML frontmatter、`# 标题` 以及相对路径配图引用）。

### 3. 同步更新 `INDEX.md` 与 `articles.json`

使用配套脚本自动同步索引与目录，避免手工编辑大型 JSON 出错：

```bash
node .agents/skills/wx-blog-archive/scripts/sync-archive.mjs \
  sync \
  --upsert "YYYY/MM/YYYY-MM-DD-文章标题.md" \
  --digest "<文章摘要>"
```

若用户在公众号后台正式发布后提供了永久文章链接，只需更新对应 `.md` 的 `source: "https://mp.weixin.qq.com/s/..."` 和 `status: "published"`，再重新运行一次上述 `sync --upsert` 命令即可同步回填 `articles.json`。

### 4. 运行归档完整性校验（必做）

提交前必须运行只读校验脚本：

```bash
node .agents/skills/wx-blog-archive/scripts/sync-archive.mjs check
```

确认输出 `校验通过`（无漏录、无死链、无缺失本地配图、无 `tempkey=` 临时链接）。

### 5. 提交并推送至 GitHub 存档

```bash
git -C "$WX_BLOG" status --short
git -C "$WX_BLOG" add -A
git -C "$WX_BLOG" commit -m "Archive: YYYY-MM-DD <文章标题>"
git -C "$WX_BLOG" push origin main
```

推送成功后，向用户回报：
- 本地归档文件路径（`YYYY/MM/YYYY-MM-DD-标题.md`）
- 本次 commit SHA 与推送状态（`https://github.com/ylfeng250/wx_blog`）
