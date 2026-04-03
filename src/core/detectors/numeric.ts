/**
 * 数值字段语义冲突检测引擎
 * 使用 KS 检验、均值/标准差差异、值域重叠度检测数值字段分布差异
 */

import { FieldInfo, ConflictDetail, ConflictSeverity } from '../../types';

export interface NumericDetectorConfig {
  warningThreshold: number;   // 漂移分数 > 此值为警告 (默认 0.3)
  criticalThreshold: number;  // 漂移分数 > 此值为严重冲突 (默认 0.6)
}

export interface NumericAnalysisResult {
  driftScore: number;           // 综合漂移分数 (0-1)
  severity: ConflictSeverity;   // 冲突级别
  detail: ConflictDetail;       // 冲突详情
}

/**
 * 从 FieldInfo 中提取数值数组
 */
function extractNumericValues(field: FieldInfo): number[] {
  if (field.dataType !== 'number') return [];
  if (!field.numericRange) return [];

  // 如果有样本值，使用样本值
  if (field.sampleValues && field.sampleValues.length > 0) {
    return field.sampleValues
      .map(v => parseFloat(v))
      .filter(v => !isNaN(v));
  }

  return [];
}

/**
 * 计算数组的均值
 */
function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((sum, v) => sum + v, 0) / arr.length;
}

/**
 * 计算数组的标准差
 */
function stdDev(arr: number[]): number {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  const variance = arr.reduce((sum, v) => sum + Math.pow(v - m, 2), 0) / (arr.length - 1);
  return Math.sqrt(variance);
}

/**
 * 计算数组的中位数
 */
function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * 计算数组的最小值
 */
function min(arr: number[]): number {
  if (arr.length === 0) return 0;
  return Math.min(...arr);
}

/**
 * 计算数组的最大值
 */
function max(arr: number[]): number {
  if (arr.length === 0) return 0;
  return Math.max(...arr);
}

/**
 * Kolmogorov-Smirnov 检验
 * 比较两组数值分布的差异
 * 返回 KS 统计量 (0-1，越大表示差异越大)
 */
function ksTest(arr1: number[], arr2: number[]): number {
  if (arr1.length === 0 || arr2.length === 0) return 0;

  const sorted1 = [...arr1].sort((a, b) => a - b);
  const sorted2 = [...arr2].sort((a, b) => a - b);

  // 获取所有唯一值并排序
  const allValues = new Set<number>();
  for (const v of arr1) allValues.add(v);
  for (const v of arr2) allValues.add(v);
  const sortedValues = [...allValues].sort((a, b) => a - b);

  // 计算最大垂直距离
  let maxDist = 0;
  for (const v of sortedValues) {
    // ECDF(v) = fraction of values <= v
    const p1 = sorted1.filter(x => x <= v).length / sorted1.length;
    const p2 = sorted2.filter(x => x <= v).length / sorted2.length;
    const dist = Math.abs(p1 - p2);
    if (dist > maxDist) maxDist = dist;
  }

  return maxDist;
}

/**
 * 计算均值差异 (归一化)
 */
function meanDiff(arr1: number[], arr2: number[]): number {
  const m1 = mean(arr1);
  const m2 = mean(arr2);
  const range = Math.max(max(arr1), max(arr2)) - Math.min(min(arr1), min(arr2));
  if (range === 0) return 0;
  return Math.abs(m1 - m2) / range;
}

/**
 * 计算标准差差异 (归一化)
 */
function stdDiff(arr1: number[], arr2: number[]): number {
  const s1 = stdDev(arr1);
  const s2 = stdDev(arr2);
  const range = Math.max(max(arr1), max(arr2)) - Math.min(min(arr1), min(arr2));
  if (range === 0) return 0;
  return Math.abs(s1 - s2) / range;
}

/**
 * 计算值域重叠度
 * 重叠度 = 重叠区间长度 / 总体区间长度
 */
function rangeOverlap(arr1: number[], arr2: number[]): number {
  const min1 = min(arr1), max1 = max(arr1);
  const min2 = min(arr2), max2 = max(arr2);

  if (max1 < min2 || max2 < min1) {
    // 无重叠
    return 0;
  }

  const overlapMin = Math.max(min1, min2);
  const overlapMax = Math.min(max1, max2);
  const overlapLen = Math.max(0, overlapMax - overlapMin);

  const totalRange = Math.max(max1, max2) - Math.min(min1, min2);
  if (totalRange === 0) return 1;

  return overlapLen / totalRange;
}

