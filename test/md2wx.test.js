import test from 'node:test';
import assert from 'node:assert/strict';

import {
  convertMarkdownToWeChatHtml,
  estimateReadingStats,
} from '../.agents/skills/wx-publish-article/scripts/md2wx.mjs';

test('md2wx supports cinnabar (default) and olive tech blog themes without <style> tags', () => {
  const md = `---
title: "测试文章"
author: "华东野老"
date: "2026-12-23"
---

# 测试文章

## 一、核心原理

这是一段**重点内容**，包含行内代码 \`html_render\`。

- 列表要点一

\`\`\`js
console.log('ok');
\`\`\`
`;

  const cinnabar = convertMarkdownToWeChatHtml(md);
  assert.equal(cinnabar.meta.theme, 'cinnabar');
  assert.match(cinnabar.html, /#a63a2b/);
  assert.match(cinnabar.html, /data-darkmode-color="#e46f5c"/);
  assert.doesNotMatch(cinnabar.html, /<style[\s>]/i);

  const olive = convertMarkdownToWeChatHtml(md, { theme: 'olive' });
  assert.equal(olive.meta.theme, 'olive');
  assert.match(olive.html, /#4a6741/);
  assert.match(olive.html, /data-darkmode-color="#8fb67c"/);
  assert.match(olive.html, /border-left: 3px solid #4a6741;/);
  assert.doesNotMatch(olive.html, /<style[\s>]/i);

  assert.throws(
    () => convertMarkdownToWeChatHtml(md, { theme: 'unknown' }),
    /不支持的主题/
  );
});

test('md2wx renders ## 1 分钟速览 card without consuming 01 badge and estimates reading stats', () => {
  const md = `# 长文测试

## 1 分钟速览

- **核心结论**：先自检再交付。
- **工程兜底**：用沙箱隔离权限边界。

---

正文开篇介绍。

## 一、架构拆解

这里是正文第一章内容，包含若干中文字符与 \`MCP\` 关键词。

## 写在最后

保持克制与务实。
`;

  const res = convertMarkdownToWeChatHtml(md, { theme: 'olive' });
  assert.ok(res.meta.wordCount > 30);
  assert.ok(res.meta.readingMinutes >= 1);
  assert.match(res.meta.readingLabel, /全文约 .+ 字 · 预计阅读 \d+ 分钟/);

  // Lead summary card rendered with reading stats, and section 1 still gets badge 01
  assert.match(res.html, />1 分钟速览<\/span>/);
  assert.match(res.html, new RegExp(res.meta.readingLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(res.html, />01<\/span><span[^>]*>架构拆解<\/span>/);
  assert.doesNotMatch(res.html, />02<\/span>/);
  assert.match(res.html, />写在最后<\/p>/);
});

test('md2wx prepends compact reading meta when no lead summary exists and honors includeReadingMeta=false', () => {
  const md = `# 短文测试

这里是一段简短的正文内容，用于测试默认阅读时长提示条与关闭开关。
`;

  const withMeta = convertMarkdownToWeChatHtml(md);
  assert.match(withMeta.html, /全文约 .+ 字 · 预计阅读 \d+ 分钟/);

  const withoutMeta = convertMarkdownToWeChatHtml(md, { includeReadingMeta: false });
  assert.doesNotMatch(withoutMeta.html, /预计阅读/);

  const stats = estimateReadingStats(md);
  assert.equal(stats.readingMinutes, 1);
});

test('md2wx preserves pipes inside backticks and escaped pipes in Markdown tables', () => {
  const md = `# 表格测试

| 维度 | 预览工具 | 渲染工具 |
| --- | --- | --- |
| **入参** | \`appearance?: "dark" | "light"\` | \`height: 80..2000\` |
| **转义** | 支持 A \\| B | 正常三列 |
`;

  const res = convertMarkdownToWeChatHtml(md, { theme: 'olive' });
  const rows = res.html.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || [];
  assert.equal(rows.length, 3);
  for (const row of rows) {
    const cells = row.match(/<(?:th|td)\b/g) || [];
    assert.equal(cells.length, 3, `Expected 3 cells in row: ${row}`);
  }
  assert.match(res.html, /appearance\?: &quot;dark&quot; \| &quot;light&quot;/);
  assert.match(res.html, /支持 A \| B/);
});

test('md2wx keeps mp.weixin.qq.com links clickable and converts external URLs to footnotes', () => {
  const md = `# 链接测试

历史文章见[《智能界面》](https://mp.weixin.qq.com/s/example123)，外部参考见[GitHub](https://github.com/ylfeng250/wearticle)。
`;

  const res = convertMarkdownToWeChatHtml(md);
  assert.match(res.html, /<a href="https:\/\/mp\.weixin\.qq\.com\/s\/example123"/);
  assert.match(res.html, /<sup[^>]*>\[1\]<\/sup>/);
  assert.match(res.html, /\[1\] GitHub：https:\/\/github\.com\/ylfeng250\/wearticle/);
});
