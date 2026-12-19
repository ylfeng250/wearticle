export const ENDPOINTS = {
  MEDIA_UPLOADIMG: '/cgi-bin/media/uploadimg',
  MATERIAL_ADD: '/cgi-bin/material/add_material',
  MATERIAL_BATCHGET: '/cgi-bin/material/batchget_material',
  MATERIAL_DELETE: '/cgi-bin/material/del_material',
  DRAFT_ADD: '/cgi-bin/draft/add',
  DRAFT_GET: '/cgi-bin/draft/get',
  DRAFT_BATCHGET: '/cgi-bin/draft/batchget',
  DRAFT_COUNT: '/cgi-bin/draft/count',
  DRAFT_UPDATE: '/cgi-bin/draft/update',
  DRAFT_DELETE: '/cgi-bin/draft/delete',
  MASS_SENDALL: '/cgi-bin/message/mass/sendall',
  MASS_PREVIEW: '/cgi-bin/message/mass/preview',
  MASS_GET: '/cgi-bin/message/mass/get',
  MASS_DELETE: '/cgi-bin/message/mass/delete',
};

export const MASS_STATUS_LABELS = {
  SEND_SUCCESS: '发送成功',
  SENDING: '发送中',
  SEND_FAIL: '发送失败',
  DELETE: '已删除',
};

const MATERIAL_UPLOAD_TYPES = new Set(['image', 'voice', 'video', 'thumb']);
const MATERIAL_LIST_TYPES = new Set(['image', 'video', 'voice', 'news']);

const SENDALL_MSGTYPES = new Set([
  'mpnews',
  'text',
  'voice',
  'image',
  'images',
  'mpvideo',
  'wxcard',
]);

const PREVIEW_MSGTYPES = new Set([
  'mpnews',
  'text',
  'voice',
  'image',
  'mpvideo',
  'wxcard',
]);

function requireNonEmptyString(value, fieldName) {
  const str = value === undefined || value === null ? '' : String(value).trim();
  if (!str) {
    throw new Error(`缺少必填参数: ${fieldName}`);
  }
  return str;
}

function parseNonNegativeInt(value, fieldName) {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 0) {
    throw new Error(`${fieldName} 必须是非负整数，当前值: ${value}`);
  }
  return num;
}

function parseCount(value, fieldName = 'count', min = 1, max = 20) {
  const num = Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new Error(`${fieldName} 必须是 ${min} 到 ${max} 之间的整数，当前值: ${value}`);
  }
  return num;
}

function parseMsgIdForDelete(rawMsgId) {
  const str = requireNonEmptyString(rawMsgId, 'msg_id');
  if (/^\d+$/.test(str)) {
    const num = Number(str);
    if (Number.isSafeInteger(num)) {
      return num;
    }
  }
  return str;
}

