import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  ENDPOINTS,
  MASS_STATUS_LABELS,
  addDraft,
  addPermanentMaterial,
  batchGetDraft,
  batchGetMaterial,
  buildBatchGetMaterialPayload,
  buildDeleteMaterialPayload,
  buildDraftAddPayload,
  buildDraftBatchGetPayload,
  buildDraftDeletePayload,
  buildDraftGetPayload,
  buildDraftUpdatePayload,
  buildMassDeletePayload,
  buildMassGetPayload,
  buildMassPreviewPayload,
  buildMassSendAllPayload,
  deleteDraft,
  deleteMassMessage,
  deleteMaterial,
  getDraft,
  getDraftCount,
  getMassStatus,
  massPreview,
  massSendAll,
  updateDraft,
  uploadContentImage,
  validateAddMaterialParams,
} from './api.js';
import { WeChatClient } from './client.js';
import { resolveConfig } from './config.js';

export const VERSION = '1.0.0';

const GLOBAL_OPTIONS = {
  appid: { type: 'string' },
  secret: { type: 'string' },
  'access-token': { type: 'string' },
  config: { type: 'string', short: 'c' },
  'api-base': { type: 'string' },
  'stable-token': { type: 'boolean' },
  'no-cache': { type: 'boolean' },
  timeout: { type: 'string' },
  json: { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

const DRAFT_ARTICLE_OPTIONS = {
  'article-type': { type: 'string' },
  title: { type: 'string' },
  author: { type: 'string' },
  digest: { type: 'string' },
  content: { type: 'string' },
  'content-file': { type: 'string' },
  'source-url': { type: 'string' },
  'thumb-media-id': { type: 'string' },
  cover: { type: 'string' },
  'show-cover-pic': { type: 'boolean' },
  'image-media-ids': { type: 'string' },
  images: { type: 'string' },
  'open-comment': { type: 'boolean' },
  'fans-only-comment': { type: 'boolean' },
  payload: { type: 'string' },
  'payload-file': { type: 'string' },
};

const COMMAND_OPTIONS = {
  token: {
    'force-refresh': { type: 'boolean' },
    raw: { type: 'boolean' },
  },
  'media:upload-img': {
    file: { type: 'string' },
  },
  'media:add-material': {
    file: { type: 'string' },
    type: { type: 'string', short: 't' },
    title: { type: 'string' },
    introduction: { type: 'string' },
  },
  'media:list': {
    type: { type: 'string', short: 't' },
    offset: { type: 'string' },
    count: { type: 'string' },
  },
  'media:delete': {
    'media-id': { type: 'string' },
    yes: { type: 'boolean', short: 'y' },
  },
  'draft:add': {
    ...DRAFT_ARTICLE_OPTIONS,
  },
  'draft:get': {
    'media-id': { type: 'string' },
  },
  'draft:list': {
    offset: { type: 'string' },
    count: { type: 'string' },
    'no-content': { type: 'boolean' },
  },
  'draft:count': {},
  'draft:update': {
    'media-id': { type: 'string' },
    index: { type: 'string' },
    ...DRAFT_ARTICLE_OPTIONS,
  },
  'draft:delete': {
    'media-id': { type: 'string' },
    yes: { type: 'boolean', short: 'y' },
  },
  'mass:sendall': {
    all: { type: 'boolean' },
    'tag-id': { type: 'string' },
    type: { type: 'string', short: 't' },
    'media-id': { type: 'string' },
    'media-ids': { type: 'string' },
    content: { type: 'string' },
    'card-id': { type: 'string' },
    recommend: { type: 'string' },
    'open-comment': { type: 'boolean' },
    'fans-only-comment': { type: 'boolean' },
    'send-ignore-reprint': { type: 'string' },
    clientmsgid: { type: 'string' },
    payload: { type: 'string' },
    'payload-file': { type: 'string' },
  },
  'mass:preview': {
    touser: { type: 'string' },
    towxname: { type: 'string' },
    type: { type: 'string', short: 't' },
    'media-id': { type: 'string' },
    content: { type: 'string' },
    'card-id': { type: 'string' },
    'card-ext': { type: 'string' },
    payload: { type: 'string' },
    'payload-file': { type: 'string' },
  },
  'mass:get': {
    'msg-id': { type: 'string' },
  },
  'mass:delete': {
    'msg-id': { type: 'string' },
    url: { type: 'string' },
    'article-idx': { type: 'string' },
    yes: { type: 'boolean', short: 'y' },
  },
};

const MEDIA_ALIASES = {
  uploadimg: 'upload-img',
  'upload-thumb': 'add-material',
  add: 'add-material',
  batchget: 'list',
};

const DRAFT_ALIASES = {
  batchget: 'list',
};

const MAIN_HELP = `wearticle v${VERSION} - 微信公众号草稿、图片素材与群发 CLI 工具

用法:
  wearticle <group> <command> [参数] [选项]
  wearticle token [--force-refresh] [--raw]

图片与素材 (/cgi-bin/media/*, /cgi-bin/material/*):
  media upload-img <file>            上传正文图片，获取微信图床 URL (/cgi-bin/media/uploadimg)
  media add-material <file> [选项]   上传永久素材/封面图，获取 media_id (/cgi-bin/material/add_material)
  media list [选项]                  获取永久素材列表 (/cgi-bin/material/batchget_material)
  media delete <media_id> --yes      删除永久素材 (/cgi-bin/material/del_material)

草稿箱 (/cgi-bin/draft/*):
  draft add [选项]                   新建草稿，支持图文与图片帖 (/cgi-bin/draft/add)
  draft get <media_id>               获取草稿详情 (/cgi-bin/draft/get)
  draft list [选项]                  获取草稿列表 (/cgi-bin/draft/batchget, 别名: batchget)
  draft count                        获取草稿总数 (/cgi-bin/draft/count)
  draft update <media_id> [选项]     修改草稿 (/cgi-bin/draft/update)
  draft delete <media_id> --yes      删除草稿 (/cgi-bin/draft/delete)

群发消息 (/cgi-bin/message/mass/*):
  mass sendall [选项]                根据标签/全员群发 (/cgi-bin/message/mass/sendall)
  mass preview [选项]                预览消息 (/cgi-bin/message/mass/preview)
  mass get <msg_id>                  查询群发状态 (/cgi-bin/message/mass/get)
  mass delete [<msg_id>] [选项]      删除群发 (/cgi-bin/message/mass/delete)

凭证辅助:
  token                              获取/检查当前 access_token（自动本地缓存）

全局选项:
  --appid <id>                       微信公众号 AppID（或环境变量 WECHAT_APPID）
  --secret <secret>                  微信公众号 AppSecret（或环境变量 WECHAT_SECRET）
  --access-token <token>             直接指定 access_token（跳过 token 获取）
  -c, --config <path>                指定 JSON 配置文件路径（默认查找 ./config.json）
  --stable-token                     使用 /cgi-bin/stable_token 获取稳定版 token
  --no-cache                         禁用本地 token 缓存
  --timeout <ms>                     请求超时时间（毫秒，默认 30000）
  --json                             以原始 JSON 输出结果
  --dry-run                          仅校验参数并打印即将发送的请求，不实际调用接口
  -h, --help                         显示帮助信息
  -v, --version                      显示版本号

查看子命令帮助:
  wearticle media --help
  wearticle draft --help
  wearticle mass --help
  wearticle token --help
`;

const GROUP_HELP = {
  media: `wearticle media - 微信公众号图片与永久素材管理

子命令:
  upload-img <file> (别名: uploadimg)
                                     上传正文内图片，返回微信图床 URL (/cgi-bin/media/uploadimg)
    --file <path>                    图片文件路径（也可作为位置参数）

  add-material <file> (别名: upload-thumb, add)
                                     上传永久素材/封面图，返回 media_id (/cgi-bin/material/add_material)
    --file <path>                    素材文件路径（也可作为位置参数）
    -t, --type <type>                素材类型: image(默认)|voice|video|thumb
    --title <text>                   视频素材标题（仅 type=video 时必填）
    --introduction <text>            视频素材简介（仅 type=video 时必填）

  list (别名: batchget)              获取永久素材列表 (/cgi-bin/material/batchget_material)
    -t, --type <type>                素材类型: image(默认)|video|voice|news
    --offset <n>                     偏移量，从 0 开始（默认 0）
    --count <n>                      返回条数，1~20（默认 10）

  delete <media_id>                  删除永久素材 (/cgi-bin/material/del_material)
    --media-id <id>                  永久素材 media_id（也可作为位置参数）
    -y, --yes                        确认执行不可逆删除操作
`,
  draft: `wearticle draft - 微信公众号草稿箱管理 (/cgi-bin/draft/*)

子命令:
  add                                新建草稿 (/cgi-bin/draft/add)
    --article-type <type>            文章类型: news(图文,默认) | newspic(小绿书图片帖)
    --title <text>                   标题（图文必填；newspic 不超过 32 字）
    --author <text>                  作者（可选）
    --digest <text>                  摘要（可选，≤120 字节）
    --content <html/text>            正文内容（与 --content-file 二选一）
    --content-file <path>            从本地文件读取正文 HTML/文本
    --source-url <url>               阅读原文链接（可选）
    --thumb-media-id <id>            封面永久素材 media_id（news 类型与 --cover 二选一）
    --cover <path>                   本地封面图片路径（自动上传为永久 image 素材作为封面）
    --show-cover-pic                 是否在正文显示封面（默认不显示）
    --image-media-ids <id1,id2,...>  图片 media_id 列表，逗号分隔（newspic 类型）
    --images <f1,f2,...>             本地图片路径列表，逗号分隔（newspic 类型，自动逐张上传）
    --open-comment                   开启评论
    --fans-only-comment              仅粉丝可评论
    --payload <json>                 直接传入原始 JSON 请求体（支持多图文）
    --payload-file <path>            从 JSON 文件读取原始请求体

  get <media_id>                     获取草稿详情 (/cgi-bin/draft/get)
    --media-id <id>                  草稿 media_id（也可作为位置参数）

  list (别名: batchget)              分页获取草稿列表 (/cgi-bin/draft/batchget)
    --offset <n>                     偏移量，从 0 开始（默认 0）
    --count <n>                      返回条数，1~20（默认 10）
    --no-content                     不返回正文 HTML（no_content=1）

  count                              获取草稿总数 (/cgi-bin/draft/count)

  update <media_id>                  修改草稿 (/cgi-bin/draft/update)
    --media-id <id>                  草稿 media_id（也可作为位置参数）
    --index <n>                      修改多图文中的第 n 篇（从 0 开始，默认 0）
    其余文章参数同 draft add（--title, --content/--content-file, --thumb-media-id/--cover 等）

  delete <media_id>                  删除草稿 (/cgi-bin/draft/delete)
    --media-id <id>                  草稿 media_id（也可作为位置参数）
    -y, --yes                        确认执行不可逆删除操作
`,
  mass: `wearticle mass - 微信公众号群发消息 (/cgi-bin/message/mass/*)

子命令:
  sendall                            根据标签或向全部用户群发 (/cgi-bin/message/mass/sendall)
    --all                            向全部用户群发 (filter.is_to_all=true)
    --tag-id <id>                    按标签 ID 群发 (filter.is_to_all=false)
    -t, --type <msgtype>             消息类型: mpnews(默认)|text|voice|image|images|mpvideo|wxcard
    --media-id <id>                  素材/图文 media_id (mpnews/voice/image/mpvideo)
    --media-ids <id1,id2,...>        图片 media_id 列表，逗号分隔 (images)
    --content <text>                 文本消息内容 (text)
    --card-id <id>                   卡券 ID (wxcard)
    --recommend <text>               图片消息推荐语 (images)
    --open-comment                   开启评论 (images)
    --fans-only-comment              仅粉丝可评论 (images)
    --send-ignore-reprint <0|1>      判定为转载时是否继续群发，0=停止(默认)，1=继续 (mpnews)
    --clientmsgid <id>               开发者自定义防重 ID（最长 64 字节）
    --payload <json>                 直接传入原始 JSON 请求体
    --payload-file <path>            从 JSON 文件读取原始请求体

  preview                            发送预览消息 (/cgi-bin/message/mass/preview)
    --touser <openid>                接收者 OpenID（与 --towxname 二选一）
    --towxname <wxname>              接收者微信号（与 --touser 二选一）
    -t, --type <msgtype>             消息类型: mpnews(默认)|text|voice|image|mpvideo|wxcard
    --media-id <id>                  素材/图文 media_id (mpnews/voice/image/mpvideo)
    --content <text>                 文本消息内容 (text)
    --card-id <id>                   卡券 ID (wxcard)
    --card-ext <json>                卡券扩展字段 (wxcard)
    --payload <json>                 直接传入原始 JSON 请求体
    --payload-file <path>            从 JSON 文件读取原始请求体

  get <msg_id>                       查询群发状态 (/cgi-bin/message/mass/get)
    --msg-id <id>                    群发消息 msg_id（也可作为位置参数）

  delete [<msg_id>]                  删除群发消息 (/cgi-bin/message/mass/delete)
    --msg-id <id>                    群发消息 msg_id（与 --url 二选一）
    --url <article_url>              要删除的文章 URL（当未传 msg_id 时生效）
    --article-idx <n>                删除多图文中的第 n 篇（从 1 开始）；0 表示删除全部（默认 0）
    -y, --yes                        确认执行不可逆删除操作
`,
  token: `wearticle token - 获取/检查 access_token

用法:
  wearticle token [--force-refresh] [--raw] [--stable-token]

选项:
  --force-refresh                    忽略本地缓存，强制从微信服务器重新获取
  --raw                              仅输出原始 access_token 字符串（方便脚本管道）
`,
};

function loadRawPayload(values, cwd) {
  if (values.payload && values['payload-file']) {
    throw new Error('--payload 与 --payload-file 不能同时使用');
  }
  if (values.payload) {
    try {
      return JSON.parse(values.payload);
    } catch (err) {
      throw new Error(`--payload JSON 解析失败: ${err.message}`);
    }
  }
  if (values['payload-file']) {
    const resolved = path.resolve(cwd, values['payload-file']);
    if (!fs.existsSync(resolved)) {
      throw new Error(`payload 文件不存在: ${resolved}`);
    }
    try {
      return JSON.parse(fs.readFileSync(resolved, 'utf8'));
    } catch (err) {
      throw new Error(`payload 文件 JSON 解析失败: ${err.message}`);
    }
  }
  return null;
}

function loadDraftContent(values, cwd) {
  if (values.content !== undefined && values['content-file']) {
    throw new Error('--content 与 --content-file 不能同时使用');
  }
  if (values['content-file']) {
    const resolved = path.resolve(cwd, values['content-file']);
    if (!fs.existsSync(resolved)) {
      throw new Error(`正文文件不存在: ${resolved}`);
    }
    return fs.readFileSync(resolved, 'utf8');
  }
  return values.content;
}

function maskToken(token) {
  if (!token || token.length <= 12) return '***';
  return `${token.slice(0, 8)}...${token.slice(-6)}`;
}

function formatUnixTime(ts) {
  if (!ts) return '-';
  const d = new Date(Number(ts) * 1000);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function detectCommandKey(argv) {
  const allKnownOptions = { ...GLOBAL_OPTIONS };
  for (const opts of Object.values(COMMAND_OPTIONS)) {
    Object.assign(allKnownOptions, opts);
  }

  const shortToSpec = {};
  for (const [name, spec] of Object.entries(allKnownOptions)) {
    if (spec.short) shortToSpec[`-${spec.short}`] = spec;
  }

  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) continue;
      const optName = token.slice(2);
      const spec = allKnownOptions[optName];
      if (spec && spec.type === 'string') {
        i += 1;
      }
      continue;
    }
    if (token.startsWith('-') && token.length === 2) {
      const spec = shortToSpec[token];
      if (spec && spec.type === 'string') {
        i += 1;
      }
      continue;
    }
    positionals.push(token);
    if (positionals.length >= 2) break;
  }

  return positionals;
}

