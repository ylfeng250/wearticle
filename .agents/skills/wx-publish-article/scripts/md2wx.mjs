#!/usr/bin/env node
/**
 * Convert Markdown to WeChat-compatible inline-CSS HTML with full
 * WeChat Light + Dark Mode adaptation (rgba translucent surfaces +
 * explicit data-darkmode-color / data-darkmode-bgcolor attributes).
 *
 * Themes:
 *   - cinnabar (default): 「朱砂人文」(Cinnabar Warm Magazine, #a63a2b)
 *   - olive:              「橄榄技术」(Olive Tech Journal, #4a6741)
 *
 * Usage:
 *   node md2wx.mjs <input.md> [-o output.html] [--theme cinnabar|olive] [--image-map map.json] [--include-header] [--json]
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const FONT_SANS =
  "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";
const FONT_MONO = "Menlo, Consolas, 'SFMono-Regular', monospace";

const THEMES = {
  cinnabar: {
    name: 'cinnabar',
    label: '朱砂人文',
    eyebrow: '观察手记',
    badgeMono: false,
    codeAccentBar: false,
    uniformTableData: false,

    // Light-mode ink & accent
    accent: '#a63a2b',
    accentCodeText: '#8c2d19',
    linkUnderline: 'rgba(166, 58, 43, 0.45)',
    inkStrong: '#1c1917',
    inkBody: '#2c2a29',
    inkMuted: '#78716c',
    inkQuote: '#5c4b42',
    inkMeta: '#8c8279',
    inkCode: '#44372d',
    inkClosing: '#44403c',

    // Translucent surfaces & borders (adapt gracefully on both light & dark canvases)
    highlightLine: 'rgba(217, 138, 92, 0.55)',
    surfaceWarm: 'rgba(166, 58, 43, 0.045)',
    surfaceQuote: 'rgba(166, 58, 43, 0.065)',
    surfaceCode: 'rgba(120, 105, 90, 0.08)',
    surfaceInlineCode: 'rgba(166, 58, 43, 0.10)',
    borderWarm: 'rgba(140, 120, 100, 0.24)',
    borderStrong: 'rgba(140, 120, 100, 0.38)',
    borderCode: 'rgba(140, 120, 100, 0.24)',
    borderRow: 'rgba(140, 120, 100, 0.16)',
    borderImg: 'rgba(140, 120, 100, 0.18)',

    // Explicit WeChat dark-mode overrides
    dm: {
      accent: '#e46f5c',
      badgeBg: '#b94838',
      badgeInk: '#ffffff',
      inkStrong: '#f2ede7',
      inkBody: '#d8d3cc',
      inkMuted: '#a69e95',
      inkQuote: '#cfc4b8',
      inkMeta: '#9c948b',
      inkCode: '#e3d9ce',
      inkInlineCode: '#f09c8a',
      surfaceWarm: '#252220',
      surfaceQuote: '#2a211e',
      surfaceCode: '#262422',
      surfaceInlineCode: '#352521',
    },

    fontSans: FONT_SANS,
    fontMono: FONT_MONO,
  },

  olive: {
    name: 'olive',
    label: '橄榄绿技术博客',
    eyebrow: '技术拆解',
    badgeMono: true,
    codeAccentBar: true,
    uniformTableData: true,

    // Light-mode olive tech journal palette
    accent: '#4a6741',
    accentCodeText: '#354d2d',
    linkUnderline: 'rgba(74, 103, 65, 0.45)',
    inkStrong: '#1a2119',
    inkBody: '#2c332b',
    inkMuted: '#636e60',
    inkQuote: '#42503e',
    inkMeta: '#7a8577',
    inkCode: '#283625',
    inkClosing: '#3a4637',

    // Translucent olive-tinted surfaces & crisp hairline borders
    highlightLine: 'rgba(122, 154, 98, 0.48)',
    surfaceWarm: 'rgba(74, 103, 65, 0.055)',
    surfaceQuote: 'rgba(74, 103, 65, 0.075)',
    surfaceCode: 'rgba(74, 103, 65, 0.065)',
    surfaceInlineCode: 'rgba(74, 103, 65, 0.105)',
    borderWarm: 'rgba(74, 103, 65, 0.22)',
    borderStrong: 'rgba(74, 103, 65, 0.38)',
    borderCode: 'rgba(74, 103, 65, 0.24)',
    borderRow: 'rgba(74, 103, 65, 0.14)',
    borderImg: 'rgba(74, 103, 65, 0.20)',

    // Explicit WeChat dark-mode overrides (high contrast sage-olive on #191919)
    dm: {
      accent: '#8fb67c',
      badgeBg: '#4f7045',
      badgeInk: '#f3f7f1',
      inkStrong: '#edf2eb',
      inkBody: '#d2d9cf',
      inkMuted: '#98a394',
      inkQuote: '#c2cec0',
      inkMeta: '#8c9788',
      inkCode: '#d8e3d4',
      inkInlineCode: '#a9cf97',
      surfaceWarm: '#20261f',
      surfaceQuote: '#222b20',
      surfaceCode: '#1e251d',
      surfaceInlineCode: '#273324',
    },

    fontSans: FONT_SANS,
    fontMono: FONT_MONO,
  },
};

function resolveTheme(themeName = 'cinnabar') {
  const key = String(themeName || 'cinnabar').toLowerCase();
  if (!THEMES[key]) {
    throw new Error(
      `不支持的主题 "${themeName}"，可选值: ${Object.keys(THEMES).join(', ')}`
    );
  }
  return THEMES[key];
}

const CLOSING_HEADING_RE = /^(写在最后|结语|尾声|写在结尾|最后)$/;
const LEAD_SUMMARY_HEADING_RE = /^(1\s*分钟速览|快速导读|本文速览|核心概要|TL;?DR)$/i;
const READING_META_LINE_RE = /^(?:全文约|约\s*[\d,]+\s*字|预计阅读)/;

export function estimateReadingStats(markdownBody) {
  const withoutStatsLine = markdownBody.replace(
    /^\s*(?:>\s*)?(?:全文约|约\s*[\d,]+\s*字|预计阅读).*$/gm,
    ''
  );
  const cleaned = withoutStatsLine
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/```[a-zA-Z0-9_-]*\n?/g, ' ')
    .replace(/[#>*_`~|-]/g, ' ');
  const cjk = (cleaned.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  const latinWords = (
    cleaned
      .replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ')
      .match(/[A-Za-z0-9_.-]+/g) || []
  ).length;
  const wordCount = cjk + latinWords;
  const roundedWordCount =
    wordCount >= 1000
      ? Math.round(wordCount / 100) * 100
      : wordCount >= 100
        ? Math.round(wordCount / 50) * 50
        : wordCount;
  const imgs = (markdownBody.match(/!\[[^\]]*\]\([^)]+\)/g) || []).length;
  const tables = (
    markdownBody.match(/^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/gm) || []
  ).length;
  const readingMinutes = Math.max(
    1,
    Math.ceil(wordCount / 400 + imgs * 0.35 + tables * 0.4)
  );
  const formattedWords = roundedWordCount.toLocaleString('en-US');
  const readingLabel = `全文约 ${formattedWords} 字 · 预计阅读 ${readingMinutes} 分钟`;
  return { wordCount, roundedWordCount, readingMinutes, readingLabel };
}

function dmAttrs(color, bgcolor) {
  const parts = [];
  if (color) parts.push(`data-darkmode-color="${color}"`);
  if (bgcolor) parts.push(`data-darkmode-bgcolor="${bgcolor}"`);
  return parts.length ? ` ${parts.join(' ')}` : '';
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseFrontmatter(md) {
  const match = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { meta: {}, body: md };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    meta[key] = val;
  }
  return { meta, body: md.slice(match[0].length) };
}

function stripHeadingPrefix(text) {
  return text
    .replace(/^[一二三四五六七八九十百]+[、.．]\s*/, '')
    .replace(/^\d{1,2}[、.．\s]+/, '')
    .trim();
}

