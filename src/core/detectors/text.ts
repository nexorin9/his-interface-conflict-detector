/**
 * 文本字段语义冲突检测引擎
 * 检测文本长度分布差异和特殊格式模式
 */

import { FieldInfo, ConflictDetail, ConflictSeverity } from '../../types';

export interface TextDetectorConfig {
  warningThreshold: number;   // 漂移分数 > 此值为警告 (默认 0.3)
  criticalThreshold: number;  // 漂移分数 > 此值为严重冲突 (默认 0.6)
}

export interface TextAnalysisResult {
  driftScore: number;           // 综合漂移分数 (0-1)
  severity: ConflictSeverity;     // 冲突级别
  detail: ConflictDetail;        // 冲突详情
}

export interface TextDiffMetrics {
  avgLengthDiff: number;          // 平均长度差异
  maxLengthDiff: number;          // 最大长度差异
  sourcePatternTypes: string[];    // 源系统检测到的模式类型
  targetPatternTypes: string[];   // 目标系统检测到的模式类型
  patternOverlap: number;         // 模式类型重叠度
  lengthDistDrift: number;         // 长度分布漂移
}

// 特殊格式模式
const PATTERN_TYPES = [
  { name: 'phone', pattern: /^1[3-9]\d{9}$/, description: '手机号' },
  { name: 'tel', pattern: /^0\d{2,3}-?\d{7,8}$/, description: '固定电话' },
  { name: 'idcard', pattern: /^[1-9]\d{5}(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{3}[\dXx]$/, description: '身份证号' },
  { name: 'email', pattern: /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/, description: '邮箱' },
  { name: 'postcode', pattern: /^\d{6}$/, description: '邮政编码' },
  { name: 'money', pattern: /^¥?\d+(\.\d{1,2})?$/, description: '金额' },
  { name: 'date', pattern: /^\d{4}[-/]\d{2}[-/]\d{2}$/, description: '日期' },
];

/**
 * 检测字符串匹配的模式类型
 */
function detectPatterns(value: string): string[] {
  if (!value) return [];
  const matched: string[] = [];
  for (const { name, pattern } of PATTERN_TYPES) {
    if (pattern.test(value)) {
      matched.push(name);
    }
  }
  return matched;
}

/**
 * 从样本值中提取文本长度
 */
function extractTextLengths(field: FieldInfo): number[] {
  if (field.dataType !== 'string' && field.dataType !== 'unknown') {
    return [];
  }

  if (field.sampleValues && field.sampleValues.length > 0) {
    return field.sampleValues.map(v => String(v).length);
  }

  return [];
}

/**
 * 计算平均长度差异 (归一化)
 */
function calculateAvgLengthDiff(sourceLengths: number[], targetLengths: number[]): number {
  if (sourceLengths.length === 0 || targetLengths.length === 0) return 0;

  const srcAvg = sourceLengths.reduce((sum, l) => sum + l, 0) / sourceLengths.length;
  const tgtAvg = targetLengths.reduce((sum, l) => sum + l, 0) / targetLengths.length;

  const maxLen = Math.max(srcAvg, tgtAvg, 1);
  return Math.abs(srcAvg - tgtAvg) / maxLen;
}

/**
 * 计算最大长度差异 (归一化)
 */
function calculateMaxLengthDiff(sourceLengths: number[], targetLengths: number[]): number {
  if (sourceLengths.length === 0 || targetLengths.length === 0) return 0;

  const srcMax = Math.max(...sourceLengths);
  const tgtMax = Math.max(...targetLengths);

  const maxLen = Math.max(srcMax, tgtMax, 1);
  return Math.abs(srcMax - tgtMax) / maxLen;
}

/**
 * 计算模式类型重叠度
 */
function calculatePatternOverlap(sourcePatterns: Set<string>, targetPatterns: Set<string>): number {
  if (sourcePatterns.size === 0 && targetPatterns.size === 0) return 1;
  if (sourcePatterns.size === 0 || targetPatterns.size === 0) return 0;

  let common = 0;
  for (const p of sourcePatterns) {
    if (targetPatterns.has(p)) common++;
  }

  const union = sourcePatterns.size + targetPatterns.size - common;
  return union > 0 ? common / union : 1;
}

/**
 * 从样本值中统计模式类型分布
 */
function extractPatternTypes(field: FieldInfo): Set<string> {
  if (!field.sampleValues || field.sampleValues.length === 0) {
    return new Set();
  }

  const patternCounts = new Map<string, number>();

  for (const sample of field.sampleValues) {
    const strVal = String(sample);
    const patterns = detectPatterns(strVal);
    for (const p of patterns) {
      patternCounts.set(p, (patternCounts.get(p) || 0) + 1);
    }
  }

  // 返回出现次数 > 20% 的模式类型
  const threshold = field.sampleValues.length * 0.2;
  const result = new Set<string>();
  for (const [p, count] of patternCounts) {
    if (count >= threshold) {
      result.add(p);
    }
  }

  return result;
}

/**
 * 计算长度分布漂移分数
 */
function calculateLengthDistDrift(sourceLengths: number[], targetLengths: number[]): number {
  if (sourceLengths.length < 3 || targetLengths.length < 3) return 0;

  // 将长度分成几个 bucket 进行比较
  const allLengths = [...sourceLengths, ...targetLengths];
  const minLen = Math.min(...allLengths);
  const maxLen = Math.max(...allLengths);
  const range = maxLen - minLen;

  if (range === 0) return 0;

  const bucketCount = 5;
  const bucketSize = range / bucketCount;

  const srcBuckets = new Array(bucketCount).fill(0);
  const tgtBuckets = new Array(bucketCount).fill(0);

  for (const len of sourceLengths) {
    const idx = Math.min(bucketCount - 1, Math.floor((len - minLen) / bucketSize));
    srcBuckets[idx]++;
  }

  for (const len of targetLengths) {
    const idx = Math.min(bucketCount - 1, Math.floor((len - minLen) / bucketSize));
    tgtBuckets[idx]++;
  }

  // 归一化
  const srcNorm = srcBuckets.map(c => c / sourceLengths.length);
  const tgtNorm = tgtBuckets.map(c => c / targetLengths.length);

  // 计算总变差距离
  let totalDrift = 0;
  for (let i = 0; i < bucketCount; i++) {
    totalDrift += Math.abs(srcNorm[i] - tgtNorm[i]);
  }

  return Math.min(1, totalDrift / 2);
}

/**
 * 文本字段冲突检测器
 */
export class TextDetector {
  private config: TextDetectorConfig;

  constructor(config?: Partial<TextDetectorConfig>) {
    this.config = {
      warningThreshold: config?.warningThreshold ?? 0.3,
      criticalThreshold: config?.criticalThreshold ?? 0.6,
    };
  }

  /**
   * 设置阈值
   */
  setThresholds(warning: number, critical: number): void {
    this.config.warningThreshold = warning;
    this.config.criticalThreshold = critical;
  }

  /**
   * 分析两个文本字段的分布差异
   */
  analyze(sourceField: FieldInfo, targetField: FieldInfo): TextAnalysisResult {
    // 提取文本长度
    const sourceLengths = extractTextLengths(sourceField);
    const targetLengths = extractTextLengths(targetField);

    // 提取模式类型
    const sourcePatterns = extractPatternTypes(sourceField);
    const targetPatterns = extractPatternTypes(targetField);

    // 如果没有足够数据，返回无冲突
    if (sourceLengths.length === 0 && targetLengths.length === 0 &&
        sourcePatterns.size === 0 && targetPatterns.size === 0) {
      return this.createNoConflictResult(sourceField, targetField);
    }

    // 计算各项指标
    const avgLengthDiff = calculateAvgLengthDiff(sourceLengths, targetLengths);
    const maxLengthDiff = calculateMaxLengthDiff(sourceLengths, targetLengths);
    const patternOverlap = calculatePatternOverlap(sourcePatterns, targetPatterns);
    const lengthDistDrift = calculateLengthDistDrift(sourceLengths, targetLengths);

    // 综合漂移分数
    const driftScore = Math.min(1, Math.max(0,
      avgLengthDiff * 0.3 +
      maxLengthDiff * 0.2 +
      (1 - patternOverlap) * 0.3 +
      lengthDistDrift * 0.2
    ));

    // 确定冲突级别
    let severity: ConflictSeverity;
    if (driftScore > this.config.criticalThreshold) {
      severity = 'critical';
    } else if (driftScore > this.config.warningThreshold) {
      severity = 'warning';
    } else {
      severity = 'info';
    }

    // 生成描述
    const description = this.generateDescription(
      sourceField, targetField,
      {
        avgLengthDiff,
        maxLengthDiff,
        sourcePatternTypes: [...sourcePatterns],
        targetPatternTypes: [...targetPatterns],
        patternOverlap,
        lengthDistDrift,
      }
    );

    const detail: ConflictDetail = {
      type: 'text',
      description,
      sourceValue: this.summarizeField(sourceField, sourceLengths, sourcePatterns),
      targetValue: this.summarizeField(targetField, targetLengths, targetPatterns),
      metrics: {
        avgLengthDiff,
        maxLengthDiff,
        patternOverlap,
        lengthDistDrift,
      },
    };

    return { driftScore, severity, detail };
  }

  /**
   * 生成冲突描述
   */
  private generateDescription(
    sourceField: FieldInfo,
    targetField: FieldInfo,
    metrics: TextDiffMetrics
  ): string {
    const parts: string[] = [];

    // 长度差异
    if (metrics.avgLengthDiff > 0.3) {
      parts.push(`平均长度差异显著(${Math.round(metrics.avgLengthDiff * 100)}%)`);
    }

    // 模式类型差异
    if (metrics.sourcePatternTypes.length > 0 || metrics.targetPatternTypes.length > 0) {
      const common = metrics.sourcePatternTypes.filter(p => metrics.targetPatternTypes.includes(p));
      const onlySource = metrics.sourcePatternTypes.filter(p => !metrics.targetPatternTypes.includes(p));
      const onlyTarget = metrics.targetPatternTypes.filter(p => !metrics.sourcePatternTypes.includes(p));

      if (onlySource.length > 0 || onlyTarget.length > 0) {
        parts.push(`特殊格式类型有差异：源有${metrics.sourcePatternTypes.join(',') || '无'}，目标有${metrics.targetPatternTypes.join(',') || '无'}`);
      }
    }

    // 长度分布漂移
    if (metrics.lengthDistDrift > 0.4) {
      parts.push(`长度分布漂移明显(${Math.round(metrics.lengthDistDrift * 100)}%)`);
    }

    if (parts.length === 0) {
      return '文本长度和格式基本一致';
    }

    return parts.join('；');
  }

  /**
   * 汇总字段文本特征
   */
  private summarizeField(field: FieldInfo, lengths: number[], patterns: Set<string>): string {
    const parts: string[] = [];

    if (lengths.length > 0) {
      const avg = lengths.reduce((s, l) => s + l, 0) / lengths.length;
      const max = Math.max(...lengths);
      parts.push(`平均长度=${avg.toFixed(1)}, 最大=${max}`);
    } else if (field.avgLength !== undefined) {
      parts.push(`平均长度=${field.avgLength.toFixed(1)}`);
    }

    if (patterns.size > 0) {
      const patternDescs = [...patterns].map(p => {
        const pt = PATTERN_TYPES.find(t => t.name === p);
        return pt ? pt.description : p;
      });
      parts.push(`含格式：${patternDescs.join(',')}`);
    } else if (field.patternType) {
      parts.push(`格式类型：${field.patternType}`);
    }

    return parts.length > 0 ? parts.join(', ') : '无文本特征';
  }

  /**
   * 创建无冲突结果
   */
  private createNoConflictResult(sourceField: FieldInfo, targetField: FieldInfo): TextAnalysisResult {
    const detail: ConflictDetail = {
      type: 'text',
      description: '无足够文本数据进行分析',
      sourceValue: this.summarizeField(sourceField, [], new Set()),
      targetValue: this.summarizeField(targetField, [], new Set()),
      metrics: {},
    };

    return {
      driftScore: 0,
      severity: 'info',
      detail,
    };
  }
}