function createClientFromValues(values, env, cwd, fetchImpl) {
  const cfg = resolveConfig(
    {
      appid: values.appid,
      secret: values.secret,
      accessToken: values['access-token'],
      config: values.config,
      apiBase: values['api-base'],
      stableToken: values['stable-token'],
      noCache: values['no-cache'],
      timeout: values.timeout,
    },
    env,
    cwd
  );

  return new WeChatClient({ ...cfg, fetchImpl });
}

function outputJson(stdout, data) {
  stdout.write(`${JSON.stringify(data, null, 2)}\n`);
}

function outputDryRun(stdout, endpoint, payload, asJson, method = 'POST') {
  const preview = {
    dryRun: true,
    method,
    endpoint,
    body: payload,
  };
  if (asJson) {
    outputJson(stdout, preview);
    return;
  }
  stdout.write(`[DRY RUN] ${method} ${endpoint}\n`);
  if (payload !== undefined && payload !== null) {
    stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  }
}

function printMaterialList(stdout, data, type) {
  const total = data.total_count ?? 0;
  const count = data.item_count ?? (data.item?.length || 0);
  stdout.write(`永久素材 (${type}) 总数: ${total}，本次返回: ${count}\n`);
  const items = data.item || [];
  if (items.length === 0) {
    stdout.write('暂无素材记录。\n');
    return;
  }
  for (const item of items) {
    stdout.write(`\n- media_id:    ${item.media_id}\n`);
    if (item.name) stdout.write(`  name:        ${item.name}\n`);
    if (item.update_time) stdout.write(`  update_time: ${formatUnixTime(item.update_time)}\n`);
    if (item.url) stdout.write(`  url:         ${item.url}\n`);
  }
}

