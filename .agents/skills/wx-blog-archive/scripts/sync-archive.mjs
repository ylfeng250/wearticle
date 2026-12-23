#!/usr/bin/env node
/**
 * Helper script for managing the wx_blog Markdown archive:
 *   node sync-archive.mjs check  [--repo ../wx_blog]
 *   node sync-archive.mjs search <keyword> [--repo ...] [--limit 20]
 *   node sync-archive.mjs sync   [--repo ...] [--upsert YYYY/MM/YYYY-MM-DD-标题.md] [--digest "..."]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO =
  process.env.WX_BLOG_REPO || path.resolve(SCRIPT_DIR, '../../../../../wx_blog');

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return { data: {}, body: content };
  const raw = match[1];
  const data = {};
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    } else if (val === 'true') {
      val = true;
    } else if (val === 'false') {
      val = false;
    } else if (/^-?\d+$/.test(val)) {
      val = Number(val);
    }
    data[key] = val;
  }
  const body = content.slice(match[0].length);
  return { data, body };
}

function listArchiveMarkdownFiles(repoDir) {
  const files = [];
  for (const year of fs.readdirSync(repoDir)) {
    if (!/^\d{4}$/.test(year)) continue;
    const yearDir = path.join(repoDir, year);
    if (!fs.statSync(yearDir).isDirectory()) continue;
    for (const month of fs.readdirSync(yearDir)) {
      if (!/^\d{2}$/.test(month)) continue;
      const monthDir = path.join(yearDir, month);
      if (!fs.statSync(monthDir).isDirectory()) continue;
      for (const file of fs.readdirSync(monthDir)) {
        if (file.endsWith('.md')) {
          files.push(`${year}/${month}/${file}`);
        }
      }
    }
  }
  return files.sort().reverse();
}

function parseIndexMd(indexText) {
  const counts = {};
  for (const m of indexText.matchAll(/^- ([^：:]+)[：:]\s*(\d+)\s*$/gm)) {
    counts[m[1].trim()] = Number(m[2]);
  }

  const sections = new Map();
  let currentMonth = null;
  for (const line of indexText.split(/\r?\n/)) {
    const heading = line.match(/^###\s+(\d{4}\/\d{2})\s*$/);
    if (heading) {
      currentMonth = heading[1];
      if (!sections.has(currentMonth)) sections.set(currentMonth, []);
      continue;
    }
    const item = line.match(/^- \[(.+)\]\((.+?\.md)\)$/);
    if (item && currentMonth) {
      sections.get(currentMonth).push({ title: item[1], relPath: item[2] });
    }
  }

  return { counts, sections };
}

function extractLocalImageLinks(body) {
  const links = [];
  for (const m of body.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
    const rawTarget = m[1].trim();
    if (/^https?:\/\//i.test(rawTarget) || rawTarget.startsWith('data:')) continue;
    links.push(rawTarget);
  }
  return links;
}

function getTitleForFile(repoDir, relPath) {
  const fullPath = path.join(repoDir, relPath);
  const content = fs.readFileSync(fullPath, 'utf8');
  const { data } = parseFrontmatter(content);
  if (data.title) return String(data.title);
  const h1 = content.match(/^#\s+(.+)$/m);
  if (h1) return h1[1].trim();
  return path.basename(relPath, '.md').replace(/^\d{4}-\d{2}-\d{2}-/, '');
}

function runCheck(repoDir) {
  const errors = [];
  const warnings = [];

  if (!fs.existsSync(repoDir)) {
    console.error(`错误: 仓库目录不存在: ${repoDir}`);
    return 1;
  }

  const mdFiles = listArchiveMarkdownFiles(repoDir);
  const mdSet = new Set(mdFiles);

  let checkedImages = 0;
  for (const relPath of mdFiles) {
    const fullPath = path.join(repoDir, relPath);
    const content = fs.readFileSync(fullPath, 'utf8');
    const { data, body } = parseFrontmatter(content);

    if (!data.title) warnings.push(`缺少 frontmatter title: ${relPath}`);
    if (!data.date) warnings.push(`缺少 frontmatter date: ${relPath}`);
    if (typeof data.source === 'string' && data.source.includes('tempkey=')) {
      errors.push(`检测到临时微信预览链接 (tempkey=): ${relPath}`);
    }

    const dir = path.dirname(fullPath);
    for (const imgRel of extractLocalImageLinks(body)) {
      checkedImages += 1;
      const imgPath = path.resolve(dir, imgRel);
      if (!fs.existsSync(imgPath)) {
        errors.push(`缺失本地配图: ${relPath} -> ${imgRel}`);
      }
    }
  }

  // Check INDEX.md
  const indexPath = path.join(repoDir, 'INDEX.md');
  if (!fs.existsSync(indexPath)) {
    errors.push('缺少 INDEX.md');
  } else {
    const { counts, sections } = parseIndexMd(fs.readFileSync(indexPath, 'utf8'));
    const indexedSet = new Set();
    for (const entries of sections.values()) {
      for (const e of entries) indexedSet.add(e.relPath);
    }

    const missingInIndex = mdFiles.filter((f) => !indexedSet.has(f));
    const missingOnDisk = [...indexedSet].filter((f) => !mdSet.has(f));

    for (const f of missingInIndex) errors.push(`INDEX.md 漏录文章: ${f}`);
    for (const f of missingOnDisk) errors.push(`INDEX.md 存在死链: ${f}`);

    if (counts['已保存图文'] !== mdFiles.length) {
      errors.push(
        `INDEX.md「已保存图文」计数(${counts['已保存图文']})与实际文件数(${mdFiles.length})不一致`
      );
    }
  }

  // Check articles.json
  const catalogPath = path.join(repoDir, 'articles.json');
  if (fs.existsSync(catalogPath)) {
    try {
      const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      if (!Array.isArray(catalog)) {
        errors.push('articles.json 必须是 JSON 数组');
      } else {
        for (const item of catalog) {
          if (typeof item.url === 'string' && item.url.includes('tempkey=')) {
            errors.push(`articles.json 含临时预览链接 (tempkey=): ${item.title}`);
          }
        }
      }
    } catch (err) {
      errors.push(`articles.json JSON 解析失败: ${err.message}`);
    }
  }

  console.log(`仓库: ${repoDir}`);
  console.log(`已扫描文章: ${mdFiles.length} 篇，校验本地配图引用: ${checkedImages} 处`);
  if (warnings.length > 0) {
    console.log(`告警 (${warnings.length}):`);
    for (const w of warnings.slice(0, 20)) console.log(`  [WARN] ${w}`);
  }
  if (errors.length > 0) {
    console.error(`错误 (${errors.length}):`);
    for (const e of errors) console.error(`  [ERROR] ${e}`);
    return 1;
  }

  console.log('校验通过: 目录、配图、INDEX.md 与 articles.json 均一致且无临时链接泄露。');
  return 0;
}

function runSearch(repoDir, keyword, limit) {
  if (!keyword) {
    console.error('用法: node sync-archive.mjs search <关键词> [--limit 20]');
    return 1;
  }

  const kw = keyword.toLowerCase();
  const indexPath = path.join(repoDir, 'INDEX.md');
  const catalogPath = path.join(repoDir, 'articles.json');

  const pathByTitle = new Map();
  const pathByAppMsgId = new Map();
  for (const relPath of listArchiveMarkdownFiles(repoDir)) {
    const content = fs.readFileSync(path.join(repoDir, relPath), 'utf8');
    const { data } = parseFrontmatter(content);
    if (data.title && !pathByTitle.has(String(data.title))) {
      pathByTitle.set(String(data.title), relPath);
    }
    if (data.appmsgid) {
      pathByAppMsgId.set(`${data.appmsgid}:${data.itemidx ?? 1}`, relPath);
    }
  }
  if (fs.existsSync(indexPath)) {
    const { sections } = parseIndexMd(fs.readFileSync(indexPath, 'utf8'));
    for (const entries of sections.values()) {
      for (const e of entries) {
        if (!pathByTitle.has(e.title)) pathByTitle.set(e.title, e.relPath);
      }
    }
  }

  const hits = [];
  if (fs.existsSync(catalogPath)) {
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
    for (const item of catalog) {
      const matchedPath =
        (item.appmsgid && pathByAppMsgId.get(`${item.appmsgid}:${item.itemidx ?? 1}`)) ||
        pathByTitle.get(item.title) ||
        '';
      const hay = `${item.title || ''}\n${item.digest || ''}\n${matchedPath}`.toLowerCase();
      if (hay.includes(kw)) {
        const dateStr = item.sent_time
          ? new Date(Number(item.sent_time) * 1000).toISOString().slice(0, 10)
          : '-';
        hits.push({
          date: dateStr,
          title: item.title || '无标题',
          deleted: Boolean(item.is_deleted),
          path: matchedPath || '(未保存 Markdown)',
          url: item.url || '',
        });
      }
    }
  }

  console.log(`关键词 "${keyword}" 共命中 ${hits.length} 条记录（最多显示 ${limit} 条）:`);
  for (const h of hits.slice(0, limit)) {
    const tag = h.deleted ? '[已删除] ' : '';
    console.log(`- [${h.date}] ${tag}${h.title}`);
    console.log(`  文件: ${h.path}`);
    if (h.url) console.log(`  链接: ${h.url}`);
  }
  return 0;
}

function extractDigestFromBody(body) {
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !l.startsWith('#') &&
        !l.startsWith('![') &&
        !l.startsWith('---') &&
        !l.startsWith('|')
    );
  const plain = (lines[0] || '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`(.+?)`/g, '$1')
    .replace(/\[(.+?)\]\([^)]+\)/g, '$1');
  return plain.slice(0, 100);
}

function runSync(repoDir, upsertRelPath, explicitDigest) {
  const mdFiles = listArchiveMarkdownFiles(repoDir);
  const mdSet = new Set(mdFiles);
  const indexPath = path.join(repoDir, 'INDEX.md');
  const catalogPath = path.join(repoDir, 'articles.json');

  // 1. Optional upsert into articles.json
  let catalog = [];
  if (fs.existsSync(catalogPath)) {
    catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  }

  if (upsertRelPath) {
    const normalizedRel = upsertRelPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const fullPath = path.join(repoDir, normalizedRel);
    if (!fs.existsSync(fullPath)) {
      console.error(`错误: --upsert 指定文件不存在: ${fullPath}`);
      return 1;
    }

    const content = fs.readFileSync(fullPath, 'utf8');
    const { data, body } = parseFrontmatter(content);
    const title = String(data.title || getTitleForFile(repoDir, normalizedRel));
    const source = typeof data.source === 'string' ? data.source.trim() : '';
    if (source.includes('tempkey=')) {
      console.error('错误: frontmatter source 包含临时预览链接 (tempkey=)，拒绝写入 articles.json');
      return 1;
    }

    const dateStr =
      typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)
        ? data.date
        : path.basename(normalizedRel).slice(0, 10);
    const sentTime = Math.floor(new Date(`${dateStr}T12:00:00+08:00`).getTime() / 1000);
    const digest = explicitDigest ?? (data.digest ? String(data.digest) : extractDigestFromBody(body));
    const cover = typeof data.cover === 'string' ? data.cover.trim() : '';

    const matchIdx = catalog.findIndex((item) => {
      if (data.draft_media_id && item.draft_media_id === data.draft_media_id) return true;
      if (data.appmsgid && item.appmsgid === data.appmsgid) return true;
      if (item.title === title && !item.is_deleted) return true;
      return false;
    });

    if (matchIdx >= 0) {
      const existing = catalog[matchIdx];
      catalog[matchIdx] = {
        ...existing,
        title,
        url: source || existing.url || '',
        digest: digest || existing.digest || '',
        cover: cover || existing.cover || '',
        ...(data.draft_media_id ? { draft_media_id: String(data.draft_media_id) } : {}),
        ...(data.status ? { status: String(data.status) } : {}),
      };
      console.log(`已更新 articles.json 已有条目: ${title}`);
    } else {
      const entry = {
        title,
        url: source,
        digest,
        cover,
        is_deleted: false,
        appmsgid: data.appmsgid ?? null,
        itemidx: data.itemidx ?? 1,
        msgid: data.msgid ?? null,
        publish_type: 101,
        sent_time: Number.isFinite(sentTime) ? sentTime : Math.floor(Date.now() / 1000),
        read_num: 0,
        like_num: 0,
        comment_num: 0,
        ...(data.draft_media_id ? { draft_media_id: String(data.draft_media_id) } : {}),
        ...(data.status ? { status: String(data.status) } : {}),
      };
      catalog.unshift(entry);
      console.log(`已在 articles.json 顶部新增条目: ${title}`);
    }

    fs.writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  }

  // 2. Rebuild INDEX.md preserving historical ordering and counts
  const existingIndex = fs.existsSync(indexPath)
    ? parseIndexMd(fs.readFileSync(indexPath, 'utf8'))
    : { counts: {}, sections: new Map() };

  const newSections = new Map();
  const seenPaths = new Set();

  // First keep existing entries that still exist on disk, preserving exact order
  for (const [month, entries] of existingIndex.sections.entries()) {
    const kept = [];
    for (const entry of entries) {
      if (mdSet.has(entry.relPath)) {
        kept.push({
          title: getTitleForFile(repoDir, entry.relPath),
          relPath: entry.relPath,
        });
        seenPaths.add(entry.relPath);
      }
    }
    if (kept.length > 0) {
      newSections.set(month, kept);
    }
  }

  // Insert any newly added files at the top of their YYYY/MM section (sorted descending by filename)
  const newFiles = mdFiles.filter((f) => !seenPaths.has(f));
  for (const relPath of newFiles) {
    const month = relPath.slice(0, 7); // YYYY/MM
    const entry = {
      title: getTitleForFile(repoDir, relPath),
      relPath,
    };
    if (!newSections.has(month)) {
      newSections.set(month, []);
    }
    newSections.get(month).unshift(entry);
  }

  const sortedMonths = [...newSections.keys()].sort().reverse();
  const deletedCount = existingIndex.counts['已删除未保存'] ?? 33;
  const stickerCount = existingIndex.counts['贴图未保存'] ?? 38;
  const videoCount = existingIndex.counts['视频未保存'] ?? 1;
  const shortTextCount = existingIndex.counts['短文本未保存'] ?? 2;
  const savedCount = mdFiles.length;
  const totalRecords = Math.max(
    catalog.length,
    savedCount + deletedCount + stickerCount + videoCount + shortTextCount
  );

  const lines = [
    '# 华东野老文章归档',
    '',
    `- 发表记录：${totalRecords}`,
    `- 已保存图文：${savedCount}`,
    `- 已删除未保存：${deletedCount}`,
    `- 贴图未保存：${stickerCount}`,
    `- 视频未保存：${videoCount}`,
    `- 短文本未保存：${shortTextCount}`,
    '',
    '## 目录',
    '',
  ];

  for (const month of sortedMonths) {
    lines.push(`### ${month}`, '');
    for (const entry of newSections.get(month)) {
      lines.push(`- [${entry.title}](${entry.relPath})`);
    }
    lines.push('');
  }

  fs.writeFileSync(indexPath, `${lines.join('\n')}`, 'utf8');
  console.log(`已同步 INDEX.md: 已保存图文=${savedCount}，发表记录=${totalRecords}，新增条目=${newFiles.length}`);
  return 0;
}

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: {
    repo: { type: 'string' },
    upsert: { type: 'string' },
    digest: { type: 'string' },
    limit: { type: 'string' },
  },
  allowPositionals: true,
});

const cmd = positionals[0] || 'check';
const repoDir = path.resolve(values.repo || DEFAULT_REPO);

if (cmd === 'check') {
  process.exit(runCheck(repoDir));
} else if (cmd === 'search') {
  const keyword = positionals.slice(1).join(' ');
  const limit = values.limit ? Number(values.limit) : 20;
  process.exit(runSearch(repoDir, keyword, Number.isFinite(limit) && limit > 0 ? limit : 20));
} else if (cmd === 'sync') {
  process.exit(runSync(repoDir, values.upsert, values.digest));
} else {
  console.error(`未知子命令: ${cmd}（支持: check | search | sync）`);
  process.exit(1);
}
