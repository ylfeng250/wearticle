# wearticle

基于 Node.js（零第三方依赖）的微信公众号 CLI 与 AI Agent 写作/排版/归档工具集，涵盖：

- **微信公众号 API CLI（`bin/wearticle.js`）**：封装**图片与素材上传 (`media` / `material`)**、**草稿箱 (`draft`)** 与**群发消息 (`message/mass`)** 核心接口（不含已禁用的 `freepublish` 接口）。
- **Markdown → 微信内联 HTML 排版器（`.agents/skills/wx-publish-article/scripts/md2wx.mjs`）**：内置**「朱砂人文」（`--theme cinnabar`，默认）**与**「橄榄绿技术博客」（`--theme olive`）**双主题、完整微信暗黑模式双保险适配、自动字数与阅读时长估算，以及文首 `## 1 分钟速览` 导读卡。
- **内置 Agent Skills（`.agents/skills/`）**：开箱即用的 [`wx-publish-article`](.agents/skills/wx-publish-article/SKILL.md)（发文推送）与 [`wx-blog-archive`](.agents/skills/wx-blog-archive/SKILL.md)（历史文章查重、索引同步与 GitHub 归档）双技能，适配 T3 Code、Claude Code、Codex、Cursor 等支持 `AGENTS.md` / Skills 的 AI 工具。

