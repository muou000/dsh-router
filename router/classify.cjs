'use strict';

// Deliberately bounded-scope signals. Each family contributes at most once per user input.
const deep = /架构设计|系统设计|并发安全|并发状态机|竞态条件|死锁分析|性能优化|性能分析|安全审计|迁移方案|根因分析|\b(?:architecture design|system design|thread safety|race condition|performance optimization|migration plan|root cause analysis)\b/u;
const broad = /跨模块|多个模块|整个仓库|整个项目|全仓库|全项目|\b(?:cross-module|multiple modules|entire repository|repository-wide|entire codebase|project-wide)\b/u;
const action = /实现|编写|修改|改为|改成|修复|调试|重构|编译|测试|审查|\b(?:implement|modify|fix|debug|refactor|compile|test|patch|code review|write code)\b/u;
const extension = /\.(?:[cm]?[jt]sx?|rs|py|go|java|kt|cs|c|cpp|h|hpp|html|css|vue|sql|yml|yaml|json|toml|md|sh|ps1)$/u;
const pureContinuation = /^(?:继续|按上面做|continue|go on)[.!?。！？]*$/u;
const threshold = 3;

function project(text) {
  let fence = '';
  let structured = false;
  const lines = [];
  for (const line of text.split(/\r?\n/u)) {
    const marker = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = '';
      continue;
    }
    if (marker) { fence = marker; continue; }
    if (/^(?:diff --git |@@ |--- |\+\+\+ |Traceback \(most recent call last\):|\s+at \S+\s*\()/iu.test(line)) {
      structured = true;
      continue;
    }
    if (structured && /^[+\-]/u.test(line)) continue;
    lines.push(line);
  }
  const semantic = lines.join('\n');
  return { semantic, normalized: semantic.replace(/\s+/gu, ' ').trim(), structured };
}

function multipleFiles(text) {
  const refs = new Set();
  for (const [token] of text.matchAll(/[a-z0-9_@./\\-]+/gu)) {
    if (extension.test(token)) refs.add(token.replaceAll('\\', '/'));
    if (refs.size === 2) return true;
  }
  return false;
}

function classify(snapshot, request = {}) {
  if (!snapshot) throw new TypeError('a published plan is required');
  const decision = (group, source, reasonCodes, score = null) => Object.freeze({
    group, source, reasonCodes: Object.freeze(reasonCodes), score, digest: snapshot.digest,
  });
  if (snapshot.mode === 'fixed_model') return decision('regular', 'fixed', ['fixed_order']);
  if (request.purpose !== undefined && request.purpose !== 'main') {
    if (['compaction', 'session-title', 'auxiliary'].includes(request.purpose)) return decision('regular', 'auxiliary', ['auxiliary_request']);
    return decision('primary', 'unresolved', ['unknown_purpose']);
  }
  if (request.continuation === true) {
    const prior = request.previous;
    if (prior?.digest === snapshot.digest && ['regular', 'primary'].includes(prior.group)) {
      return decision(prior.group, 'inherited', ['same_turn']);
    }
    return decision('primary', 'unresolved', ['continuation_unverified']);
  }
  if (typeof request.text !== 'string' || !request.text.trim()) return decision('primary', 'unresolved', ['input_unavailable']);
  const input = request.text.normalize('NFKC').toLowerCase().trim();
  if (pureContinuation.test(input)) return decision('primary', 'unresolved', ['continuation_unverified']);
  const { semantic, normalized, structured } = project(input);
  if (snapshot.complexPhrases.some(phrase => normalized.includes(phrase))) return decision('primary', 'phrase', ['complex_phrase'], threshold);
  let score = 0;
  const reasons = [];
  function add(condition, points, reason) {
    if (condition) { score += points; reasons.push(reason); }
  }
  add(deep.test(normalized), 2, 'deep_reasoning');
  add(broad.test(normalized) || multipleFiles(semantic), 2, 'multi_file_scope');
  add((semantic.match(/^\s*\d{1,3}[.)、]\s*\S/gmu) || []).length >= 2, 1, 'multiple_requirements');
  add(action.test(normalized), 1, 'implementation_action');
  add(structured, 1, 'diagnostic_or_diff');
  let length = 0;
  for (const ch of normalized) {
    if (ch !== ' ' && ++length === 1500) break;
  }
  if (length >= 500) add(true, length >= 1500 ? 2 : 1, 'input_length');
  return decision(score >= threshold ? 'primary' : 'regular', 'heuristic', reasons, score);
}

module.exports = { classify };
