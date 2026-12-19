import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_API_BASE, DEFAULT_TIMEOUT_MS, getDefaultTokenCachePath } from './config.js';

const TOKEN_REFRESH_BUFFER_SEC = 300; // 提前 5 分钟刷新，与 wewrite 保持一致
const AUTH_RETRY_ERRCODES = new Set([40001, 40014, 42001]);

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wma': 'audio/x-ms-wma',
  '.wav': 'audio/wav',
  '.amr': 'audio/amr',
  '.mp4': 'video/mp4',
};

export function guessMimeType(filePath) {
  const ext = path.extname(String(filePath)).toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

export const WECHAT_ERRCODE_HINTS = {
  '-1': '微信系统繁忙，请稍后重试',
  40001: 'access_token 无效或 AppSecret 错误，请检查凭证或使用 --force-refresh 刷新',
  40004: '不合法的媒体文件类型',
  40005: '不合法的文件类型（图片支持 jpg/jpeg/png/gif/bmp）',
  40006: '文件大小超出微信限制（图片建议 ≤ 10MB，封面 thumb ≤ 64KB）',
  40007: '不合法的 media_id，请确认是否使用永久素材接口上传获取的 media_id',
  40013: '不合法的 AppID，请检查 WECHAT_APPID 配置',
  40014: '不合法的 access_token，请刷新后重试',
  40059: '不合法的 msg_id，请确认群发消息 ID 是否正确',
  40125: '不合法的 AppSecret，请检查 WECHAT_SECRET 配置',
  40164: '当前出口 IP 不在微信公众号后台 IP 白名单中，请在「设置与开发 -> 基本配置」中添加当前公网 IP',
  42001: 'access_token 已超时，请刷新后重试',
  43004: '需要接收者关注公众号后才能预览或接收消息',
  45003: '标题字数超过微信限制（图文标题 ≤ 64 字节 / 32 字）',
  45004: '摘要字数超过微信限制（≤ 120 字节）',
  45008: '图文消息内容超过限制（正文需小于 2 万字符）',
  45009: '接口调用超过每日限额',
  45028: '没有可用的群发配额（订阅号每日 1 次 / 服务号每月 4 次）',
  45065: '相同的 clientmsgid 已存在（24 小时内防重拦截）',
  45166: '草稿正文内容不合法（如包含外部未上传图片链接或非法标签）',
  48001: 'API 功能未授权。请确认公众号具备对应接口权限（可在微信后台「设置与开发 -> 接口权限」中查看）',
};

export class WeChatApiError extends Error {
  constructor({ errcode, errmsg, endpoint, response }) {
    const hint = WECHAT_ERRCODE_HINTS[errcode];
    const baseMsg = `微信接口错误 [${endpoint}] errcode=${errcode}, errmsg=${errmsg || 'unknown error'}`;
    super(hint ? `${baseMsg}\n提示: ${hint}` : baseMsg);
    this.name = 'WeChatApiError';
    this.errcode = errcode;
    this.errmsg = errmsg;
    this.endpoint = endpoint;
    this.hint = hint || null;
    this.response = response;
  }
}

export class WeChatClient {
  constructor(options = {}) {
    this.appid = options.appid || '';
    this.secret = options.secret || '';
    this.accessToken = options.accessToken || '';
    this.stableToken = Boolean(options.stableToken);
    this.apiBase = (options.apiBase || DEFAULT_API_BASE).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
    this.tokenCachePath = options.tokenCachePath || getDefaultTokenCachePath();
    this.noCache = Boolean(options.noCache);
    this.fetchImpl = options.fetchImpl || globalThis.fetch;

    if (typeof this.fetchImpl !== 'function') {
      throw new Error('当前 Node.js 环境不支持 fetch，请使用 Node.js >= 18');
    }
  }

  _cacheKey() {
    const mode = this.stableToken ? 'stable' : 'standard';
    return crypto
      .createHash('sha256')
      .update(`${this.appid}|${this.apiBase}|${mode}`)
      .digest('hex')
      .slice(0, 24);
  }

  _readCache() {
    if (this.noCache || !this.tokenCachePath) return null;
    try {
      if (!fs.existsSync(this.tokenCachePath)) return null;
      const store = JSON.parse(fs.readFileSync(this.tokenCachePath, 'utf8'));
      const entry = store?.[this._cacheKey()];
      if (!entry || !entry.access_token || !entry.expires_at) return null;
      return entry;
    } catch {
      return null;
    }
  }

  _writeCache(entry) {
    if (this.noCache || !this.tokenCachePath) return;
    try {
      const dir = path.dirname(this.tokenCachePath);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      let store = {};
      if (fs.existsSync(this.tokenCachePath)) {
        try {
          store = JSON.parse(fs.readFileSync(this.tokenCachePath, 'utf8')) || {};
        } catch {
          store = {};
        }
      }
      store[this._cacheKey()] = entry;
      fs.writeFileSync(this.tokenCachePath, `${JSON.stringify(store, null, 2)}\n`, {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // 缓存写入失败不阻断主流程
    }
  }

  async _fetchJson(url, init, endpoint) {
    let response;
    try {
      response = await this.fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new Error(`请求微信接口超时 (${this.timeoutMs}ms): ${endpoint}`);
      }
      throw new Error(`请求微信接口失败 (${endpoint}): ${err.message}`);
    }

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(
        `微信接口返回非 JSON 数据 (${endpoint}, HTTP ${response.status}): ${text.slice(0, 300)}`
      );
    }

    if (!response.ok && typeof data?.errcode !== 'number') {
      throw new Error(`微信接口 HTTP 错误 (${endpoint}): status=${response.status}`);
    }

    return data;
  }

  /**
   * 获取有效 access_token（默认带本地缓存，过期前 5 分钟自动刷新）。
   */
  async getAccessToken({ forceRefresh = false } = {}) {
    if (this.accessToken) {
      return {
        access_token: this.accessToken,
        expires_in: null,
        expires_at: null,
        source: 'direct',
      };
    }

    if (!this.appid || !this.secret) {
      throw new Error(
        '缺少微信公众号凭证。请通过 --appid / --secret、环境变量 (WECHAT_APPID / WECHAT_SECRET) 或 config.json 配置，或直接传入 --access-token。'
      );
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (!forceRefresh) {
      const cached = this._readCache();
      if (cached && nowSec < cached.expires_at) {
        return {
          access_token: cached.access_token,
          expires_in: Math.max(0, cached.raw_expires_at - nowSec),
          expires_at: cached.raw_expires_at,
          source: 'cache',
        };
      }
    }

    let data;
    let endpoint;
    if (this.stableToken) {
      endpoint = '/cgi-bin/stable_token';
      const url = `${this.apiBase}${endpoint}`;
      data = await this._fetchJson(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify({
            grant_type: 'client_credential',
            appid: this.appid,
            secret: this.secret,
            force_refresh: Boolean(forceRefresh),
          }),
        },
        endpoint
      );
    } else {
      endpoint = '/cgi-bin/token';
      const url = new URL(`${this.apiBase}${endpoint}`);
      url.searchParams.set('grant_type', 'client_credential');
      url.searchParams.set('appid', this.appid);
      url.searchParams.set('secret', this.secret);
      data = await this._fetchJson(url.toString(), { method: 'GET' }, endpoint);
    }

    if (!data?.access_token) {
      throw new WeChatApiError({
        errcode: data?.errcode ?? 'unknown',
        errmsg: data?.errmsg ?? 'missing access_token',
        endpoint,
        response: data,
      });
    }

    const expiresIn = Number(data.expires_in) || 7200;
    const rawExpiresAt = nowSec + expiresIn;
    const safeExpiresAt = nowSec + Math.max(0, expiresIn - TOKEN_REFRESH_BUFFER_SEC);

    this._writeCache({
      access_token: data.access_token,
      expires_at: safeExpiresAt,
      raw_expires_at: rawExpiresAt,
      updated_at: nowSec,
    });

    return {
      access_token: data.access_token,
      expires_in: expiresIn,
      expires_at: rawExpiresAt,
      source: 'remote',
    };
  }

  async _requestWithAuth(endpoint, buildRequest, { retryOnAuthError = true } = {}) {
    const tokenInfo = await this.getAccessToken();
    const { url, init } = buildRequest(tokenInfo.access_token);
    const data = await this._fetchJson(url, init, endpoint);

    if (typeof data?.errcode === 'number' && data.errcode !== 0) {
      if (retryOnAuthError && !this.accessToken && AUTH_RETRY_ERRCODES.has(data.errcode)) {
        await this.getAccessToken({ forceRefresh: true });
        return this._requestWithAuth(endpoint, buildRequest, { retryOnAuthError: false });
      }

      throw new WeChatApiError({
        errcode: data.errcode,
        errmsg: data.errmsg,
        endpoint,
        response: data,
      });
    }

    return data;
  }

  /**
   * 向微信公众号 GET 接口发送带 access_token 的请求。
   */
  async get(endpoint, queryParams = {}, options = {}) {
    return this._requestWithAuth(
      endpoint,
      (token) => {
        const url = new URL(`${this.apiBase}${endpoint}`);
        url.searchParams.set('access_token', token);
        for (const [k, v] of Object.entries(queryParams)) {
          if (v !== undefined && v !== null && v !== '') {
            url.searchParams.set(k, String(v));
          }
        }
        return { url: url.toString(), init: { method: 'GET' } };
      },
      options
    );
  }

  /**
   * 向微信公众号 POST 接口发送 UTF-8 JSON 请求。
   * 当 errcode 为 40001 / 40014 / 42001 且非手动传入 access_token 时，自动强制刷新 token 并重试一次。
   */
  async post(endpoint, body = {}, options = {}) {
    return this._requestWithAuth(
      endpoint,
      (token) => {
        const url = new URL(`${this.apiBase}${endpoint}`);
        url.searchParams.set('access_token', token);
        // JSON.stringify 在 Node 中天然保留 UTF-8 中文（不做 \uXXXX 转义），符合微信接口要求
        return {
          url: url.toString(),
          init: {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify(body),
          },
        };
      },
      options
    );
  }

  /**
   * 向微信公众号上传 multipart/form-data 文件（用于正文图片、永久素材等接口）。
   */
  async upload(
    endpoint,
    { filePath, fieldName = 'media', queryParams = {}, extraFields = {} } = {},
    options = {}
  ) {
    const resolvedPath = path.resolve(String(filePath));
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`上传文件不存在: ${resolvedPath}`);
    }
    const stat = fs.statSync(resolvedPath);
    if (!stat.isFile()) {
      throw new Error(`上传路径不是文件: ${resolvedPath}`);
    }

    const fileBuffer = fs.readFileSync(resolvedPath);
    const filename = path.basename(resolvedPath);
    const mimeType = guessMimeType(resolvedPath);

    return this._requestWithAuth(
      endpoint,
      (token) => {
        const url = new URL(`${this.apiBase}${endpoint}`);
        url.searchParams.set('access_token', token);
        for (const [k, v] of Object.entries(queryParams)) {
          if (v !== undefined && v !== null && v !== '') {
            url.searchParams.set(k, String(v));
          }
        }

        const form = new FormData();
        form.append(fieldName, new Blob([fileBuffer], { type: mimeType }), filename);
        for (const [k, v] of Object.entries(extraFields)) {
          if (v !== undefined && v !== null) {
            form.append(k, String(v));
          }
        }

        return {
          url: url.toString(),
          init: {
            method: 'POST',
            body: form,
          },
        };
      },
      options
    );
  }
}
