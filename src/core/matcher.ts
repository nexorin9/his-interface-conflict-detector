/**
 * 字段自动配对模块
 * 根据字段名相似度自动匹配不同系统间的字段对
 */

import * as fs from 'fs';
import * as path from 'path';
import { SystemDataset, FieldInfo, FieldPair } from '../types';

export interface MatchResult {
  paired: FieldPair[];         // 已配对字段
  unmatchedSource: string[];   // 源系统未匹配字段
  unmatchedTarget: string[];   // 目标系统未匹配字段
}

export interface MatcherConfig {
  matchThreshold: number;      // 匹配阈值 (0-1)，低于此值不匹配
  enableFuzzy: boolean;        // 是否启用模糊匹配
  whitelistPath?: string;       // 白名单文件路径
}

// ==================== 字符串相似度算法 ====================

/**
 * Levenshtein 距离
 */
function levenshteinDistance(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array.from({ length: n + 1 }, () => 0)
  );

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (s1[i - 1] === s2[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
  }

  return dp[m][n];
}

/**
 * 计算 Levenshtein 相似度 (0-1)
 */
function levenshteinSimilarity(s1: string, s2: string): number {
  const maxLen = Math.max(s1.length, s2.length);
  if (maxLen === 0) return 1.0;
  return 1 - levenshteinDistance(s1, s2) / maxLen;
}

/**
 * Jaro-Winkler 相似度
 */
