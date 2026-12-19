/**
 * 埋点/崩溃批量上报脱敏（T-14 / POST /report）：
 * 事件名只允许 ASCII 标识符；参数值禁止中文；单批上限 60 条，超出丢弃并计数。
 */
const NAME_RE = /^[a-z][a-z0-9_:]{0,39}$/i;
const CJK_RE = /[\u4e00-\u9fa5]/;
const MAX_ITEMS = 60;
const MAX_PARAMS = 20;

function cleanParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return null;
  const out = {};
  let dropped = 0;
  for (const [k, v] of Object.entries(params)) {
    if (Object.keys(out).length >= MAX_PARAMS) {
      dropped += 1;
      continue;
    }
    if (!NAME_RE.test(k)) {
      dropped += 1;
      continue;
    }
    if (typeof v === 'boolean' || typeof v === 'number') {
      out[k] = Number.isFinite(v) ? v : 0;
    } else if (typeof v === 'string') {
      if (CJK_RE.test(v)) dropped += 1;
      else out[k] = v.slice(0, 64);
    } else {
      dropped += 1;
    }
  }
  return { params: out, dropped };
}

export function sanitizeReport(body) {
  const events = Array.isArray(body?.events) ? body.events : [];
  const crashes = Array.isArray(body?.crashes) ? body.crashes : [];
  const items = [];
  let dropped = 0;

  for (const raw of [...events, ...crashes]) {
    if (items.length >= MAX_ITEMS) {
      dropped += 1;
      continue;
    }
    if (!raw || typeof raw !== 'object') {
      dropped += 1;
      continue;
    }
    const isCrash = typeof raw.message === 'string' && typeof raw.event !== 'string';
    if (isCrash) {
      items.push({
        kind: 'crash',
        message: String(raw.message).slice(0, 200),
        at: Number(raw.at) || 0,
      });
      continue;
    }
    const name = String(raw.event ?? raw.name ?? '');
    if (!NAME_RE.test(name)) {
      dropped += 1;
      continue;
    }
    const cleaned = cleanParams(raw.params);
    if (!cleaned) {
      dropped += 1;
      continue;
    }
    dropped += cleaned.dropped;
    items.push({ kind: 'event', event: name, at: Number(raw.at) || 0, params: cleaned.params });
  }
  return { items, dropped };
}