function printDraftDetail(stdout, data, mediaId) {
  const newsItems = data.news_item || [];
  stdout.write(`media_id:   ${mediaId}\n`);
  stdout.write(`包含图文数: ${newsItems.length}\n`);
  for (const [idx, art] of newsItems.entries()) {
    stdout.write(`\n[${idx + 1}] ${art.title || '无标题'}\n`);
    if (art.article_type) stdout.write(`  类型:     ${art.article_type}\n`);
    if (art.author) stdout.write(`  作者:     ${art.author}\n`);
    if (art.digest) stdout.write(`  摘要:     ${art.digest}\n`);
    if (art.thumb_media_id) stdout.write(`  封面ID:   ${art.thumb_media_id}\n`);
    if (art.url) stdout.write(`  草稿链接: ${art.url}\n`);
    if (art.content !== undefined) {
      stdout.write(`  正文长度: ${String(art.content).length} 字符\n`);
    }
  }
}

function printDraftList(stdout, data) {
  const total = data.total_count ?? 0;
  const count = data.item_count ?? (data.item?.length || 0);
  stdout.write(`草稿总数: ${total}，本次返回: ${count}\n`);
  const items = data.item || [];
  if (items.length === 0) {
    stdout.write('暂无草稿记录。\n');
    return;
  }
  for (const entry of items) {
    const newsItems = entry.content?.news_item || [];
    const titles = newsItems.map((n, i) => `(${i + 1}) ${n.title || '无标题'}`).join(' | ');
    stdout.write(`\n- media_id:    ${entry.media_id}\n`);
    stdout.write(`  update_time: ${formatUnixTime(entry.update_time)}\n`);
    stdout.write(`  articles:    ${titles || '-'}\n`);
  }
}