function splitIdList(value) {
  if (Array.isArray(value)) {
    return value.map((s) => String(s).trim()).filter(Boolean);
  }
  return String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

// ============================================================================
// 1. 图片与素材管理 (/cgi-bin/media/*, /cgi-bin/material/*)
// ============================================================================

export async function uploadContentImage(client, { filePath }) {
  const resolved = requireNonEmptyString(filePath, '图片文件路径');
  const data = await client.upload(ENDPOINTS.MEDIA_UPLOADIMG, { filePath: resolved });
  if (!data?.url) {
    throw new Error(`上传正文图片响应缺少 url 字段: ${JSON.stringify(data)}`);
  }
  return data;
}

export function validateAddMaterialParams({ filePath, type = 'image', title, introduction } = {}) {
  const resolved = requireNonEmptyString(filePath, '素材文件路径');
  const normalizedType = String(type || 'image').trim().toLowerCase();
  if (!MATERIAL_UPLOAD_TYPES.has(normalizedType)) {
    throw new Error(
      `不支持的素材类型: ${normalizedType}（可选: ${Array.from(MATERIAL_UPLOAD_TYPES).join(', ')}）`
    );
  }

  const extraFields = {};
  if (normalizedType === 'video') {
    const videoTitle = requireNonEmptyString(title, '视频标题 (--title)');
    const videoIntro = requireNonEmptyString(introduction, '视频简介 (--introduction)');
    extraFields.description = JSON.stringify({
      title: videoTitle,
      introduction: videoIntro,
    });
  }

  return {
    filePath: resolved,
    type: normalizedType,
    extraFields,
  };
}

export async function addPermanentMaterial(client, params) {
  const { filePath, type, extraFields } = validateAddMaterialParams(params);
  const data = await client.upload(ENDPOINTS.MATERIAL_ADD, {
    filePath,
    queryParams: { type },
    extraFields,
  });
  if (!data?.media_id) {
    throw new Error(`上传永久素材响应缺少 media_id 字段: ${JSON.stringify(data)}`);
  }
  return data;
}

export function buildBatchGetMaterialPayload({ type = 'image', offset = 0, count = 10 } = {}) {
  const normalizedType = String(type || 'image').trim().toLowerCase();
  if (!MATERIAL_LIST_TYPES.has(normalizedType)) {
    throw new Error(
      `不支持的素材列表类型: ${normalizedType}（可选: ${Array.from(MATERIAL_LIST_TYPES).join(', ')}）`
    );
  }
  return {
    type: normalizedType,
    offset: parseNonNegativeInt(offset, 'offset'),
    count: parseCount(count, 'count', 1, 20),
  };
}

export async function batchGetMaterial(client, params = {}) {
  const payload = buildBatchGetMaterialPayload(params);
  return client.post(ENDPOINTS.MATERIAL_BATCHGET, payload);
}

export function buildDeleteMaterialPayload({ mediaId }) {
  return {
    media_id: requireNonEmptyString(mediaId, 'media_id'),
  };
}

export async function deleteMaterial(client, params) {
  const payload = buildDeleteMaterialPayload(params);
  return client.post(ENDPOINTS.MATERIAL_DELETE, payload);
}

// ============================================================================
// 2. 草稿箱管理 (/cgi-bin/draft/*)
// ============================================================================

export function buildDraftArticle(params = {}) {
  const articleType = String(params.articleType || 'news').trim().toLowerCase();

  if (articleType === 'newspic') {
    const title = requireNonEmptyString(params.title, '标题 (--title)');
    if (title.length > 32) {
      throw new Error(`图片消息 (newspic) 标题不能超过 32 字，当前长度: ${title.length}`);
    }
    const imageIds = splitIdList(params.imageMediaIds);
    if (imageIds.length === 0) {
      throw new Error('图片消息 (newspic) 至少需要 1 张图片（使用 --image-media-ids 或 --images）');
    }
    if (imageIds.length > 20) {
      throw new Error(`图片消息 (newspic) 最多支持 20 张图片，当前数量: ${imageIds.length}`);
    }

    const article = {
      article_type: 'newspic',
      title,
      content: params.content !== undefined && params.content !== null ? String(params.content) : '',
      image_info: {
        image_list: imageIds.map((id) => ({ image_media_id: id })),
      },
    };
    if (params.needOpenComment !== undefined) {
      article.need_open_comment = params.needOpenComment ? 1 : 0;
    }
    if (params.onlyFansCanComment !== undefined) {
      article.only_fans_can_comment = params.onlyFansCanComment ? 1 : 0;
    }
    return article;
  }

  if (articleType !== 'news') {
    throw new Error(`不支持的草稿文章类型: ${articleType}（可选: news, newspic）`);
  }

  const title = requireNonEmptyString(params.title, '标题 (--title)');
  const content = requireNonEmptyString(params.content, '正文内容 (--content 或 --content-file)');
  const thumbMediaId = requireNonEmptyString(
    params.thumbMediaId,
    '封面素材 media_id (--thumb-media-id 或 --cover)'
  );

  const article = {
    article_type: 'news',
    title,
    author: params.author ? String(params.author) : '',
    digest: params.digest ? String(params.digest) : '',
    content,
    thumb_media_id: thumbMediaId,
    show_cover_pic: params.showCoverPic ? 1 : 0,
  };

  if (params.contentSourceUrl) {
    article.content_source_url = String(params.contentSourceUrl).trim();
  }
  if (params.needOpenComment !== undefined) {
    article.need_open_comment = params.needOpenComment ? 1 : 0;
  }
  if (params.onlyFansCanComment !== undefined) {
    article.only_fans_can_comment = params.onlyFansCanComment ? 1 : 0;
  }

  return article;
}

export function buildDraftAddPayload(params = {}) {
  if (params.rawPayload) {
    if (typeof params.rawPayload !== 'object' || Array.isArray(params.rawPayload)) {
      throw new Error('自定义 payload 必须是 JSON 对象');
    }
    return params.rawPayload;
  }
  return {
    articles: [buildDraftArticle(params)],
  };
}

export async function addDraft(client, params) {
  const payload = buildDraftAddPayload(params);
  const data = await client.post(ENDPOINTS.DRAFT_ADD, payload);
  if (!data?.media_id) {
    throw new Error(`创建草稿响应缺少 media_id 字段: ${JSON.stringify(data)}`);
  }
  return data;
}

export function buildDraftGetPayload({ mediaId }) {
  return {
    media_id: requireNonEmptyString(mediaId, 'media_id'),
  };
}

export async function getDraft(client, params) {
  const payload = buildDraftGetPayload(params);
  return client.post(ENDPOINTS.DRAFT_GET, payload);
}

export function buildDraftBatchGetPayload({
  offset = 0,
  count = 10,
  noContent = false,
} = {}) {
  return {
    offset: parseNonNegativeInt(offset, 'offset'),
    count: parseCount(count, 'count', 1, 20),
    no_content: noContent ? 1 : 0,
  };
}

export async function batchGetDraft(client, params = {}) {
  const payload = buildDraftBatchGetPayload(params);
  return client.post(ENDPOINTS.DRAFT_BATCHGET, payload);
}

export async function getDraftCount(client) {
  return client.get(ENDPOINTS.DRAFT_COUNT);
}

export function buildDraftUpdatePayload(params = {}) {
  if (params.rawPayload) {
    if (typeof params.rawPayload !== 'object' || Array.isArray(params.rawPayload)) {
      throw new Error('自定义 payload 必须是 JSON 对象');
    }
    return params.rawPayload;
  }

  return {
    media_id: requireNonEmptyString(params.mediaId, 'media_id'),
    index: parseNonNegativeInt(params.index ?? 0, 'index'),
    articles: buildDraftArticle(params),
  };
}

export async function updateDraft(client, params) {
  const payload = buildDraftUpdatePayload(params);
  return client.post(ENDPOINTS.DRAFT_UPDATE, payload);
}

export function buildDraftDeletePayload({ mediaId }) {
  return {
    media_id: requireNonEmptyString(mediaId, 'media_id'),
  };
}

export async function deleteDraft(client, params) {
  const payload = buildDraftDeletePayload(params);
  return client.post(ENDPOINTS.DRAFT_DELETE, payload);
}

// ============================================================================
// 3. 群发消息 (/cgi-bin/message/mass/*)
// ============================================================================

function buildMessageBody(msgtype, params, allowMultiImages) {
  switch (msgtype) {
    case 'mpnews':
    case 'voice':
    case 'image':
    case 'mpvideo':
      return {
        [msgtype]: {
          media_id: requireNonEmptyString(params.mediaId, 'media_id (--media-id)'),
        },
      };

    case 'text':
      return {
        text: {
          content: requireNonEmptyString(params.content, 'content (--content)'),
        },
      };

    case 'images': {
      if (!allowMultiImages) {
        throw new Error('preview 接口不支持 images 多图类型，请使用 image');
      }
      const ids = splitIdList(params.mediaIds);
      if (ids.length === 0) {
        throw new Error('images 类型必须通过 --media-ids 提供至少一个 media_id（逗号分隔）');
      }
      const imagesObj = { media_ids: ids };
      if (params.recommend !== undefined && params.recommend !== null) {
        imagesObj.recommend = String(params.recommend);
      }
      if (params.needOpenComment !== undefined) {
        imagesObj.need_open_comment = params.needOpenComment ? 1 : 0;
      }
      if (params.onlyFansCanComment !== undefined) {
        imagesObj.only_fans_can_comment = params.onlyFansCanComment ? 1 : 0;
      }
      return { images: imagesObj };
    }

    case 'wxcard': {
      const card = {
        card_id: requireNonEmptyString(params.cardId, 'card_id (--card-id)'),
      };
      if (params.cardExt !== undefined && params.cardExt !== null && params.cardExt !== '') {
        card.card_ext = String(params.cardExt);
      }
      return { wxcard: card };
    }

    default:
      throw new Error(`不支持的消息类型 msgtype: ${msgtype}`);
  }
}

export function buildMassSendAllPayload(params = {}) {
  if (params.rawPayload) {
    if (typeof params.rawPayload !== 'object' || Array.isArray(params.rawPayload)) {
      throw new Error('自定义 payload 必须是 JSON 对象');
    }
    return params.rawPayload;
  }

  const isToAll = Boolean(params.isToAll);
  const hasTagId = params.tagId !== undefined && params.tagId !== null && params.tagId !== '';

  if (isToAll && hasTagId) {
    throw new Error('--all 与 --tag-id 不能同时指定，请二选一');
  }
  if (!isToAll && !hasTagId) {
    throw new Error('必须指定群发对象：使用 --all（全部用户）或 --tag-id <标签ID>');
  }

  const filter = isToAll
    ? { is_to_all: true }
    : { is_to_all: false, tag_id: parseNonNegativeInt(params.tagId, 'tag_id') };

  const msgtype = String(params.msgtype || 'mpnews').trim().toLowerCase();
  if (!SENDALL_MSGTYPES.has(msgtype)) {
    throw new Error(
      `不支持的群发消息类型: ${msgtype}（可选: ${Array.from(SENDALL_MSGTYPES).join(', ')}）`
    );
  }

  const msgBody = buildMessageBody(msgtype, params, true);
  const payload = {
    filter,
    ...msgBody,
    msgtype,
  };

  if (msgtype === 'mpnews') {
    const ignore = params.sendIgnoreReprint ?? 0;
    const parsedIgnore = Number(ignore);
    if (parsedIgnore !== 0 && parsedIgnore !== 1) {
      throw new Error(`send_ignore_reprint 必须是 0 或 1，当前值: ${ignore}`);
    }
    payload.send_ignore_reprint = parsedIgnore;
  }

  if (params.clientmsgid !== undefined && params.clientmsgid !== null && params.clientmsgid !== '') {
    const cid = String(params.clientmsgid).trim();
    if (Buffer.byteLength(cid, 'utf8') > 64) {
      throw new Error('clientmsgid 长度不能超过 64 字节');
    }
    payload.clientmsgid = cid;
  }

  return payload;
}

export async function massSendAll(client, params) {
  const payload = buildMassSendAllPayload(params);
  return client.post(ENDPOINTS.MASS_SENDALL, payload);
}

export function buildMassPreviewPayload(params = {}) {
  if (params.rawPayload) {
    if (typeof params.rawPayload !== 'object' || Array.isArray(params.rawPayload)) {
      throw new Error('自定义 payload 必须是 JSON 对象');
    }
    return params.rawPayload;
  }

  const touser = params.touser ? String(params.touser).trim() : '';
  const towxname = params.towxname ? String(params.towxname).trim() : '';

  if (!touser && !towxname) {
    throw new Error('必须指定预览接收者：使用 --touser <openid> 或 --towxname <微信号>');
  }

  const msgtype = String(params.msgtype || 'mpnews').trim().toLowerCase();
  if (!PREVIEW_MSGTYPES.has(msgtype)) {
    throw new Error(
      `不支持的预览消息类型: ${msgtype}（可选: ${Array.from(PREVIEW_MSGTYPES).join(', ')}）`
    );
  }

  const msgBody = buildMessageBody(msgtype, params, false);
  const payload = {};
  if (touser) payload.touser = touser;
  if (towxname) payload.towxname = towxname;
  Object.assign(payload, msgBody, { msgtype });

  return payload;
}

export async function massPreview(client, params) {
  const payload = buildMassPreviewPayload(params);
  return client.post(ENDPOINTS.MASS_PREVIEW, payload);
}

export function buildMassGetPayload({ msgId }) {
  return {
    msg_id: requireNonEmptyString(msgId, 'msg_id'),
  };
}

export async function getMassStatus(client, params) {
  const payload = buildMassGetPayload(params);
  return client.post(ENDPOINTS.MASS_GET, payload);
}

export function buildMassDeletePayload({ msgId, url, articleIdx = 0 } = {}) {
  const hasMsgId = msgId !== undefined && msgId !== null && String(msgId).trim() !== '';
  const hasUrl = url !== undefined && url !== null && String(url).trim() !== '';

  if (!hasMsgId && !hasUrl) {
    throw new Error('删除群发必须提供 msg_id（位置参数或 --msg-id）或 --url');
  }

  const parsedIdx = parseNonNegativeInt(articleIdx, 'article_idx');
  const payload = {
    article_idx: parsedIdx,
  };

  if (hasMsgId) {
    payload.msg_id = parseMsgIdForDelete(msgId);
  }
  if (hasUrl) {
    payload.url = String(url).trim();
  }

  return payload;
}

export async function deleteMassMessage(client, params) {
  const payload = buildMassDeletePayload(params);
  return client.post(ENDPOINTS.MASS_DELETE, payload);
}