/**
 * 数值字段冲突检测器
 */
export class NumericDetector {
  private config: NumericDetectorConfig;

  constructor(config?: Partial<NumericDetectorConfig>) {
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
   * 分析两个数值字段的分布差异
   */
  analyze(sourceField: FieldInfo, targetField: FieldInfo): NumericAnalysisResult {
    const sourceValues = extractNumericValues(sourceField);
    const targetValues = extractNumericValues(targetField);

    // 如果无法提取数值，返回无冲突
    if (sourceValues.length === 0 || targetValues.length === 0) {
      return this.createNoConflictResult(sourceField, targetField);
    }

    // 计算各项指标
    const ksStatistic = ksTest(sourceValues, targetValues);
    const meanDifference = meanDiff(sourceValues, targetValues);
    const stdDifference = stdDiff(sourceValues, targetValues);
    const rangeOverlapValue = rangeOverlap(sourceValues, targetValues);

    // 综合漂移分数 (加权平均)
    // KS 检验权重 50%，均值差异 20%，标准差差异 15%，值域重叠度 15%
    const driftScore = Math.min(1, Math.max(0,
      ksStatistic * 0.50 +
      meanDifference * 0.20 +
      stdDifference * 0.15 +
      (1 - rangeOverlapValue) * 0.15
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
    const description = this.generateDescription(sourceField, targetField, {
      ksStatistic,
      meanDiff: meanDifference,
      stdDiff: stdDifference,
      rangeOverlap: rangeOverlapValue,
    });

    const detail: ConflictDetail = {
      type: 'numeric',
      description,
      sourceValue: this.summarizeField(sourceField, sourceValues),
      targetValue: this.summarizeField(targetField, targetValues),
      metrics: {
        ksStatistic,
        meanDiff: meanDifference,
        stdDiff: stdDifference,
        rangeOverlap: rangeOverlapValue,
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
    metrics: { ksStatistic: number; meanDiff: number; stdDiff: number; rangeOverlap: number }
  ): string {
    const parts: string[] = [];

    if (metrics.ksStatistic > 0.3) {
      parts.push(`KS检验显示分布差异显著(KS=${metrics.ksStatistic.toFixed(3)})`);
    }

    if (metrics.meanDiff > 0.2) {
      const srcMean = sourceField.numericRange?.mean ?? 0;
      const tgtMean = targetField.numericRange?.mean ?? 0;
      const diff = tgtMean - srcMean;
      const sign = diff >= 0 ? '偏高' : '偏低';
      parts.push(`均值${sign}${Math.abs(diff).toFixed(2)}`);
    }

    if (metrics.rangeOverlap < 0.5) {
      parts.push(`值域重叠度仅${(metrics.rangeOverlap * 100).toFixed(1)}%`);
    }

    if (metrics.stdDiff > 0.3) {
      parts.push('标准差差异明显');
    }

    if (parts.length === 0) {
      return `数值分布基本一致，漂移分数=${metrics.ksStatistic.toFixed(3)}`;
    }

    return parts.join('；');
  }

  /**
   * 汇总字段值特征
   */
  private summarizeField(field: FieldInfo, values: number[]): string {
    const range = field.numericRange;
    if (!range) {
      return `${values.length}个样本值`;
    }
    return `均值=${range.mean.toFixed(2)}，标准差=${range.stdDev.toFixed(2)}，范围[${range.min.toFixed(2)}, ${range.max.toFixed(2)}]`;
  }

  /**
   * 创建无冲突结果
   */
  private createNoConflictResult(sourceField: FieldInfo, targetField: FieldInfo): NumericAnalysisResult {
    const detail: ConflictDetail = {
      type: 'numeric',
      description: '无足够数值数据进行分析',
      sourceValue: this.summarizeField(sourceField, []),
      targetValue: this.summarizeField(targetField, []),
      metrics: {},
    };

    return {
      driftScore: 0,
      severity: 'info',
      detail,
    };
  }
}