async function resolveDraftArticleParams({ values, cwd, dryRun, client, stdout, asJson }) {
  const rawPayload = loadRawPayload(values, cwd);
  if (rawPayload) {
    return { rawPayload };
  }

  const articleType = String(values['article-type'] || 'news').trim().toLowerCase();
  const content = loadDraftContent(values, cwd);

  let thumbMediaId = values['thumb-media-id'];
  if (values.cover && thumbMediaId) {
    throw new Error('--cover 与 --thumb-media-id 不能同时指定');
  }
  if (values.cover) {
    const coverPath = path.resolve(cwd, values.cover);
    if (!fs.existsSync(coverPath)) {
      throw new Error(`封面图片文件不存在: ${coverPath}`);
    }
    if (dryRun) {
      thumbMediaId = `<upload:${coverPath}>`;
    } else {
      const uploaded = await addPermanentMaterial(client, { filePath: coverPath, type: 'image' });
      thumbMediaId = uploaded.media_id;
      if (!asJson) {
        stdout.write(`已上传封面素材: ${path.basename(coverPath)} -> ${thumbMediaId}\n`);
      }
    }
  }

  let imageMediaIds = values['image-media-ids'];
  if (values.images && imageMediaIds) {
    throw new Error('--images 与 --image-media-ids 不能同时指定');
  }
  if (values.images) {
    const files = String(values.images)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (files.length === 0) {
      throw new Error('--images 至少需要提供 1 个本地图片路径');
    }
    const uploadedIds = [];
    for (const file of files) {
      const resolved = path.resolve(cwd, file);
      if (!fs.existsSync(resolved)) {
        throw new Error(`图片文件不存在: ${resolved}`);
      }
      if (dryRun) {
        uploadedIds.push(`<upload:${resolved}>`);
      } else {
        const uploaded = await addPermanentMaterial(client, { filePath: resolved, type: 'image' });
        uploadedIds.push(uploaded.media_id);
        if (!asJson) {
          stdout.write(`已上传图片素材: ${path.basename(resolved)} -> ${uploaded.media_id}\n`);
        }
      }
    }
    imageMediaIds = uploadedIds;
  }

  return {
    articleType,
    title: values.title,
    author: values.author,
    digest: values.digest,
    content,
    contentSourceUrl: values['source-url'],
    thumbMediaId,
    showCoverPic: Boolean(values['show-cover-pic']),
    imageMediaIds,
    needOpenComment: values['open-comment'],
    onlyFansCanComment: values['fans-only-comment'],
  };
}