function renderInline(raw, ctx, { highlightBold = true } = {}) {
  const THEME = ctx.theme;
  const codeSpans = [];
  let text = raw.replace(/`([^`]+)`/g, (_, code) => {
    const token = `\u0000CODE${codeSpans.length}\u0000`;
    codeSpans.push(
      `<code${dmAttrs(THEME.dm.inkInlineCode, THEME.dm.surfaceInlineCode)} style="font-family: ${THEME.fontMono}; font-size: 13px; background-color: ${THEME.surfaceInlineCode}; color: ${THEME.accentCodeText}; padding: 1px 5px; border-radius: 3px;">${escapeHtml(code)}</code>`
    );
    return token;
  });

  // Inline images (e.g. inside list items or paragraphs)
  const imgSpans = [];
  text = text.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => {
    const origSrc = src.trim();
    ctx.images.push(origSrc);
    const mappedSrc = ctx.imageMap[origSrc] || ctx.imageMap[path.basename(origSrc)] || origSrc;
    const token = `\u0000IMG${imgSpans.length}\u0000`;
    const altAttr = alt.trim() ? ` alt="${escapeHtml(alt.trim())}"` : '';
    imgSpans.push(
      `<img src="${escapeHtml(mappedSrc)}"${altAttr} style="max-width: 100%; border-radius: 6px; border: 1px solid ${THEME.borderImg}; display: block; margin: 10px auto;" />`
    );
    return token;
  });

  text = escapeHtml(text);

  // Links:
  // - WeChat Official Account article links (mp.weixin.qq.com) stay clickable <a> links (supported natively by WeChat!)
  // - Other external links convert to superscript footnotes (blocked on unverified/personal accounts)
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) => {
    if (/^https?:\/\/mp\.weixin\.qq\.com\//i.test(url)) {
      return `<a href="${url}"${dmAttrs(THEME.dm.accent)} style="color: ${THEME.accent}; text-decoration: none; border-bottom: 1px solid ${THEME.linkUnderline}; padding-bottom: 1px;">${label}</a>`;
    }
    let idx = ctx.footnotes.findIndex((f) => f.url === url);
    if (idx === -1) {
      ctx.footnotes.push({ label, url });
      idx = ctx.footnotes.length - 1;
    }
    return `<span${dmAttrs(THEME.dm.accent)} style="color: ${THEME.accent};">${label}</span><sup${dmAttrs(THEME.dm.accent)} style="color: ${THEME.accent}; font-size: 11px; margin-left: 1px;">[${idx + 1}]</sup>`;
  });

  // Bold: move trailing Chinese punctuation outside <strong> to avoid WeChat rendering bugs
  const strongStyle = highlightBold
    ? `color: ${THEME.inkStrong}; border-bottom: 2px solid ${THEME.highlightLine}; padding-bottom: 1px;`
    : `color: ${THEME.inkStrong};`;

  text = text.replace(/\*\*([^*]+?)\*\*/g, (_, inner) => {
    const m = inner.match(/^([\s\S]+?)([，。！？；：、）】》」』]+)$/);
    if (m) {
      return `<strong${dmAttrs(THEME.dm.inkStrong)} style="${strongStyle}">${m[1]}</strong>${m[2]}`;
    }
    return `<strong${dmAttrs(THEME.dm.inkStrong)} style="${strongStyle}">${inner}</strong>`;
  });

  // Italic
  text = text.replace(/(?<!\*)\*([^*]+?)\*(?!\*)/g, (_, inner) => {
    return `<em${dmAttrs(THEME.dm.inkQuote)} style="color: ${THEME.inkQuote}; font-style: italic;">${inner}</em>`;
  });

  // Restore inline code and image spans
  text = text.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeSpans[Number(i)]);
  text = text.replace(/\u0000IMG(\d+)\u0000/g, (_, i) => imgSpans[Number(i)]);
  return text;
}

function isTableSeparator(line) {
  return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
}

function splitTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      cur += '|';
      i += 1;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      cur += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function renderTable(headerLine, rowLines, ctx) {
  const THEME = ctx.theme;
  const headers = splitTableRow(headerLine);
  const rows = rowLines.map(splitTableRow);

  const thCells = headers
    .map((h, i) => {
      const color = THEME.uniformTableData
        ? i === 0
          ? THEME.inkStrong
          : THEME.accent
        : i === 0
          ? THEME.inkStrong
          : i === headers.length - 1
            ? THEME.accent
            : THEME.inkMuted;
      const dmColor = THEME.uniformTableData
        ? i === 0
          ? THEME.dm.inkStrong
          : THEME.dm.accent
        : i === 0
          ? THEME.dm.inkStrong
          : i === headers.length - 1
            ? THEME.dm.accent
            : THEME.dm.inkMuted;
      const nowrap = i === 0 ? ' white-space: nowrap;' : '';
      return `<th${dmAttrs(dmColor, THEME.dm.surfaceWarm)} style="padding: 9px 7px; text-align: left; font-weight: 700; color: ${color};${nowrap}">${renderInline(h, ctx, { highlightBold: false })}</th>`;
    })
    .join('');

  const bodyRows = rows
    .map((cols, rIdx) => {
      const border =
        rIdx === rows.length - 1
          ? `2px solid ${THEME.borderStrong}`
          : `1px solid ${THEME.borderRow}`;
      const tds = cols
        .map((cell, cIdx) => {
          const dmColor =
            cIdx === 0
              ? THEME.dm.inkStrong
              : THEME.uniformTableData || cIdx === cols.length - 1
                ? THEME.dm.inkBody
                : THEME.dm.inkMuted;
          const style =
            cIdx === 0
              ? `padding: 9px 7px; font-weight: 600; color: ${THEME.inkStrong}; white-space: nowrap; vertical-align: top;`
              : THEME.uniformTableData || cIdx === cols.length - 1
                ? `padding: 9px 7px; color: ${THEME.inkBody}; vertical-align: top;`
                : `padding: 9px 7px; color: ${THEME.inkMuted}; vertical-align: top;`;
          return `<td${dmAttrs(dmColor, 'transparent')} style="${style}">${renderInline(cell, ctx, { highlightBold: false })}</td>`;
        })
        .join('');
      return `<tr style="border-bottom: ${border};">${tds}</tr>`;
    })
    .join('');

  const tableMinWidth = THEME.uniformTableData && headers.length >= 3 ? ' min-width: 460px;' : '';
  return `<section style="margin: 0 0 24px; overflow-x: auto;">
    <table style="width: 100%;${tableMinWidth} border-collapse: collapse; font-size: 13px; line-height: 1.65;">
      <thead><tr${dmAttrs(null, THEME.dm.surfaceWarm)} style="border-top: 2px solid ${THEME.accent}; border-bottom: 1px solid ${THEME.borderStrong}; background-color: ${THEME.surfaceWarm};">${thCells}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
  </section>`;
}

export function convertMarkdownToWeChatHtml(
  markdown,
  {
    imageMap = {},
    includeHeader = false,
    includeReadingMeta = true,
    theme = 'cinnabar',
  } = {}
) {
  const THEME = resolveTheme(theme);
  const { meta, body } = parseFrontmatter(markdown);
  const readingStats = estimateReadingStats(body);
  const lines = body.replace(/\r\n/g, '\n').split('\n');

  const ctx = {
    theme: THEME,
    footnotes: [],
    images: [],
    imageMap,
    h2Count: 0,
  };

  let extractedTitle = meta.title || '';
  const blocks = [];
  let inClosing = false;
  const closingBlocks = [];
  let inLeadSummary = false;
  let leadSummaryHasItems = false;
  let leadSummaryTitle = '';
  let leadSummaryMeta = '';
  const leadSummaryBlocks = [];

  const flushLeadSummary = () => {
    if (!inLeadSummary) return;
    inLeadSummary = false;
    if (leadSummaryBlocks.length === 0 && !leadSummaryMeta) return;
    const label = escapeHtml(leadSummaryTitle || '1 分钟速览');
    const statsText = escapeHtml(leadSummaryMeta || readingStats.readingLabel);
    const metaHtml = includeReadingMeta
      ? `<span${dmAttrs(THEME.dm.inkMeta, 'transparent')} style="font-family: ${THEME.fontMono}; font-size: 11.5px; color: ${THEME.inkMeta};">${statsText}</span>`
      : '';
    const lastIdx = leadSummaryBlocks.length - 1;
    if (lastIdx >= 0) {
      leadSummaryBlocks[lastIdx] = leadSummaryBlocks[lastIdx].replace(
        /margin: 0 0 \d+px;/,
        'margin: 0;'
      );
    }
    blocks.push(
      `<section${dmAttrs(THEME.dm.inkBody, THEME.dm.surfaceWarm)} style="background-color: ${THEME.surfaceWarm}; border: 1px solid ${THEME.borderWarm}; border-top: 3px solid ${THEME.accent}; border-radius: 8px; padding: 14px 16px; margin: 0 0 22px;"><section style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; padding-bottom: 9px; margin-bottom: 11px; border-bottom: 1px dashed ${THEME.borderWarm};"><span${dmAttrs(THEME.dm.accent, 'transparent')} style="font-size: 12.5px; font-weight: 700; color: ${THEME.accent}; letter-spacing: 1.2px;">${label}</span>${metaHtml}</section>${leadSummaryBlocks.join('\n')}</section>`
    );
    ctx.hasLeadSummary = true;
  };

  const pushBlock = (html) => {
    if (inClosing) closingBlocks.push(html);
    else blocks.push(html);
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      if (inLeadSummary) flushLeadSummary();
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const codeLeftBorder = THEME.codeAccentBar
        ? ` border-left: 3px solid ${THEME.accent};`
        : '';
      pushBlock(
        `<section${dmAttrs(THEME.dm.inkCode, THEME.dm.surfaceCode)} style="background-color: ${THEME.surfaceCode}; border: 1px solid ${THEME.borderCode};${codeLeftBorder} border-radius: 6px; padding: 12px 14px; margin: 0 0 18px; overflow-x: auto;"><pre${dmAttrs(THEME.dm.inkCode, 'transparent')} style="margin: 0; font-family: ${THEME.fontMono}; font-size: 12.5px; line-height: 1.65; color: ${THEME.inkCode}; white-space: pre;"><code${dmAttrs(THEME.dm.inkCode)}>${escapeHtml(codeLines.join('\n'))}</code></pre></section>`
      );
      continue;
    }

    // H1
    const h1 = trimmed.match(/^#\s+(.+)$/);
    if (h1) {
      if (!extractedTitle) extractedTitle = h1[1].trim();
      i += 1;
      continue;
    }

    // H2
    const h2 = trimmed.match(/^##\s+(.+)$/);
    if (h2) {
      if (inLeadSummary) flushLeadSummary();
      const headingText = h2[1].trim();
      if (LEAD_SUMMARY_HEADING_RE.test(headingText) && ctx.h2Count === 0 && !ctx.hasLeadSummary) {
        inLeadSummary = true;
        leadSummaryTitle = headingText;
      } else if (CLOSING_HEADING_RE.test(headingText)) {
        inClosing = true;
        ctx.closingTitle = headingText;
      } else {
        inClosing = false;
        ctx.h2Count += 1;
        const badge = String(ctx.h2Count).padStart(2, '0');
        const cleanTitle = stripHeadingPrefix(headingText);
        const badgeFont = THEME.badgeMono ? ` font-family: ${THEME.fontMono};` : '';
        pushBlock(
          `<section style="display: flex; align-items: flex-start; gap: 8px; margin: 28px 0 16px; border-bottom: 1px solid ${THEME.borderWarm}; padding-bottom: 8px;"><span${dmAttrs(THEME.dm.badgeInk, THEME.dm.badgeBg)} style="flex-shrink: 0; background-color: ${THEME.accent}; color: #ffffff;${badgeFont} font-size: 11.5px; font-weight: 700; padding: 2px 7px; border-radius: 3px; line-height: 1.4; margin-top: 2px;">${badge}</span><span${dmAttrs(THEME.dm.inkStrong)} style="font-size: 16px; font-weight: 700; color: ${THEME.inkStrong}; line-height: 1.45;">${renderInline(cleanTitle, ctx, { highlightBold: false })}</span></section>`
        );
      }
      i += 1;
      continue;
    }

    // H3
    const h3 = trimmed.match(/^###\s+(.+)$/);
    if (h3) {
      pushBlock(
        `<h3${dmAttrs(THEME.dm.inkStrong, 'transparent')} style="font-size: 15.5px; font-weight: 700; color: ${THEME.inkStrong}; border-left: 3px solid ${THEME.accent}; padding-left: 10px; margin: 22px 0 12px; line-height: 1.45;">${renderInline(h3[1].trim(), ctx, { highlightBold: false })}</h3>`
      );
      i += 1;
      continue;
    }

    // Standalone image
    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imgMatch) {
      const alt = imgMatch[1].trim();
      const origSrc = imgMatch[2].trim();
      ctx.images.push(origSrc);
      const mappedSrc = imageMap[origSrc] || imageMap[path.basename(origSrc)] || origSrc;
      const caption = alt
        ? `<p${dmAttrs(THEME.dm.inkMeta, 'transparent')} style="margin: 6px 0 0; font-size: 12.5px; color: ${THEME.inkMeta}; text-align: center;">${escapeHtml(alt)}</p>`
        : '';
      pushBlock(
        `<section style="margin: 18px 0 20px; text-align: center;"><img src="${escapeHtml(mappedSrc)}" style="max-width: 100%; border-radius: 6px; border: 1px solid ${THEME.borderImg}; display: block; margin: 0 auto;" />${caption}</section>`
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      const qHtml = quoteLines
        .filter((l) => l.length > 0)
        .map((l) => renderInline(l, ctx, { highlightBold: false }))
        .join('<br/>');
      pushBlock(
        `<blockquote${dmAttrs(THEME.dm.inkQuote, THEME.dm.surfaceQuote)} style="margin: 20px 0 24px; padding: 14px 16px; background-color: ${THEME.surfaceQuote}; border-left: 3px solid ${THEME.accent}; color: ${THEME.inkQuote}; font-size: 14.5px; line-height: 1.8;"><span${dmAttrs(THEME.dm.accent)} style="font-size: 20px; color: ${THEME.accent}; font-weight: 700; line-height: 1; margin-right: 4px;">“</span>${qHtml}</blockquote>`
      );
      continue;
    }

    // GFM Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headerLine = lines[i];
      i += 2;
      const rowLines = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rowLines.push(lines[i]);
        i += 1;
      }
      pushBlock(renderTable(headerLine, rowLines, ctx));
      continue;
    }

    // Unordered list (wrapped in warm card, or inside lead summary card)
    if (/^[-*+]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, '').replace(/^•\s*/, ''));
        i += 1;
      }
      if (inLeadSummary) {
        leadSummaryHasItems = true;
        for (const item of items) {
          leadSummaryBlocks.push(
            `<p${dmAttrs(THEME.dm.inkBody, 'transparent')} style="margin: 0 0 8px; font-size: 14px; line-height: 1.75;"><span${dmAttrs(THEME.dm.accent)} style="color: ${THEME.accent}; font-weight: 700; margin-right: 6px;">•</span>${renderInline(item, ctx, { highlightBold: false })}</p>`
          );
        }
        continue;
      }
      const itemHtml = items
        .map((item, idx) => {
          const mb = idx === items.length - 1 ? '0' : '10px';
          return `<p${dmAttrs(THEME.dm.inkBody, 'transparent')} style="margin: 0 0 ${mb};"><span${dmAttrs(THEME.dm.accent)} style="color: ${THEME.accent}; font-weight: 700; margin-right: 6px;">•</span>${renderInline(item, ctx, { highlightBold: false })}</p>`;
        })
        .join('');
      pushBlock(
        `<section${dmAttrs(THEME.dm.inkBody, THEME.dm.surfaceWarm)} style="margin: 0 0 18px; padding: 14px 16px; background-color: ${THEME.surfaceWarm}; border-radius: 8px;">${itemHtml}</section>`
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      const itemHtml = items
        .map((item, idx) => {
          const num = `${idx + 1}. `;
          return `<p${dmAttrs(THEME.dm.inkBody, 'transparent')} style="margin: 0 0 10px;"><strong${dmAttrs(THEME.dm.accent)} style="color: ${THEME.accent};">${num}</strong>${renderInline(item, ctx, { highlightBold: false })}</p>`;
        })
        .join('');
      pushBlock(`<section style="margin: 0 0 16px;">${itemHtml}</section>`);
      continue;
    }

    // Paragraph (join contiguous plain lines)
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,3}\s+|>\s?|```|[-*+]\s+|\d+\.\s+|!\[|-{3,}|\*{3,})/.test(lines[i].trim()) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    const paraText = paraLines.join(' ');
    if (inLeadSummary) {
      if (READING_META_LINE_RE.test(paraText) && !leadSummaryHasItems) {
        leadSummaryMeta = paraText;
        continue;
      }
      if (leadSummaryHasItems) {
        flushLeadSummary();
      } else {
        leadSummaryBlocks.push(
          `<p${dmAttrs(THEME.dm.inkBody, 'transparent')} style="margin: 0 0 8px; font-size: 14px; line-height: 1.75;">${renderInline(paraText, ctx, { highlightBold: false })}</p>`
        );
        continue;
      }
    }
    if (inClosing) {
      pushBlock(
        `<p${dmAttrs(THEME.dm.inkBody, 'transparent')} style="margin: 0 0 10px; font-size: 14.5px; color: ${THEME.inkClosing};">${renderInline(paraText, ctx, { highlightBold: false })}</p>`
      );
    } else {
      pushBlock(
        `<p${dmAttrs(THEME.dm.inkBody, 'transparent')} style="margin: 0 0 18px;">${renderInline(paraText, ctx, { highlightBold: true })}</p>`
      );
    }
  }

  if (inLeadSummary) flushLeadSummary();

  // If article has no explicit ## 1 分钟速览, still prepend a sleek reading-time meta bar
  if (includeReadingMeta && !ctx.hasLeadSummary) {
    blocks.unshift(
      `<section${dmAttrs(THEME.dm.inkMeta, THEME.dm.surfaceWarm)} style="display: inline-block; margin: 0 0 18px; padding: 4px 10px; background-color: ${THEME.surfaceWarm}; border: 1px solid ${THEME.borderWarm}; border-radius: 4px; font-family: ${THEME.fontMono}; font-size: 11.5px; color: ${THEME.inkMeta};">${escapeHtml(readingStats.readingLabel)}</section>`
    );
  }

  // Wrap closing card if present
  if (closingBlocks.length > 0) {
    const label = escapeHtml(ctx.closingTitle || '写在最后');
    const lastIdx = closingBlocks.length - 1;
    closingBlocks[lastIdx] = closingBlocks[lastIdx].replace('margin: 0 0 10px;', 'margin: 0;');
    blocks.push(
      `<section${dmAttrs(THEME.dm.inkBody, THEME.dm.surfaceWarm)} style="background-color: ${THEME.surfaceWarm}; border: 1px solid ${THEME.borderWarm}; border-radius: 8px; padding: 16px 18px; margin-top: 24px;"><p${dmAttrs(THEME.dm.accent, 'transparent')} style="margin: 0 0 8px; font-size: 12.5px; font-weight: 700; color: ${THEME.accent}; letter-spacing: 1.5px;">${label}</p>${closingBlocks.join('\n')}</section>`
    );
  }

  // Footnotes section for external links
  if (ctx.footnotes.length > 0) {
    const items = ctx.footnotes
      .map(
        (f, idx) =>
          `<p${dmAttrs(THEME.dm.inkMuted, 'transparent')} style="margin: 0 0 6px; font-size: 12.5px; color: ${THEME.inkMuted}; word-break: break-all;">[${idx + 1}] ${escapeHtml(f.label)}：${escapeHtml(f.url)}</p>`
      )
      .join('');
    blocks.push(
      `<section style="margin-top: 24px; padding-top: 14px; border-top: 1px solid ${THEME.borderWarm};"><p${dmAttrs(THEME.dm.accent, 'transparent')} style="margin: 0 0 8px; font-size: 12.5px; font-weight: 700; color: ${THEME.accent}; letter-spacing: 1px;">参考链接</p>${items}</section>`
    );
  }

  // Optional header block (off by default for WeChat drafts, on for preview)
  if (includeHeader && extractedTitle) {
    const author = meta.author || '华东野老';
    const dateLine = meta.date ? `${meta.date}` : '';
    const headerBlock = `<section style="margin: 0 0 22px; padding-bottom: 14px; border-bottom: 1px solid ${THEME.borderWarm};"><p${dmAttrs(THEME.dm.accent, 'transparent')} style="margin: 0 0 8px; font-size: 11.5px; color: ${THEME.accent}; letter-spacing: 2px; font-weight: 700;">${escapeHtml(author)} · ${escapeHtml(THEME.eyebrow)}</p><h1${dmAttrs(THEME.dm.inkStrong, 'transparent')} style="font-size: 20px; font-weight: 700; color: ${THEME.inkStrong}; line-height: 1.45; margin: 0 0 10px;">${escapeHtml(extractedTitle)}</h1>${dateLine ? `<p${dmAttrs(THEME.dm.inkMeta, 'transparent')} style="margin: 0; font-size: 12px; color: ${THEME.inkMeta};">${escapeHtml(dateLine)}</p>` : ''}</section>`;
    blocks.unshift(headerBlock);
  }

  // Root section intentionally omits background-color so WeChat natively switches light (#fff) / dark (#191919) canvas
  const html = `<section${dmAttrs(THEME.dm.inkBody, 'transparent')} style="font-family: ${THEME.fontSans}; color: ${THEME.inkBody}; font-size: 15.5px; line-height: 1.9; letter-spacing: 0.6px; word-break: break-word; padding: 6px 4px;">\n${blocks.join('\n')}\n</section>\n`;

  return {
    meta: {
      title: extractedTitle,
      author: meta.author || '华东野老',
      date: meta.date || '',
      digest: meta.digest || '',
      theme: THEME.name,
      themeLabel: THEME.label,
      wordCount: readingStats.wordCount,
      roundedWordCount: readingStats.roundedWordCount,
      readingMinutes: readingStats.readingMinutes,
      readingLabel: readingStats.readingLabel,
    },
    images: ctx.images,
    html,
  };
}

// CLI execution
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: {
      output: { type: 'string', short: 'o' },
      theme: { type: 'string', short: 't', default: 'cinnabar' },
      'image-map': { type: 'string' },
      'include-header': { type: 'boolean' },
      'no-reading-meta': { type: 'boolean' },
      json: { type: 'boolean' },
    },
    allowPositionals: true,
  });

  const inputPath = positionals[0];
  if (!inputPath) {
    console.error(
      '用法: node md2wx.mjs <input.md> [-o output.html] [--theme cinnabar|olive] [--image-map map.json] [--include-header] [--no-reading-meta] [--json]'
    );
    process.exit(1);
  }

  const markdown = fs.readFileSync(path.resolve(inputPath), 'utf8');
  let imageMap = {};
  if (values['image-map']) {
    imageMap = JSON.parse(fs.readFileSync(path.resolve(values['image-map']), 'utf8'));
  }

  const result = convertMarkdownToWeChatHtml(markdown, {
    imageMap,
    includeHeader: Boolean(values['include-header']),
    includeReadingMeta: !values['no-reading-meta'],
    theme: values.theme,
  });

  if (values.output) {
    fs.writeFileSync(path.resolve(values.output), result.html, 'utf8');
  }

  if (values.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!values.output) {
    process.stdout.write(result.html);
  } else {
    console.log(
      `已生成${result.meta.themeLabel}微信 HTML（含暗黑模式适配）: ${path.resolve(values.output)} (标题: ${result.meta.title || '-'}, 图片数: ${result.images.length})`
    );
  }
}
