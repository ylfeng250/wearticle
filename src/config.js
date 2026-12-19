import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_API_BASE = 'https://api.weixin.qq.com';
export const DEFAULT_TIMEOUT_MS = 30_000;

export function getDefaultTokenCachePath() {
  return path.join(os.homedir(), '.cache', 'wearticle', 'token-cache.json');
}

export function getDefaultConfigPaths(cwd = process.cwd()) {
  return [
    path.join(cwd, 'config.json'),
    path.join(os.homedir(), '.config', 'wearticle', 'config.json'),
  ];
}

/**
 * Parse a simple .env file into a key-value map.
 * Supports KEY=VALUE, single/double quotes, and # comments.
 */
export function parseDotEnv(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;

    let key = line.slice(0, eqIndex).trim();
    if (key.startsWith('export ')) {
      key = key.slice(7).trim();
    }
    if (!key) continue;

    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function loadDotEnv(cwd) {
  const envPath = path.join(cwd, '.env');
  if (!fs.existsSync(envPath)) return {};
  try {
    return parseDotEnv(fs.readFileSync(envPath, 'utf8'));
  } catch {
    return {};
  }
}

function loadConfigFile(explicitPath, cwd) {
  if (explicitPath) {
    const resolved = path.resolve(cwd, explicitPath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`配置文件不存在: ${resolved}`);
    }
    const raw = fs.readFileSync(resolved, 'utf8');
    try {
      return { data: JSON.parse(raw), path: resolved };
    } catch (err) {
      throw new Error(`配置文件 JSON 解析失败 (${resolved}): ${err.message}`);
    }
  }

  for (const candidate of getDefaultConfigPaths(cwd)) {
    if (fs.existsSync(candidate)) {
      const raw = fs.readFileSync(candidate, 'utf8');
      try {
        return { data: JSON.parse(raw), path: candidate };
      } catch (err) {
        throw new Error(`配置文件 JSON 解析失败 (${candidate}): ${err.message}`);
      }
    }
  }

  return { data: {}, path: null };
}

function parseBoolean(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
    if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  }
  return fallback;
}

function parsePositiveInt(value, fallback, label) {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new Error(`${label} 必须是正整数，当前值: ${value}`);
  }
  return num;
}

/**
 * Resolve runtime configuration with precedence:
 *   CLI flags > process.env > .env > config.json > defaults
 */
export function resolveConfig(cliOptions = {}, env = process.env, cwd = process.cwd()) {
  const dotEnv = loadDotEnv(cwd);
  const mergedEnv = { ...dotEnv, ...env };

  const explicitConfigPath = cliOptions.config || mergedEnv.WEARTICLE_CONFIG || null;
  const { data: fileCfg, path: configPath } = loadConfigFile(explicitConfigPath, cwd);
  const wechatSection = fileCfg && typeof fileCfg.wechat === 'object' ? fileCfg.wechat : {};

  const appid =
    cliOptions.appid ||
    mergedEnv.WECHAT_APPID ||
    fileCfg.appid ||
    wechatSection.appid ||
    '';

  const secret =
    cliOptions.secret ||
    mergedEnv.WECHAT_SECRET ||
    fileCfg.secret ||
    wechatSection.secret ||
    '';

  const accessToken =
    cliOptions.accessToken ||
    mergedEnv.WECHAT_ACCESS_TOKEN ||
    fileCfg.accessToken ||
    '';

  const stableToken =
    cliOptions.stableToken !== undefined
      ? Boolean(cliOptions.stableToken)
      : parseBoolean(
          mergedEnv.WECHAT_STABLE_TOKEN,
          parseBoolean(fileCfg.stableToken ?? wechatSection.stableToken, false)
        );

  const apiBase = (
    cliOptions.apiBase ||
    mergedEnv.WECHAT_API_BASE ||
    fileCfg.apiBase ||
    DEFAULT_API_BASE
  ).replace(/\/+$/, '');

  const timeoutMs = parsePositiveInt(
    cliOptions.timeout ?? mergedEnv.WECHAT_TIMEOUT_MS ?? fileCfg.timeoutMs,
    DEFAULT_TIMEOUT_MS,
    'timeout'
  );

  const tokenCachePath =
    cliOptions.tokenCachePath ||
    mergedEnv.WECHAT_TOKEN_CACHE ||
    fileCfg.tokenCachePath ||
    getDefaultTokenCachePath();

  const noCache =
    cliOptions.noCache !== undefined
      ? Boolean(cliOptions.noCache)
      : parseBoolean(mergedEnv.WECHAT_NO_CACHE, false);

  return {
    appid: String(appid).trim(),
    secret: String(secret).trim(),
    accessToken: String(accessToken).trim(),
    stableToken,
    apiBase,
    timeoutMs,
    tokenCachePath,
    noCache,
    configPath,
  };
}