/**
 * Main CLI runner. Returns numeric exit code.
 */
export async function runCli(argv = process.argv.slice(2), io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const env = io.env || process.env;
  const cwd = io.cwd || process.cwd();
  const fetchImpl = io.fetchImpl;

  try {
    const detected = detectCommandKey(argv);
    const group = detected[0];
    const rawSub = detected[1];

    let commandKey = null;
    if (group === 'token') {
      commandKey = 'token';
    } else if (group === 'media' && rawSub) {
      const normalized = MEDIA_ALIASES[rawSub] || rawSub;
      if (COMMAND_OPTIONS[`media:${normalized}`]) {
        commandKey = `media:${normalized}`;
      }
    } else if (group === 'draft' && rawSub) {
      const normalized = DRAFT_ALIASES[rawSub] || rawSub;
      if (COMMAND_OPTIONS[`draft:${normalized}`]) {
        commandKey = `draft:${normalized}`;
      }
    } else if (group === 'mass' && rawSub) {
      if (COMMAND_OPTIONS[`mass:${rawSub}`]) {
        commandKey = `mass:${rawSub}`;
      }
    }

    const optionSchema = commandKey
      ? { ...GLOBAL_OPTIONS, ...COMMAND_OPTIONS[commandKey] }
      : GLOBAL_OPTIONS;

    const { values, positionals } = parseArgs({
      args: argv,
      options: optionSchema,
      allowPositionals: true,
      strict: true,
    });

    if (values.version && positionals.length === 0) {
      stdout.write(`${VERSION}\n`);
      return 0;
    }

    if (values.help || positionals.length === 0) {
      if (group && GROUP_HELP[group]) {
        stdout.write(GROUP_HELP[group]);
      } else {
        stdout.write(MAIN_HELP);
      }
      return 0;
    }

    if (GROUP_HELP[group] && group !== 'token' && positionals.length === 1) {
      stdout.write(GROUP_HELP[group]);
      return 0;
    }

    if (!commandKey) {
      stderr.write(
        `错误: 未知命令 "${positionals.join(' ')}"\n\n请运行 "wearticle --help" 查看支持的命令。\n`
      );
      return 1;
    }

    const asJson = Boolean(values.json);
    const dryRun = Boolean(values['dry-run']);

    // ---- token ----
    if (commandKey === 'token') {
      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const tokenInfo = await client.getAccessToken({
        forceRefresh: Boolean(values['force-refresh']),
      });
      if (values.raw) {
        stdout.write(`${tokenInfo.access_token}\n`);
      } else if (asJson) {
        outputJson(stdout, tokenInfo);
      } else {
        stdout.write(`access_token: ${maskToken(tokenInfo.access_token)}\n`);
        stdout.write(`source:       ${tokenInfo.source}\n`);
        stdout.write(
          `expires_in:   ${tokenInfo.expires_in !== null ? `${tokenInfo.expires_in}s` : 'N/A'}\n`
        );
        if (tokenInfo.expires_at) {
          stdout.write(`expires_at:   ${formatUnixTime(tokenInfo.expires_at)}\n`);
        }
      }
      return 0;
    }

    // ---- media:upload-img ----
    if (commandKey === 'media:upload-img') {
      const fileArg = values.file || positionals[2];
      if (!fileArg) {
        throw new Error('缺少必填参数: 图片文件路径');
      }
      const filePath = path.resolve(cwd, fileArg);
      if (!fs.existsSync(filePath)) {
        throw new Error(`上传文件不存在: ${filePath}`);
      }
      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.MEDIA_UPLOADIMG, { file: filePath, field: 'media' }, asJson);
        return 0;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await uploadContentImage(client, { filePath });
      if (asJson) {
        outputJson(stdout, res);
      } else {
        stdout.write('正文图片上传成功\n');
        stdout.write(`url: ${res.url}\n`);
      }
      return 0;
    }

    // ---- media:add-material ----
    if (commandKey === 'media:add-material') {
      const fileArg = values.file || positionals[2];
      const filePath = fileArg ? path.resolve(cwd, fileArg) : '';
      const validated = validateAddMaterialParams({
        filePath,
        type: values.type || 'image',
        title: values.title,
        introduction: values.introduction,
      });
      if (!fs.existsSync(validated.filePath)) {
        throw new Error(`上传文件不存在: ${validated.filePath}`);
      }
      if (dryRun) {
        outputDryRun(
          stdout,
          `${ENDPOINTS.MATERIAL_ADD}?type=${validated.type}`,
          {
            file: validated.filePath,
            field: 'media',
            ...(Object.keys(validated.extraFields).length ? { fields: validated.extraFields } : {}),
          },
          asJson
        );
        return 0;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await addPermanentMaterial(client, {
        filePath: validated.filePath,
        type: validated.type,
        title: values.title,
        introduction: values.introduction,
      });
      if (asJson) {
        outputJson(stdout, res);
      } else {
        stdout.write('永久素材上传成功\n');
        stdout.write(`media_id: ${res.media_id}\n`);
        if (res.url) {
          stdout.write(`url:      ${res.url}\n`);
        }
      }
      return 0;
    }

    // ---- media:list ----
    if (commandKey === 'media:list') {
      const params = {
        type: values.type || 'image',
        offset: values.offset ?? 0,
        count: values.count ?? 10,
      };
      const payload = buildBatchGetMaterialPayload(params);
      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.MATERIAL_BATCHGET, payload, asJson);
        return 0;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await batchGetMaterial(client, params);
      if (asJson) {
        outputJson(stdout, res);
      } else {
        printMaterialList(stdout, res, payload.type);
      }
      return 0;
    }

    // ---- media:delete ----
    if (commandKey === 'media:delete') {
      const mediaId = values['media-id'] || positionals[2];
      const payload = buildDeleteMaterialPayload({ mediaId });
      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.MATERIAL_DELETE, payload, asJson);
        return 0;
      }
      if (!values.yes) {
        stderr.write('安全拦截: 删除永久素材不可逆。如确认删除，请追加 --yes 参数重试。\n');
        return 2;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await deleteMaterial(client, { mediaId });
      if (asJson) {
        outputJson(stdout, res);
      } else {
        stdout.write(`永久素材已删除: media_id=${payload.media_id}\n`);
      }
      return 0;
    }

    // ---- draft:add ----
    if (commandKey === 'draft:add') {
      const client = dryRun ? null : createClientFromValues(values, env, cwd, fetchImpl);
      const params = await resolveDraftArticleParams({
        values,
        cwd,
        dryRun,
        client,
        stdout,
        asJson,
      });
      const payload = buildDraftAddPayload(params);

      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.DRAFT_ADD, payload, asJson);
        return 0;
      }

      const res = await addDraft(client, { rawPayload: payload });
      if (asJson) {
        outputJson(stdout, res);
      } else {
        stdout.write('草稿创建成功\n');
        stdout.write(`media_id: ${res.media_id}\n`);
        stdout.write(`\n查看草稿: wearticle draft get ${res.media_id}\n`);
      }
      return 0;
    }

    // ---- draft:get ----
    if (commandKey === 'draft:get') {
      const mediaId = values['media-id'] || positionals[2];
      const payload = buildDraftGetPayload({ mediaId });
      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.DRAFT_GET, payload, asJson);
        return 0;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await getDraft(client, { mediaId });
      if (asJson) {
        outputJson(stdout, res);
      } else {
        printDraftDetail(stdout, res, payload.media_id);
      }
      return 0;
    }

    // ---- draft:list ----
    if (commandKey === 'draft:list') {
      const params = {
        offset: values.offset ?? 0,
        count: values.count ?? 10,
        noContent: Boolean(values['no-content']),
      };
      const payload = buildDraftBatchGetPayload(params);
      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.DRAFT_BATCHGET, payload, asJson);
        return 0;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await batchGetDraft(client, params);
      if (asJson) {
        outputJson(stdout, res);
      } else {
        printDraftList(stdout, res);
      }
      return 0;
    }

    // ---- draft:count ----
    if (commandKey === 'draft:count') {
      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.DRAFT_COUNT, null, asJson, 'GET');
        return 0;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await getDraftCount(client);
      if (asJson) {
        outputJson(stdout, res);
      } else {
        stdout.write(`草稿总数: ${res.total_count ?? 0}\n`);
      }
      return 0;
    }

    // ---- draft:update ----
    if (commandKey === 'draft:update') {
      const mediaId = values['media-id'] || positionals[2];
      const client = dryRun ? null : createClientFromValues(values, env, cwd, fetchImpl);
      const articleParams = await resolveDraftArticleParams({
        values,
        cwd,
        dryRun,
        client,
        stdout,
        asJson,
      });
      const payload = buildDraftUpdatePayload({
        mediaId,
        index: values.index ?? 0,
        ...articleParams,
      });

      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.DRAFT_UPDATE, payload, asJson);
        return 0;
      }

      const res = await updateDraft(client, { rawPayload: payload });
      if (asJson) {
        outputJson(stdout, res);
      } else {
        stdout.write(`草稿更新成功: media_id=${payload.media_id}, index=${payload.index}\n`);
      }
      return 0;
    }

    // ---- draft:delete ----
    if (commandKey === 'draft:delete') {
      const mediaId = values['media-id'] || positionals[2];
      const payload = buildDraftDeletePayload({ mediaId });
      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.DRAFT_DELETE, payload, asJson);
        return 0;
      }
      if (!values.yes) {
        stderr.write('安全拦截: 删除草稿不可逆。如确认删除，请追加 --yes 参数重试。\n');
        return 2;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await deleteDraft(client, { mediaId });
      if (asJson) {
        outputJson(stdout, res);
      } else {
        stdout.write(`草稿已删除: media_id=${payload.media_id}\n`);
      }
      return 0;
    }

    // ---- mass:sendall ----
    if (commandKey === 'mass:sendall') {
      const rawPayload = loadRawPayload(values, cwd);
      const params = {
        rawPayload,
        isToAll: Boolean(values.all),
        tagId: values['tag-id'],
        msgtype: values.type || 'mpnews',
        mediaId: values['media-id'],
        mediaIds: values['media-ids'],
        content: values.content,
        cardId: values['card-id'],
        recommend: values.recommend,
        needOpenComment: values['open-comment'],
        onlyFansCanComment: values['fans-only-comment'],
        sendIgnoreReprint: values['send-ignore-reprint'],
        clientmsgid: values.clientmsgid,
      };
      const payload = buildMassSendAllPayload(params);

      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.MASS_SENDALL, payload, asJson);
        return 0;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await massSendAll(client, params);
      if (asJson) {
        outputJson(stdout, res);
      } else {
        stdout.write('群发任务已提交\n');
        stdout.write(`msg_id:      ${res.msg_id ?? '-'}\n`);
        if (res.msg_data_id !== undefined) {
          stdout.write(`msg_data_id: ${res.msg_data_id}\n`);
        }
        if (res.msg_id !== undefined) {
          stdout.write(`\n查询群发状态: wearticle mass get ${res.msg_id}\n`);
        }
      }
      return 0;
    }

    // ---- mass:preview ----
    if (commandKey === 'mass:preview') {
      const rawPayload = loadRawPayload(values, cwd);
      const params = {
        rawPayload,
        touser: values.touser,
        towxname: values.towxname,
        msgtype: values.type || 'mpnews',
        mediaId: values['media-id'],
        content: values.content,
        cardId: values['card-id'],
        cardExt: values['card-ext'],
      };
      const payload = buildMassPreviewPayload(params);

      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.MASS_PREVIEW, payload, asJson);
        return 0;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await massPreview(client, params);
      if (asJson) {
        outputJson(stdout, res);
      } else {
        stdout.write('预览消息发送成功\n');
        if (res.msg_id !== undefined) {
          stdout.write(`msg_id: ${res.msg_id}\n`);
        }
      }
      return 0;
    }

    // ---- mass:get ----
    if (commandKey === 'mass:get') {
      const msgId = values['msg-id'] || positionals[2];
      const payload = buildMassGetPayload({ msgId });
      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.MASS_GET, payload, asJson);
        return 0;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await getMassStatus(client, { msgId });
      if (asJson) {
        outputJson(stdout, res);
      } else {
        const label = MASS_STATUS_LABELS[res.msg_status] ?? '未知状态';
        stdout.write(`msg_id:     ${res.msg_id ?? msgId}\n`);
        stdout.write(`msg_status: ${res.msg_status} (${label})\n`);
      }
      return 0;
    }

    // ---- mass:delete ----
    if (commandKey === 'mass:delete') {
      const msgId = values['msg-id'] || positionals[2];
      const params = {
        msgId,
        url: values.url,
        articleIdx: values['article-idx'] ?? 0,
      };
      const payload = buildMassDeletePayload(params);

      if (dryRun) {
        outputDryRun(stdout, ENDPOINTS.MASS_DELETE, payload, asJson);
        return 0;
      }

      if (!values.yes) {
        const scope =
          payload.article_idx > 0
            ? `第 ${payload.article_idx} 篇图文`
            : '该次群发的全部图文';
        stderr.write(
          `安全拦截: 删除群发消息 (${scope}) 不可逆，且会使同一图文素材链接失效。如确认删除，请追加 --yes 参数重试。\n`
        );
        return 2;
      }

      const client = createClientFromValues(values, env, cwd, fetchImpl);
      const res = await deleteMassMessage(client, params);
      if (asJson) {
        outputJson(stdout, res);
      } else {
        stdout.write('群发消息已删除\n');
        if (payload.msg_id !== undefined) stdout.write(`msg_id:      ${payload.msg_id}\n`);
        if (payload.url) stdout.write(`url:         ${payload.url}\n`);
        stdout.write(`article_idx: ${payload.article_idx}\n`);
      }
      return 0;
    }

    stderr.write(`错误: 未处理的命令 ${commandKey}\n`);
    return 1;
  } catch (err) {
    stderr.write(`错误: ${err.message}\n`);
    return 1;
  }
}