function jaroWinklerSimilarity(s1: string, s2: string): number {
  const len1 = s1.length;
  const len2 = s2.length;

  if (len1 === 0 && len2 === 0) return 1.0;
  if (len1 === 0 || len2 === 0) return 0.0;

  const matchDistance = Math.floor(Math.max(len1, len2) / 2) - 1;
  const match1 = new Array(len1).fill(false);
  const match2 = new Array(len2).fill(false);

  let matches = 0;
  let transpositions = 0;

  // 找出匹配
  for (let i = 0; i < len1; i++) {
    const start = Math.max(0, i - matchDistance);
    const end = Math.min(i + matchDistance + 1, len2);

    for (let j = start; j < end; j++) {
      if (match2[j] || s2[j] !== s1[i]) continue;
      match1[i] = true;
      match2[j] = true;
      matches++;
      break;
    }
  }

  if (matches === 0) return 0.0;

  // 统计转置
  let k = 0;
  for (let i = 0; i < len1; i++) {
    if (!match1[i]) continue;
    while (!match2[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }

  const jaro =
    (matches / len1 + matches / len2 + (matches - transpositions / 2) / matches) / 3;

  // Winkler 修改：前缀相同越长相似度越高
  let prefix = 0;
  for (let i = 0; i < Math.min(4, Math.min(len1, len2)); i++) {
    if (s1[i] === s2[i]) prefix++;
    else break;
  }

  return jaro + prefix * 0.1 * (1 - jaro);
}

/**
 * 综合相似度：结合 Levenshtein 和 Jaro-Winkler
 * 权重: Jaro-Winkler 60%, Levenshtein 40%
 */
function combinedSimilarity(s1: string, s2: string): number {
  // 统一转小写比较
  const l1 = s1.toLowerCase();
  const l2 = s2.toLowerCase();

  // 完全相同直接返回 1.0
  if (l1 === l2) return 1.0;

  const jw = jaroWinklerSimilarity(l1, l2);
  const lv = levenshteinSimilarity(l1, l2);

  return jw * 0.6 + lv * 0.4;
}

// ==================== 白名单管理 ====================

export interface WhitelistEntry {
  sourceField: string;
  targetField: string;
  sourceSystem: string;
  targetSystem: string;
}

export class WhitelistManager {
  private entries: Map<string, WhitelistEntry> = new Map();
  private filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.load();
  }

  private key(srcField: string, tgtField: string): string {
    return `${srcField}::${tgtField}`;
  }

  private systemKey(srcField: string, tgtField: string, srcSys: string, tgtSys: string): string {
    return `${srcSys}::${tgtSys}::${srcField}::${tgtField}`;
  }

  load(): void {
    if (!fs.existsSync(this.filePath)) {
      this.entries.clear();
      return;
    }
    try {
      const content = fs.readFileSync(this.filePath, 'utf-8');
      const data = JSON.parse(content);
      this.entries.clear();
      if (Array.isArray(data)) {
        for (const entry of data) {
          const k = this.systemKey(entry.sourceField, entry.targetField, entry.sourceSystem, entry.targetSystem);
          this.entries.set(k, entry);
        }
      }
    } catch {
      this.entries.clear();
    }
  }

  save(): void {
    const arr = Array.from(this.entries.values());
    fs.writeFileSync(this.filePath, JSON.stringify(arr, null, 2), 'utf-8');
  }

  add(srcField: string, tgtField: string, srcSys: string, tgtSys: string): boolean {
    const k = this.systemKey(srcField, tgtField, srcSys, tgtSys);
    const entry: WhitelistEntry = { sourceField: srcField, targetField: tgtField, sourceSystem: srcSys, targetSystem: tgtSys };
    this.entries.set(k, entry);
    this.save();
    return true;
  }

  remove(srcField: string, tgtField: string, srcSys: string, tgtSys: string): boolean {
    const k = this.systemKey(srcField, tgtField, srcSys, tgtSys);
    const deleted = this.entries.delete(k);
    if (deleted) this.save();
    return deleted;
  }

  list(): WhitelistEntry[] {
    return Array.from(this.entries.values());
  }

  /**
   * 检查某个字段对是否在白名单中（跨系统）
   */
  isWhitelisted(srcField: string, tgtField: string, srcSys: string, tgtSys: string): boolean {
    const k = this.systemKey(srcField, tgtField, srcSys, tgtSys);
    return this.entries.has(k);
  }

  /**
   * 获取白名单中某个源字段对应的所有目标字段
   */
  getWhitelistedTargets(srcField: string, srcSys: string): WhitelistEntry[] {
    return this.list().filter(e => e.sourceField === srcField && e.sourceSystem === srcSys);
  }
}

// ==================== 字段匹配器 ====================

export class FieldMatcher {
  private config: MatcherConfig;
  private whitelist: WhitelistManager | null = null;

  constructor(config: MatcherConfig) {
    this.config = {
      matchThreshold: config.matchThreshold ?? 0.8,
      enableFuzzy: config.enableFuzzy ?? true,
      whitelistPath: config.whitelistPath,
    };

    if (this.config.whitelistPath) {
      this.whitelist = new WhitelistManager(this.config.whitelistPath);
    }
  }

  /**
   * 设置匹配阈值
   */
  setThreshold(threshold: number): void {
    this.config.matchThreshold = Math.max(0, Math.min(1, threshold));
  }

  /**
   * 获取白名单管理器
   */
  getWhitelist(): WhitelistManager | null {
    return this.whitelist;
  }

  /**
   * 为两个系统匹配字段对
   */
  matchFieldPairs(sourceDs: SystemDataset, targetDs: SystemDataset): MatchResult {
    const sourceFields = sourceDs.fields;
    const targetFields = targetDs.fields;
    const paired: FieldPair[] = [];
    const matchedTargetFields = new Set<string>();

    // 1. 先处理白名单配对（优先级最高）
    if (this.whitelist) {
      for (const srcField of sourceFields) {
        const whitelisted = this.whitelist.getWhitelistedTargets(srcField.fieldName, sourceDs.systemName);
        for (const entry of whitelisted) {
          // 找到对应的目标字段
          const tgtField = targetFields.find(f => f.fieldName === entry.targetField && targetDs.systemName === entry.targetSystem);
          if (tgtField && !matchedTargetFields.has(tgtField.fieldName)) {
            paired.push({
              sourceField: srcField.fieldName,
              targetField: tgtField.fieldName,
              sourceSystem: sourceDs.systemName,
              targetSystem: targetDs.systemName,
              matchType: 'whitelist',
              similarity: 1.0,
              driftScore: 0,
              severity: 'info',
            });
            matchedTargetFields.add(tgtField.fieldName);
          }
        }
      }
    }

    // 2. 再处理精确匹配
    for (const srcField of sourceFields) {
      // 检查是否已经通过白名单匹配
      const alreadyPaired = paired.some(p => p.sourceField === srcField.fieldName && p.sourceSystem === sourceDs.systemName);
      if (alreadyPaired) continue;

      // 精确匹配：字段名完全相同
      const exactMatch = targetFields.find(
        f => f.fieldName === srcField.fieldName && !matchedTargetFields.has(f.fieldName)
      );

      if (exactMatch) {
        paired.push({
          sourceField: srcField.fieldName,
          targetField: exactMatch.fieldName,
          sourceSystem: sourceDs.systemName,
          targetSystem: targetDs.systemName,
          matchType: 'exact',
          similarity: 1.0,
          driftScore: 0,
          severity: 'info',
        });
        matchedTargetFields.add(exactMatch.fieldName);
        continue;
      }
    }

    // 3. 模糊匹配
    if (this.config.enableFuzzy) {
      for (const srcField of sourceFields) {
        const alreadyPaired = paired.some(p => p.sourceField === srcField.fieldName && p.sourceSystem === sourceDs.systemName);
        if (alreadyPaired) continue;

        let bestMatch: { field: FieldInfo; similarity: number } | null = null;

        for (const tgtField of targetFields) {
          if (matchedTargetFields.has(tgtField.fieldName)) continue;

          const sim = combinedSimilarity(srcField.fieldName, tgtField.fieldName);
          if (sim >= this.config.matchThreshold) {
            if (!bestMatch || sim > bestMatch.similarity) {
              bestMatch = { field: tgtField, similarity: sim };
            }
          }
        }

        if (bestMatch) {
          paired.push({
            sourceField: srcField.fieldName,
            targetField: bestMatch.field.fieldName,
            sourceSystem: sourceDs.systemName,
            targetSystem: targetDs.systemName,
            matchType: 'fuzzy',
            similarity: bestMatch.similarity,
            driftScore: 1 - bestMatch.similarity,
            severity: 'info',
          });
          matchedTargetFields.add(bestMatch.field.fieldName);
        }
      }
    }

    // 4. 收集未匹配字段
    const matchedSourceFields = new Set(paired.map(p => p.sourceField));
    const unmatchedSource = sourceFields
      .filter(f => !matchedSourceFields.has(f.fieldName))
      .map(f => f.fieldName);
    const unmatchedTarget = targetFields
      .filter(f => !matchedTargetFields.has(f.fieldName))
      .map(f => f.fieldName);

    return { paired, unmatchedSource, unmatchedTarget };
  }

  /**
   * 生成配对报告
   */
  generateReport(result: MatchResult): string {
    const lines: string[] = [];
    lines.push('='.repeat(60));
    lines.push('字段配对报告');
    lines.push('='.repeat(60));
    lines.push('');
    lines.push(`已配对字段: ${result.paired.length}`);
    lines.push(`未匹配源字段: ${result.unmatchedSource.length}`);
    lines.push(`未匹配目标字段: ${result.unmatchedTarget.length}`);
    lines.push('');

    if (result.paired.length > 0) {
      lines.push('--- 已配对字段 ---');
      for (const pair of result.paired) {
        lines.push(`  [${pair.matchType.toUpperCase()}] ${pair.sourceField} → ${pair.targetField} (相似度: ${(pair.similarity ?? 0).toFixed(3)})`);
      }
      lines.push('');
    }

    if (result.unmatchedSource.length > 0) {
      lines.push('--- 未匹配源字段 ---');
      for (const f of result.unmatchedSource) {
        lines.push(`  - ${f}`);
      }
      lines.push('');
    }

    if (result.unmatchedTarget.length > 0) {
      lines.push('--- 未匹配目标字段 ---');
      for (const f of result.unmatchedTarget) {
        lines.push(`  - ${f}`);
      }
      lines.push('');
    }

    return lines.join('\n');
  }
}
