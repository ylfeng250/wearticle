import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ENDPOINTS } from '../src/api.js';
import { runCli } from '../src/cli.js';
import { WeChatClient } from '../src/client.js';
import { resolveConfig } from '../src/config.js';

function createBufferStream() {
  let buf = '';
  return {
    write(chunk) {
      buf += String(chunk);
    },
    toString() {
      return buf;
    },
  };
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wearticle-test-'));
}

function createMockFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const parsedUrl = new URL(url);
    const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
    const bodyText = !isFormData && init.body ? String(init.body) : null;
    const call = {
      url: parsedUrl.toString(),
      pathname: parsedUrl.pathname,
      searchParams: Object.fromEntries(parsedUrl.searchParams.entries()),
      method: init.method || 'GET',
      headers: init.headers || {},
      isFormData,
      formData: isFormData ? init.body : null,
      bodyText,
      body: bodyText ? JSON.parse(bodyText) : null,
    };
    calls.push(call);
    const res = await handler(call, calls.length);
    const status = res.status ?? 200;
    const payload = res.body ?? res;
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => (typeof payload === 'string' ? payload : JSON.stringify(payload)),
    };
  };
  return { fetchImpl, calls };
}

test('config resolution precedence: CLI > env > .env > config.json', () => {
  const dir = makeTempDir();
  fs.writeFileSync(
    path.join(dir, 'config.json'),
    JSON.stringify({ appid: 'cfg_app', secret: 'cfg_sec', timeoutMs: 12000 })
  );
  fs.writeFileSync(path.join(dir, '.env'), 'WECHAT_APPID=dotenv_app\nWECHAT_SECRET=dotenv_sec\n');

  const fromDotEnv = resolveConfig({}, {}, dir);
  assert.equal(fromDotEnv.appid, 'dotenv_app');
  assert.equal(fromDotEnv.secret, 'dotenv_sec');
  assert.equal(fromDotEnv.timeoutMs, 12000);

  const fromEnv = resolveConfig({}, { WECHAT_APPID: 'env_app' }, dir);
  assert.equal(fromEnv.appid, 'env_app');
  assert.equal(fromEnv.secret, 'dotenv_sec');

  const fromCli = resolveConfig(
    { appid: 'cli_app', stableToken: true },
    { WECHAT_APPID: 'env_app' },
    dir
  );
  assert.equal(fromCli.appid, 'cli_app');
  assert.equal(fromCli.stableToken, true);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('WeChatClient caches access_token on disk and auto-retries once on errcode 40001', async () => {
  const dir = makeTempDir();
  const cachePath = path.join(dir, 'cache.json');
  let tokenCounter = 0;
  let postCounter = 0;

  const { fetchImpl, calls } = createMockFetch((call) => {
    if (call.pathname === '/cgi-bin/token') {
      tokenCounter += 1;
      return { access_token: `tok_${tokenCounter}`, expires_in: 7200 };
    }
    if (call.pathname === ENDPOINTS.MASS_GET) {
      postCounter += 1;
      if (postCounter === 1) {
        return { errcode: 40001, errmsg: 'invalid credential' };
      }
      return { msg_id: '34182', msg_status: 'SEND_SUCCESS' };
    }
    throw new Error(`unexpected path: ${call.pathname}`);
  });

  const client = new WeChatClient({
    appid: 'wx123',
    secret: 'sec456',
    tokenCachePath: cachePath,
    fetchImpl,
  });

  const t1 = await client.getAccessToken();
  assert.equal(t1.access_token, 'tok_1');
  assert.equal(t1.source, 'remote');

  const t2 = await client.getAccessToken();
  assert.equal(t2.access_token, 'tok_1');
  assert.equal(t2.source, 'cache');
  assert.equal(tokenCounter, 1);

  const result = await client.post(ENDPOINTS.MASS_GET, { msg_id: '34182' });
  assert.equal(result.msg_status, 'SEND_SUCCESS');
  assert.equal(tokenCounter, 2);
  assert.equal(calls.at(-1).searchParams.access_token, 'tok_2');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('WeChatClient supports /cgi-bin/stable_token', async () => {
  const { fetchImpl, calls } = createMockFetch((call) => {
    assert.equal(call.pathname, '/cgi-bin/stable_token');
    assert.equal(call.method, 'POST');
    assert.deepEqual(call.body, {
      grant_type: 'client_credential',
      appid: 'wx_s',
      secret: 'sec_s',
      force_refresh: true,
    });
    return { access_token: 'stable_tok', expires_in: 7200 };
  });

  const client = new WeChatClient({
    appid: 'wx_s',
    secret: 'sec_s',
    stableToken: true,
    noCache: true,
    fetchImpl,
  });

  const info = await client.getAccessToken({ forceRefresh: true });
  assert.equal(info.access_token, 'stable_tok');
  assert.equal(calls.length, 1);
});

test('media CLI commands upload images, add/list/delete permanent materials', async () => {
  const dir = makeTempDir();
  const imgFile = path.join(dir, 'sample.png');
  fs.writeFileSync(imgFile, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  const { fetchImpl, calls } = createMockFetch((call) => {
    switch (call.pathname) {
      case ENDPOINTS.MEDIA_UPLOADIMG:
        return { url: 'http://mmbiz.qpic.cn/mmbiz_png/demo/0' };
      case ENDPOINTS.MATERIAL_ADD:
        return { media_id: 'perm_img_001', url: 'http://mmbiz.qpic.cn/mmbiz_png/cover/0' };
      case ENDPOINTS.MATERIAL_BATCHGET:
        return {
          total_count: 1,
          item_count: 1,
          item: [{ media_id: 'perm_img_001', name: 'sample.png', update_time: 1700000000 }],
        };
      case ENDPOINTS.MATERIAL_DELETE:
        return { errcode: 0, errmsg: 'ok' };
      default:
        throw new Error(`unexpected path: ${call.pathname}`);
    }
  });

  const baseArgs = ['--access-token', 'direct_tok'];

  // 1. media upload-img
  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(['media', 'upload-img', imgFile, ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(code, 0, stderr.toString());
    assert.match(stdout.toString(), /mmbiz\.qpic\.cn/);
    assert.equal(calls.at(-1).isFormData, true);
    const uploaded = calls.at(-1).formData.get('media');
    assert.equal(uploaded.name, 'sample.png');
    assert.equal(uploaded.type, 'image/png');
  }

  // 2. media add-material (alias upload-thumb)
  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(['media', 'upload-thumb', imgFile, ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(code, 0, stderr.toString());
    assert.match(stdout.toString(), /perm_img_001/);
    assert.equal(calls.at(-1).searchParams.type, 'image');
    assert.equal(calls.at(-1).isFormData, true);
  }

  // 3. media list
  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(['media', 'list', '--type', 'image', '--count', '5', ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(code, 0, stderr.toString());
    assert.match(stdout.toString(), /perm_img_001/);
    assert.deepEqual(calls.at(-1).body, { type: 'image', offset: 0, count: 5 });
  }

  // 4. media delete safety + execution
  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const blocked = await runCli(['media', 'delete', 'perm_img_001', ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(blocked, 2);

    const ok = await runCli(['media', 'delete', 'perm_img_001', '--yes', ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(ok, 0, stderr.toString());
    assert.deepEqual(calls.at(-1).body, { media_id: 'perm_img_001' });
  }

  fs.rmSync(dir, { recursive: true, force: true });
});

test('all 6 draft CLI commands work end-to-end (including auto-cover upload & newspic)', async () => {
  const dir = makeTempDir();
  const coverFile = path.join(dir, 'cover.jpg');
  const htmlFile = path.join(dir, 'article.html');
  fs.writeFileSync(coverFile, Buffer.from([0xff, 0xd8, 0xff]));
  fs.writeFileSync(htmlFile, '<p>中文正文测试</p>', 'utf8');

  let uploadSeq = 0;
  const { fetchImpl, calls } = createMockFetch((call) => {
    switch (call.pathname) {
      case ENDPOINTS.MATERIAL_ADD:
        uploadSeq += 1;
        return { media_id: `uploaded_thumb_${uploadSeq}` };
      case ENDPOINTS.DRAFT_ADD:
        return { media_id: 'draft_001' };
      case ENDPOINTS.DRAFT_GET:
        return {
          news_item: [
            { title: '测试标题', author: '小明', digest: '摘要', content: '<p>中文正文测试</p>', thumb_media_id: 'uploaded_thumb_1' },
          ],
        };
      case ENDPOINTS.DRAFT_BATCHGET:
        return {
          total_count: 1,
          item_count: 1,
          item: [{ media_id: 'draft_001', update_time: 1700000000, content: { news_item: [{ title: '测试标题' }] } }],
        };
      case ENDPOINTS.DRAFT_COUNT:
        return { total_count: 3 };
      case ENDPOINTS.DRAFT_UPDATE:
        return { errcode: 0, errmsg: 'ok' };
      case ENDPOINTS.DRAFT_DELETE:
        return { errcode: 0, errmsg: 'ok' };
      default:
        throw new Error(`unexpected path: ${call.pathname}`);
    }
  });

  const baseArgs = ['--access-token', 'direct_tok'];

  // 1. draft add (news with --cover auto-upload & --content-file)
  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(
      [
        'draft',
        'add',
        '--title',
        '测试标题',
        '--author',
        '小明',
        '--digest',
        '摘要',
        '--content-file',
        htmlFile,
        '--cover',
        coverFile,
        ...baseArgs,
      ],
      { stdout, stderr, fetchImpl, env: {} }
    );
    assert.equal(code, 0, stderr.toString());
    assert.match(stdout.toString(), /draft_001/);
    assert.ok(calls.at(-1).bodyText.includes('中文正文测试'));
    assert.deepEqual(calls.at(-1).body, {
      articles: [
        {
          article_type: 'news',
          title: '测试标题',
          author: '小明',
          digest: '摘要',
          content: '<p>中文正文测试</p>',
          thumb_media_id: 'uploaded_thumb_1',
          show_cover_pic: 0,
        },
      ],
    });
  }

  // 1b. draft add (newspic with --images auto-upload)
  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(
      [
        'draft',
        'add',
        '--article-type',
        'newspic',
        '--title',
        '小绿书测试',
        '--content',
        '配文内容',
        '--images',
        `${coverFile},${coverFile}`,
        '--open-comment',
        ...baseArgs,
      ],
      { stdout, stderr, fetchImpl, env: {} }
    );
    assert.equal(code, 0, stderr.toString());
    assert.deepEqual(calls.at(-1).body, {
      articles: [
        {
          article_type: 'newspic',
          title: '小绿书测试',
          content: '配文内容',
          image_info: {
            image_list: [
              { image_media_id: 'uploaded_thumb_2' },
              { image_media_id: 'uploaded_thumb_3' },
            ],
          },
          need_open_comment: 1,
        },
      ],
    });
  }

  // 2. draft get
  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(['draft', 'get', 'draft_001', ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(code, 0, stderr.toString());
    assert.match(stdout.toString(), /测试标题/);
    assert.deepEqual(calls.at(-1).body, { media_id: 'draft_001' });
  }

  // 3. draft list
  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(['draft', 'list', '--count', '5', '--no-content', ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(code, 0, stderr.toString());
    assert.deepEqual(calls.at(-1).body, { offset: 0, count: 5, no_content: 1 });
  }

  // 4. draft count
  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(['draft', 'count', ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(code, 0, stderr.toString());
    assert.match(stdout.toString(), /3/);
    assert.equal(calls.at(-1).method, 'GET');
  }

  // 5. draft update
  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(
      [
        'draft',
        'update',
        'draft_001',
        '--index',
        '0',
        '--title',
        '新标题',
        '--content',
        '<p>新正文</p>',
        '--thumb-media-id',
        'uploaded_thumb_1',
        ...baseArgs,
      ],
      { stdout, stderr, fetchImpl, env: {} }
    );
    assert.equal(code, 0, stderr.toString());
    assert.deepEqual(calls.at(-1).body, {
      media_id: 'draft_001',
      index: 0,
      articles: {
        article_type: 'news',
        title: '新标题',
        author: '',
        digest: '',
        content: '<p>新正文</p>',
        thumb_media_id: 'uploaded_thumb_1',
        show_cover_pic: 0,
      },
    });
  }

  // 6. draft delete safety + execution
  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const blocked = await runCli(['draft', 'delete', 'draft_001', ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(blocked, 2);

    const ok = await runCli(['draft', 'delete', 'draft_001', '--yes', ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(ok, 0, stderr.toString());
    assert.deepEqual(calls.at(-1).body, { media_id: 'draft_001' });
  }

  fs.rmSync(dir, { recursive: true, force: true });
});

test('all 4 mass CLI commands work end-to-end and preserve UTF-8 Chinese', async () => {
  const { fetchImpl, calls } = createMockFetch((call) => {
    switch (call.pathname) {
      case ENDPOINTS.MASS_SENDALL:
        return {
          errcode: 0,
          errmsg: 'send job submission success',
          msg_id: 34182,
          msg_data_id: 206227730,
        };
      case ENDPOINTS.MASS_PREVIEW:
        return { errcode: 0, errmsg: 'preview success', msg_id: 34183 };
      case ENDPOINTS.MASS_GET:
        return { msg_id: '34182', msg_status: 'SEND_SUCCESS' };
      case ENDPOINTS.MASS_DELETE:
        return { errcode: 0, errmsg: 'ok' };
      default:
        throw new Error(`unexpected path: ${call.pathname}`);
    }
  });

  const baseArgs = ['--access-token', 'direct_tok'];

  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(
      [
        'mass',
        'sendall',
        '--tag-id',
        '2',
        '--type',
        'mpnews',
        '--media-id',
        'news_id_1',
        '--send-ignore-reprint',
        '1',
        '--clientmsgid',
        'cid_001',
        ...baseArgs,
      ],
      { stdout, stderr, fetchImpl, env: {} }
    );
    assert.equal(code, 0, stderr.toString());
    assert.match(stdout.toString(), /34182/);
    assert.deepEqual(calls.at(-1).body, {
      filter: { is_to_all: false, tag_id: 2 },
      mpnews: { media_id: 'news_id_1' },
      msgtype: 'mpnews',
      send_ignore_reprint: 1,
      clientmsgid: 'cid_001',
    });
  }

  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(
      [
        'mass',
        'preview',
        '--towxname',
        'my_wx',
        '--type',
        'text',
        '--content',
        '你好公众号',
        ...baseArgs,
      ],
      { stdout, stderr, fetchImpl, env: {} }
    );
    assert.equal(code, 0, stderr.toString());
    assert.ok(calls.at(-1).bodyText.includes('你好公众号'));
    assert.deepEqual(calls.at(-1).body, {
      towxname: 'my_wx',
      text: { content: '你好公众号' },
      msgtype: 'text',
    });
  }

  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const code = await runCli(['mass', 'get', '34182', ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(code, 0, stderr.toString());
    assert.match(stdout.toString(), /SEND_SUCCESS \(发送成功\)/);
    assert.deepEqual(calls.at(-1).body, { msg_id: '34182' });
  }

  {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const blocked = await runCli(['mass', 'delete', '34182', '--article-idx', '2', ...baseArgs], {
      stdout,
      stderr,
      fetchImpl,
      env: {},
    });
    assert.equal(blocked, 2);

    const ok = await runCli(
      ['mass', 'delete', '34182', '--article-idx', '2', '--yes', ...baseArgs],
      { stdout, stderr, fetchImpl, env: {} }
    );
    assert.equal(ok, 0, stderr.toString());
    assert.deepEqual(calls.at(-1).body, { msg_id: 34182, article_idx: 2 });
  }
});

test('removed publish commands return unknown command error', async () => {
  const stdout = createBufferStream();
  const stderr = createBufferStream();
  const code = await runCli(['publish', 'list'], { stdout, stderr, env: {} });
  assert.equal(code, 1);
  assert.match(stderr.toString(), /未知命令/);
});

test('bin/wearticle.js executes --help and --dry-run as subprocess', () => {
  const binPath = path.resolve(process.cwd(), 'bin/wearticle.js');

  const helpOut = execFileSync(process.execPath, [binPath, '--help'], { encoding: 'utf8' });
  assert.doesNotMatch(helpOut, /freepublish/);
  assert.match(helpOut, /\/cgi-bin\/media\/uploadimg/);
  assert.match(helpOut, /\/cgi-bin\/draft\/add/);
  assert.match(helpOut, /\/cgi-bin\/message\/mass\/sendall/);

  const dryOut = execFileSync(
    process.execPath,
    [
      binPath,
      'draft',
      'add',
      '--title',
      '预览标题',
      '--content',
      '<p>hello</p>',
      '--thumb-media-id',
      'thumb_1',
      '--dry-run',
      '--json',
    ],
    { encoding: 'utf8' }
  );
  const parsed = JSON.parse(dryOut);
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.endpoint, '/cgi-bin/draft/add');
  assert.equal(parsed.body.articles[0].title, '预览标题');
});