参考 [wewrite](https://github.com/imraywang/wewrite) 的微信接口调用实践，内置了 `access_token` 本地缓存（提前 5 分钟刷新）、token 过期自动重试（`40001`/`40014`/`42001`）、原生 UTF-8 JSON 编码、multipart 图片上传、请求超时控制，以及面向脚本的 `--json` 和 `--dry-run` 模式。

---

## 支持接口一览

| 分组 | 接口名称 | 微信 API 路径 | CLI 命令 |
| --- | --- | --- | --- |
| 图片/素材 | 上传正文图片 | `/cgi-bin/media/uploadimg` | `wearticle media upload-img <file>` |
| 图片/素材 | 上传永久素材（封面/图片等） | `/cgi-bin/material/add_material` | `wearticle media add-material <file>`（别名 `upload-thumb`） |
| 图片/素材 | 获取永久素材列表 | `/cgi-bin/material/batchget_material` | `wearticle media list` |
| 图片/素材 | 删除永久素材 | `/cgi-bin/material/del_material` | `wearticle media delete <media_id> --yes` |
| 草稿箱 | 新建草稿（图文 / 小绿书） | `/cgi-bin/draft/add` | `wearticle draft add ...` |
| 草稿箱 | 获取草稿详情 | `/cgi-bin/draft/get` | `wearticle draft get <media_id>` |
| 草稿箱 | 获取草稿列表 | `/cgi-bin/draft/batchget` | `wearticle draft list`（别名 `batchget`） |
| 草稿箱 | 获取草稿总数 | `/cgi-bin/draft/count` | `wearticle draft count` |
| 草稿箱 | 修改草稿 | `/cgi-bin/draft/update` | `wearticle draft update <media_id> ...` |
| 草稿箱 | 删除草稿 | `/cgi-bin/draft/delete` | `wearticle draft delete <media_id> --yes` |
| 群发消息 | 根据标签/全员群发 | `/cgi-bin/message/mass/sendall` | `wearticle mass sendall ...` |
| 群发消息 | 预览消息 | `/cgi-bin/message/mass/preview` | `wearticle mass preview ...` |
| 群发消息 | 查询群发状态 | `/cgi-bin/message/mass/get` | `wearticle mass get <msg_id>` |
| 群发消息 | 删除群发 | `/cgi-bin/message/mass/delete` | `wearticle mass delete <msg_id> --yes` |
| 凭证辅助 | 获取/刷新调用凭证 | `/cgi-bin/token` / `/cgi-bin/stable_token` | `wearticle token` |

> **前置条件提示**
> 1. **IP 白名单**：调用前必须在微信公众平台后台「设置与开发 -> 基本配置 -> IP白名单」中添加当前机器的公网 IP，否则会返回 `40164`。
> 2. **账号权限**：个人公众号通常支持 **图片/素材上传** 与 **草稿箱管理**，完成后可前往公众号后台草稿箱检查并发布；群发接口权限可在后台「设置与开发 -> 接口权限」确认。

---

## 环境要求与安装

- **Node.js >= 18**（使用内置 `fetch`、`FormData`、`Blob` 和 `util.parseArgs`，无需 `npm install`）

### 方式一：直接在项目目录运行

```bash
node bin/wearticle.js --help
```

### 方式二：全局链接为 `wearticle` 命令

```bash
npm link
wearticle --help
```

---

## 配置凭证

凭证与配置的读取优先级为（由高到低）：

1. **命令行参数**：`--appid`、`--secret`（或直接 `--access-token`）
2. **环境变量**：`WECHAT_APPID`、`WECHAT_SECRET`（以及当前目录 `.env` 文件）
3. **配置文件**：`--config <path>` > `./config.json` > `~/.config/wearticle/config.json`

### 方式 A：配置文件 `config.json`

```bash
cp config.example.json config.json
chmod 600 config.json
```

`config.json` 示例：

```json
{
  "appid": "wx_your_appid",
  "secret": "your_appsecret",
  "stableToken": false,
  "timeoutMs": 30000
}
```

> 兼容嵌套写法 `{ "wechat": { "appid": "...", "secret": "..." } }`。`config.json` 与 `.env` 已加入 `.gitignore`，请勿提交到版本库。

### 方式 B：环境变量 / `.env`

```bash
export WECHAT_APPID="wx_your_appid"
export WECHAT_SECRET="your_appsecret"
# 可选：使用微信稳定版 token 接口 (/cgi-bin/stable_token)
export WECHAT_STABLE_TOKEN=true
```

| 环境变量 | 说明 | 默认值 |
| --- | --- | --- |
| `WECHAT_APPID` | 公众号 AppID | - |
| `WECHAT_SECRET` | 公众号 AppSecret | - |
| `WECHAT_ACCESS_TOKEN` | 直接指定 `access_token`（跳过获取与缓存） | - |
| `WECHAT_STABLE_TOKEN` | 设为 `true` / `1` 时改用 `/cgi-bin/stable_token` | `false` |
| `WECHAT_TOKEN_CACHE` | 本地 token 缓存文件路径 | `~/.cache/wearticle/token-cache.json` |
| `WECHAT_NO_CACHE` | 设为 `true` / `1` 禁用本地 token 缓存 | `false` |
| `WECHAT_TIMEOUT_MS` | HTTP 请求超时时间（毫秒） | `30000` |
| `WECHAT_API_BASE` | 微信 API 基础地址（用于代理或测试） | `https://api.weixin.qq.com` |
| `WEARTICLE_CONFIG` | 默认配置文件路径 | `./config.json` |
| `WX_BLOG_REPO` | 历史文章归档仓库路径（供 `sync-archive.mjs` 使用） | `../wx_blog` |

---

## 实战案例与完整工作流

下面给出三种最常用的落地方式，可直接复制运行。

### 案例一：Markdown 排版 → 上传配图 → 推送草稿箱（完整端到端）

假设你写好了一篇带 `## 1 分钟速览` 和本地配图的技术文章 `article.md`：

```markdown
---
title: "为什么把 CLI 和 MCP 开放给 Agent 是必然趋势？"
author: "你的笔名"
date: "2026-12-23"
digest: "从界面摩擦到接口标准，拆解 Agent 时代平台产品层的三次迁移。"
---

# 为什么把 CLI 和 MCP 开放给 Agent 是必然趋势？

## 1 分钟速览

- **核心结论**：把用户锁在 GUI 里守不住产品层，反而会被视觉 Agent 绕过。
- **平台分化**：按席位收费的流程工具焦虑封闭，掌握网络效应与履约闭环的平台积极开放。
- **新战场**：审批与审计台（HITL）、Agent 体验（AX）与结果定价。

---

## 一、死守 GUI 为什么守不住产品层？

正文内容……支持行内代码 `html_render`、**重点强调**以及本地配图：

![两类平台的底牌与态度分化](001-platform-matrix.png)

## 写在最后

把标准接口打磨到极致，本身就是新的护城河。
```

#### 第 1 步：验证凭证与提取文章元信息（含自动估算字数与阅读时长）

```bash
# 1. 检查凭证与出口 IP 白名单
node bin/wearticle.js token

# 2. 提取元数据（wordCount / readingMinutes / 待上传本地图片清单）
node .agents/skills/wx-publish-article/scripts/md2wx.mjs ./article.md --theme olive --json
```

#### 第 2 步：上传正文配图并生成微信内联 HTML

```bash
# 1. 上传正文配图到微信图床（不占永久素材额度）
IMG_URL=$(node bin/wearticle.js media upload-img ./001-platform-matrix.png --json | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).url)")

# 2. 生成本地路径 -> 微信图床 URL 映射表
cat > /tmp/img-map.json <<EOF
{
  "001-platform-matrix.png": "${IMG_URL}"
}
EOF

# 3. 转为微信兼容内联 HTML（无 <style> 标签，完整适配浅色 + 微信暗黑模式）
#    - 默认朱砂人文风格：--theme cinnabar
#    - 技术深拆博客风格：--theme olive
#    - 如需关闭自动字数/阅读时长条：追加 --no-reading-meta
node .agents/skills/wx-publish-article/scripts/md2wx.mjs ./article.md \
  --theme olive \
  --image-map /tmp/img-map.json \
  -o /tmp/article.html
```

#### 第 3 步：`--dry-run` 预检、推送草稿并回查校验

```bash
# 1. 先 dry-run 校验请求体（不发起真实网络请求）
node bin/wearticle.js draft add \
  --title "为什么把 CLI 和 MCP 开放给 Agent 是必然趋势？" \
  --author "你的笔名" \
  --digest "从界面摩擦到接口标准，拆解 Agent 时代平台产品层的三次迁移。" \
  --content-file /tmp/article.html \
  --cover ./cover.png \
  --open-comment \
  --dry-run

# 2. 正式创建草稿（自动上传 2.35:1 封面为永久素材并写入草稿箱）
DRAFT_ID=$(node bin/wearticle.js draft add \
  --title "为什么把 CLI 和 MCP 开放给 Agent 是必然趋势？" \
  --author "你的笔名" \
  --digest "从界面摩擦到接口标准，拆解 Agent 时代平台产品层的三次迁移。" \
  --content-file /tmp/article.html \
  --cover ./cover.png \
  --open-comment \
  --json | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).media_id)")

# 3. 回查校验：确认中文标题、封面与所有图片均落盘 mmbiz.qpic.cn
node bin/wearticle.js draft get "$DRAFT_ID"

# 4. 清理临时文件
rm -f /tmp/img-map.json /tmp/article.html
```

随后前往 [微信公众平台](https://mp.weixin.qq.com) 草稿箱预览并手动发布即可。

---

### 案例二：配合 AI Coding Agent 自动化「写作 → 排版预览 → 推草稿 → 归档」

本仓库自带 [`AGENTS.md`](AGENTS.md) 与两个 Agent Skill：

| Skill | 路径 | 职责 |
| --- | --- | --- |
| `wx-publish-article` | [`.agents/skills/wx-publish-article/SKILL.md`](.agents/skills/wx-publish-article/SKILL.md) | Markdown 双主题转微信 HTML、文首字数/阅读时长 + `1 分钟速览` 导读卡、配图上传、草稿创建/更新与回查校验 |
| `wx-blog-archive` | [`.agents/skills/wx-blog-archive/SKILL.md`](.agents/skills/wx-blog-archive/SKILL.md) | 历史文章查重、Markdown 与 `.assets/` 配图落盘、同步 `INDEX.md` / `articles.json`、校验并推送 GitHub |

在 T3 Code / Claude Code / Codex / Cursor 中打开本仓库目录后，可直接用自然语言驱动完整闭环：

```text
# 场景 1：整理技术长文 + 切换橄榄绿主题并预览
"把这份源码分析稿整理成公众号文章，使用橄榄绿技术博客配色，在开头加上 1 分钟速览和字数/阅读时长估算，把多 Provider 适配表做成高清卡片图，先生成浅色/微信暗黑双模式预览给我看。"

# 场景 2：确认无误后一键推送草稿箱并归档 GitHub
"排版没问题，生成一张 2.35:1 封面图，上传配图推送到公众号草稿箱回查，然后同步归档到 wx_blog 并推送到 GitHub。"

# 场景 3：公众号后台手动发布后回填永久链接
"这篇文章已正式发布，永久链接是 https://mp.weixin.qq.com/s/xxxxxx，帮我回填到 wx_blog 的 source 字段并推送。"
```

---

### 案例三：历史文章查重、归档同步与一致性校验 (`sync-archive.mjs`)

如果你同时维护一个 Markdown 历史文章归档库（默认位于同级目录 `../wx_blog`，或通过 `WX_BLOG_REPO=/path/to/your_blog` 指定）：

```bash
# 1. 选题前检索历史文章，避免撞题或查找可引用的历史内链
node .agents/skills/wx-blog-archive/scripts/sync-archive.mjs search "MCP" --limit 10

# 2. 将新文章落盘至 ../wx_blog/YYYY/MM/YYYY-MM-DD-标题.md 后，自动更新 INDEX.md 与 articles.json
node .agents/skills/wx-blog-archive/scripts/sync-archive.mjs sync \
  --upsert "2026/12/2026-12-23-文章标题.md" \
  --digest "一句话文章摘要"

# 3. 提交前做只读完整性校验（检查漏录、死链、缺失本地配图与 tempkey 临时链接泄露）
node .agents/skills/wx-blog-archive/scripts/sync-archive.mjs check
```

> 排版配色、暗黑模式映射、宽表转图与文首导读卡完整规范详见 [`.agents/skills/wx-publish-article/references/cinnabar-style.md`](.agents/skills/wx-publish-article/references/cinnabar-style.md)。

---

## 全局选项

以下选项可用于任意子命令：

| 选项 | 说明 |
| --- | --- |
| `--appid <id>` | 指定公众号 AppID |
| `--secret <secret>` | 指定公众号 AppSecret |
| `--access-token <token>` | 直接传入 `access_token`（跳过 token 获取与自动刷新） |
| `-c, --config <path>` | 指定配置文件路径 |
| `--stable-token` | 使用 `/cgi-bin/stable_token` 获取稳定版 token（多端共用时推荐使用） |
| `--no-cache` | 禁用本次命令的本地 token 缓存读写 |
| `--timeout <ms>` | 设置请求超时时间（毫秒，默认 `30000`） |
| `--json` | 以原始 JSON 格式输出，方便配合 `jq` 或脚本处理 |
| `--dry-run` | 仅校验参数并打印即将发送的请求信息，不实际发起网络请求 |
| `-h, --help` | 查看帮助信息 |
| `-v, --version` | 查看版本号 |

---

## 命令详解

### 0. 检查 / 刷新凭证 (`token`)

```bash
wearticle token
wearticle token --force-refresh
wearticle token --stable-token
TOKEN=$(wearticle token --raw)
```

---

### 一、图片与素材管理 (`media`)

#### 1. 上传正文图片 (`media upload-img`)

对应接口：`POST /cgi-bin/media/uploadimg`

上传图文正文内使用的图片，返回微信图床链接（`mmbiz.qpic.cn`），不占用永久素材数量上限。

```bash
wearticle media upload-img ./images/diagram.png
wearticle media upload-img ./images/diagram.png --json
```

#### 2. 上传永久素材 / 封面图 (`media add-material`)

对应接口：`POST /cgi-bin/material/add_material?type=image`

上传永久素材，返回 `media_id`（用于图文草稿的 `thumb_media_id` 封面、小绿书图片帖等）。提供别名 `upload-thumb`、`add`。

```bash
# 上传封面图（默认 type=image）
wearticle media add-material ./cover.jpg
wearticle media upload-thumb ./cover.jpg

# 上传语音/缩略图
wearticle media add-material ./voice.mp3 --type voice

# 上传视频素材（需提供标题与简介）
wearticle media add-material ./demo.mp4 --type video --title "演示视频" --introduction "视频简介"
```

#### 3. 获取永久素材列表 (`media list`)

对应接口：`POST /cgi-bin/material/batchget_material`

```bash
wearticle media list --type image --offset 0 --count 10
wearticle media list --type image --json
```

#### 4. 删除永久素材 (`media delete`)

对应接口：`POST /cgi-bin/material/del_material`

```bash
wearticle media delete <media_id> --yes
```

---

### 二、草稿箱管理 (`draft`)

#### 1. 新建草稿 (`draft add`)

对应接口：`POST /cgi-bin/draft/add`

支持**普通图文 (`news`)** 和 **小绿书图片帖 (`newspic`)**，并且支持传入本地图片自动上传。

```bash
# 1. 新建图文草稿（自动上传本地封面图 + 读取 HTML 正文文件）
wearticle draft add \
  --title "文章标题" \
  --author "作者名" \
  --digest "一句话摘要" \
  --content-file ./article.html \
  --cover ./cover.jpg

# 2. 使用已有的永久封面 media_id
wearticle draft add \
  --title "文章标题" \
  --content "<p>正文 HTML 内容</p>" \
  --thumb-media-id <thumb_media_id> \
  --open-comment

# 3. 新建小绿书图片帖 (article_type=newspic，自动上传多张本地图片)
wearticle draft add \
  --article-type newspic \
  --title "今日随手拍" \
  --content "配文说明" \
  --images "./p1.jpg,./p2.jpg,./p3.jpg" \
  --open-comment

# 4. 高级用法：直接传入多图文原始 JSON 文件
wearticle draft add --payload-file ./multi-draft.json
```

#### 2. 获取草稿详情 (`draft get`)

对应接口：`POST /cgi-bin/draft/get`

```bash
wearticle draft get <draft_media_id>
wearticle draft get <draft_media_id> --json
```

#### 3. 获取草稿列表 (`draft list` / `draft batchget`)

对应接口：`POST /cgi-bin/draft/batchget`

```bash
wearticle draft list --offset 0 --count 10 --no-content
wearticle draft batchget --count 5 --json
```

#### 4. 获取草稿总数 (`draft count`)

对应接口：`GET /cgi-bin/draft/count`

```bash
wearticle draft count
```

#### 5. 修改草稿 (`draft update`)

对应接口：`POST /cgi-bin/draft/update`

```bash
# 更新单图文草稿（index 默认为 0）
wearticle draft update <draft_media_id> \
  --index 0 \
  --title "更新后的标题" \
  --content-file ./article-v2.html \
  --thumb-media-id <thumb_media_id>
```

#### 6. 删除草稿 (`draft delete`)

对应接口：`POST /cgi-bin/draft/delete`

```bash
wearticle draft delete <draft_media_id> --yes
```

---

### 三、群发消息 (`mass`)

#### 1. 根据标签/全员群发 (`mass sendall`)

对应接口：`POST /cgi-bin/message/mass/sendall`

> 建议正式群发前先用 `--dry-run` 检查 JSON 请求体，并用 `mass preview` 预览排版效果。

```bash
# 按标签群发图文消息 (mpnews，默认类型)
wearticle mass sendall \
  --tag-id 2 \
  --type mpnews \
  --media-id <media_id> \
  --send-ignore-reprint 0 \
  --clientmsgid "post-2026-04-01-01"

# 向全部粉丝群发图文（先 dry-run 检查）
wearticle mass sendall --all --media-id <media_id> --dry-run
wearticle mass sendall --all --media-id <media_id>

# 按标签群发文本消息
wearticle mass sendall --tag-id 2 --type text --content "大家好，这是一条测试通知"

# 按标签群发多图消息 (images)
wearticle mass sendall \
  --tag-id 2 \
  --type images \
  --media-ids "img_id_1,img_id_2" \
  --recommend "今日精选图片" \
  --open-comment

# 高级用法：直接传入完整原始 JSON 文件
wearticle mass sendall --payload-file ./mass-body.json
```

#### 2. 预览消息 (`mass preview`)

对应接口：`POST /cgi-bin/message/mass/preview`

```bash
# 按微信号预览图文消息
wearticle mass preview --towxname your_wechat_id --type mpnews --media-id <media_id>

# 按 OpenID 预览文本消息
wearticle mass preview --touser <openid> --type text --content "预览测试消息"
```

#### 3. 查询群发状态 (`mass get`)

对应接口：`POST /cgi-bin/message/mass/get`

```bash
wearticle mass get <msg_id>
wearticle mass get --msg-id <msg_id> --json
```

`msg_status` 状态说明：`SEND_SUCCESS`（发送成功）、`SENDING`（发送中）、`SEND_FAIL`（发送失败）、`DELETE`（已删除）。

#### 4. 删除群发 (`mass delete`)

对应接口：`POST /cgi-bin/message/mass/delete`

```bash
wearticle mass delete <msg_id> --article-idx 2 --yes
wearticle mass delete <msg_id> --yes
wearticle mass delete --url "https://mp.weixin.qq.com/s/xxxx" --article-idx 0 --yes
```

---

## 常见错误码速查

| `errcode` | 说明与排查建议 |
| --- | --- |
| `40001` / `40014` / `42001` | `access_token` 无效或过期（CLI 会自动刷新重试一次；若仍失败请运行 `wearticle token --force-refresh`） |
| `40005` / `40006` | 上传文件类型不支持或大小超限 |
| `40007` | 无效的 `media_id`（草稿封面必须使用 `media add-material` 获取的永久素材 ID） |
| `40164` | 当前公网 IP 不在公众号后台 IP 白名单中 |
| `43004` | 预览接收者未关注公众号 |
| `45003` / `45004` / `45008` | 标题、摘要或正文长度超出微信限制 |
| `45009` | 接口每日调用次数超限 |
| `45028` | 群发配额已用尽（订阅号每日 1 次 / 服务号每月 4 次） |
| `45065` | 相同的 `clientmsgid` 在 24 小时内重复提交 |
| `45166` | 草稿正文包含未上传到微信图床的外部图片或非法内容 |
| `48001` | API 未授权（请在公众号后台「接口权限」确认账号权限） |

---

## 开发与测试

```bash
npm test
```

测试覆盖：
- CLI 配置优先级、`access_token` 缓存与 40001 自动重试、`/cgi-bin/stable_token`、`media` / `draft` / `mass` 全命令及子进程 `--dry-run`（[`test/wearticle.test.js`](test/wearticle.test.js)）
- `md2wx.mjs` 朱砂人文/橄榄绿双主题、暗黑模式属性注入、`## 1 分钟速览` 导读卡与字数/阅读时长估算、表格反引号内 `|` 与 `\|` 转义、公众号内链与外链脚注（[`test/md2wx.test.js`](test/md2wx.test.js)）
