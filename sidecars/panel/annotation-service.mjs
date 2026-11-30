import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { sanitizeConversationId } from './context-service.mjs';

export function getAnnotationDataDir() {
  const base = resolve(
    process.env.FILE_TREE_DATA_DIR ||
      join(homedir(), '.gemini', 'antigravity', 'sidecar_data', 'file-tree')
  );
  return join(base, 'annotations');
}

function getConversationStorePath(conversationId) {
  const cleanId = sanitizeConversationId(conversationId) || 'default';
  return join(getAnnotationDataDir(), `${cleanId}.json`);
}

function readStore(conversationId) {
  const filePath = getConversationStorePath(conversationId);
  if (!existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoreAtomic(conversationId, items) {
  const dir = getAnnotationDataDir();
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  const filePath = getConversationStorePath(conversationId);
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  writeFileSync(tmpPath, JSON.stringify(items, null, 2), 'utf8');
  renameSync(tmpPath, filePath);
}

export function listAnnotations(conversationId, filter = {}) {
  const { rootPath = '', relPath = '', status = '' } = filter;
  const all = readStore(conversationId);
  return all
    .filter((item) => {
      if (rootPath && item.rootPath !== rootPath) return false;
      if (relPath && item.relPath !== relPath) return false;
      if (status && item.status !== status) return false;
      return true;
    })
    .sort((a, b) => {
      const la = Number(a.lineStart || 0);
      const lb = Number(b.lineStart || 0);
      if (la !== lb) return la - lb;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
}

export function upsertAnnotation(conversationId, payload = {}) {
  const comment = String(payload.comment ?? '').trim();
  if (!comment) {
    throw new Error('批注内容不能为空');
  }
  const rootPath = String(payload.rootPath || '').trim();
  const relPath = String(payload.relPath || '').trim();
  if (!rootPath || !relPath) {
    throw new Error('缺少批注所属文件路径');
  }

  const all = readStore(conversationId);
  const now = Date.now();
  const lineStart = payload.lineStart ? Math.max(1, Number(payload.lineStart)) : null;
  const lineEnd = payload.lineEnd
    ? Math.max(lineStart || 1, Number(payload.lineEnd))
    : lineStart;
  const quote = String(payload.quote ?? '').trim().slice(0, 280);
  const targetType = ['md-selection', 'md-block', 'code-lines'].includes(payload.targetType)
    ? payload.targetType
    : 'md-block';

  if (payload.id) {
    const idx = all.findIndex((x) => x.id === payload.id);
    if (idx !== -1) {
      all[idx] = {
        ...all[idx],
        comment,
        quote: quote || all[idx].quote,
        lineStart: lineStart ?? all[idx].lineStart,
        lineEnd: lineEnd ?? all[idx].lineEnd,
        status: payload.status || all[idx].status || 'pending',
        updatedAt: now,
      };
      writeStoreAtomic(conversationId, all);
      return { annotation: all[idx], annotations: all };
    }
  }

  const created = {
    id: `anno_${now}_${Math.random().toString(36).slice(2, 8)}`,
    conversationId: sanitizeConversationId(conversationId) || 'default',
    rootPath,
    rootName: String(payload.rootName || '').trim(),
    relPath,
    targetType,
    blockId: String(payload.blockId || '').trim(),
    lineStart,
    lineEnd,
    quote,
    comment,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  all.push(created);
  writeStoreAtomic(conversationId, all);
  return { annotation: created, annotations: all };
}

export function deleteAnnotation(conversationId, options = {}) {
  const { id = '', clearSent = false, rootPath = '', relPath = '' } = options;
  const all = readStore(conversationId);
  let next;
  if (clearSent) {
    next = all.filter((item) => {
      if (item.status !== 'sent') return true;
      if (rootPath && item.rootPath !== rootPath) return true;
      if (relPath && item.relPath !== relPath) return true;
      return false;
    });
  } else if (id) {
    next = all.filter((item) => item.id !== id);
  } else {
    throw new Error('缺少要删除的批注 ID');
  }
  writeStoreAtomic(conversationId, next);
  return { removedCount: all.length - next.length, annotations: next };
}

export function markAnnotationsSent(conversationId, ids = []) {
  const idSet = new Set(Array.isArray(ids) ? ids : []);
  const all = readStore(conversationId);
  const now = Date.now();
  let updatedCount = 0;
  for (const item of all) {
    if (idSet.has(item.id)) {
      item.status = 'sent';
      item.sentAt = now;
      item.updatedAt = now;
      updatedCount++;
    }
  }
  if (updatedCount > 0) {
    writeStoreAtomic(conversationId, all);
  }
  return { updatedCount, annotations: all };
}
