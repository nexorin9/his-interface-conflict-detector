/**
 * 枚举字段语义冲突检测引擎
 * 使用 IoU、枚举值偏移方向、完全冲突检测发现枚举字段分布差异
 */

import { FieldInfo, ConflictDetail, ConflictSeverity } from '../../types';

export interface EnumDetectorConfig {
  warningThreshold: number;   // 漂移分数 > 此值为警告 (默认 0.3)
  criticalThreshold: number;  // 漂移分数 > 此值为严重冲突 (默认 0.6)
}

export interface EnumAnalysisResult {
  driftScore: number;           // 综合漂移分数 (0-1)
  severity: ConflictSeverity;   // 冲突级别
  detail: ConflictDetail;       // 冲突详情
}

export interface EnumDiffMetrics {
  iou: number;                        // 枚举值重叠度 (Intersection over Union)
  sourceOnlyValues: string[];          // 仅在源系统中存在的枚举值
  targetOnlyValues: string[];         // 仅在目标系统中存在的枚举值
  commonValues: string[];             // 两系统共有的枚举值
  valueOffset: {                       // 枚举值偏移方向
    increased: string[];               // 在目标中占比增加的值
    decreased: string[];               // 在目标中占比减少的值
    new: string[];                     // 目标中新增的值（源中没有）
    removed: string[];                 // 目标中消失的值（源中有）
  };
  distributionDrift: number;           // 分布漂移分数（对共有值计算）
}

/**
 * 计算两个集合的交集大小
 */
function intersectionSize<T>(set1: Set<T>, set2: Set<T>): number {
  let count = 0;
  for (const item of set1) {
    if (set2.has(item)) count++;
  }
  return count;
}

/**
 * 计算两个集合的并集大小
 */
function unionSize<T>(set1: Set<T>, set2: Set<T>): number {
  return set1.size + set2.size - intersectionSize(set1, set2);
}

/**
 * 计算 Intersection over Union (IoU)
 * IoU = |A ∩ B| / |A ∪ B|
 */
function calculateIoU(set1: Set<string>, set2: Set<string>): number {
  if (set1.size === 0 && set2.size === 0) return 1;
  if (set1.size === 0 || set2.size === 0) return 0;

  const inter = intersectionSize(set1, set2);
  const union = unionSize(set1, set2);
  return inter / union;
}

/**
 * 从 FieldInfo 中提取枚举值集合
 */
function extractEnumValues(field: FieldInfo): Set<string> {
  if (field.dataType !== 'enum') return new Set();
  if (!field.enumDistribution || field.enumDistribution.length === 0) return new Set();

  return new Set(field.enumDistribution.map(e => e.value));
}

/**
 * 计算枚举值偏移方向
 */
function calculateValueOffset(
  sourceField: FieldInfo,
  targetField: FieldInfo
): EnumDiffMetrics['valueOffset'] {
  const sourceDist = new Map(
    (sourceField.enumDistribution || []).map(e => [e.value, e.percentage])
  );
  const targetDist = new Map(
    (targetField.enumDistribution || []).map(e => [e.value, e.percentage])
  );

  const sourceValues = new Set(sourceDist.keys());
  const targetValues = new Set(targetDist.keys());

  const increased: string[] = [];
  const decreased: string[] = [];
  const newValues: string[] = [];
  const removed: string[] = [];

  const threshold = 0.05; // 5% 阈值

  // 检查目标中新增的值
  for (const v of targetValues) {
    if (!sourceValues.has(v)) {
      newValues.push(v);
    }
  }

  // 检查源中消失的值
  for (const v of sourceValues) {
    if (!targetValues.has(v)) {
      removed.push(v);
    }
  }

  // 检查共有值的偏移
  for (const v of sourceValues) {
    if (targetValues.has(v)) {
      const srcPct = sourceDist.get(v) || 0;
      const tgtPct = targetDist.get(v) || 0;
      const diff = tgtPct - srcPct;

      if (diff > threshold) {
        increased.push(v);
      } else if (diff < -threshold) {
        decreased.push(v);
      }
    }
  }

  return { increased, decreased, new: newValues, removed };
}

/**
 * 计算分布漂移分数（基于共有值的分布差异）
 */
function calculateDistributionDrift(
  sourceField: FieldInfo,
  targetField: FieldInfo
): number {
  const sourceDist = sourceField.enumDistribution || [];
  const targetDist = targetField.enumDistribution || [];

  if (sourceDist.length === 0 || targetDist.length === 0) return 0;

  const sourceMap = new Map(sourceDist.map(e => [e.value, e.percentage]));
  const targetMap = new Map(targetDist.map(e => [e.value, e.percentage]));

  // 只考虑共有值
  let totalDrift = 0;
  let count = 0;

  for (const [value, srcPct] of sourceMap) {
    if (targetMap.has(value)) {
      const tgtPct = targetMap.get(value) || 0;
      totalDrift += Math.abs(srcPct - tgtPct);
      count++;
    }
  }

  // 归一化：最大可能的总差异是 2（所有值完全相反）
  return count > 0 ? Math.min(1, totalDrift / 2) : 0;
}

/**
 * 枚举字段冲突检测器
 */
export class EnumDetector {
  private config: EnumDetectorConfig;

  constructor(config?: Partial<EnumDetectorConfig>) {
    this.config = {
      warningThreshold: config?.warningThreshold ?? 0.25,
      criticalThreshold: config?.criticalThreshold ?? 0.5,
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
   * 分析两个枚举字段的分布差异
   */
  analyze(sourceField: FieldInfo, targetField: FieldInfo): EnumAnalysisResult {
    const sourceValues = extractEnumValues(sourceField);
    const targetValues = extractEnumValues(targetField);

    // 如果无法提取枚举值，返回无冲突
    if (sourceValues.size === 0 || targetValues.size === 0) {
      return this.createNoConflictResult(sourceField, targetField);
    }

    // 计算 IoU
    const iou = calculateIoU(sourceValues, targetValues);

    // 计算枚举值偏移方向
    const valueOffset = calculateValueOffset(sourceField, targetField);

    // 计算分布漂移
    const distributionDrift = calculateDistributionDrift(sourceField, targetField);

    // 识别仅在一方存在的值
    const sourceOnlyValues: string[] = [];
    const targetOnlyValues: string[] = [];
    const commonValues: string[] = [];

    for (const v of sourceValues) {
      if (!targetValues.has(v)) {
        sourceOnlyValues.push(v);
      } else {
        commonValues.push(v);
      }
    }

    for (const v of targetValues) {
      if (!sourceValues.has(v)) {
        targetOnlyValues.push(v);
      }
    }

    // 综合漂移分数计算
    // 使用 Math.max 确保 IoU 和分布漂移都得到适当考虑
    // IoU=1 时，分布漂移应主导；IoU=0 时，IoU 应主导
    const iouComponent = 1 - iou;
    const driftScore = Math.min(1, Math.max(
      iouComponent * 0.85,
      distributionDrift * 1.55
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
      sourceField,
      targetField,
      {
        iou,
        sourceOnlyValues,
        targetOnlyValues,
        commonValues,
        valueOffset,
        distributionDrift,
      }
    );

    const detail: ConflictDetail = {
      type: 'enum',
      description,
      sourceValue: this.summarizeField(sourceField),
      targetValue: this.summarizeField(targetField),
      metrics: {
        iou,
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
    metrics: EnumDiffMetrics
  ): string {
    const parts: string[] = [];

    // IoU 描述
    if (metrics.iou < 0.3) {
      parts.push(`枚举值重叠度仅${(metrics.iou * 100).toFixed(1)}%（IoU）`);
    } else if (metrics.iou < 0.7) {
      parts.push(`枚举值重叠度${(metrics.iou * 100).toFixed(1)}%`);
    }

    // 完全冲突检测
    if (metrics.sourceOnlyValues.length > 0 && metrics.targetOnlyValues.length > 0 &&
        metrics.commonValues.length === 0) {
      parts.push('枚举值集合完全不同（完全冲突）');
      parts.push(`源系统独有值: ${metrics.sourceOnlyValues.slice(0, 5).join(', ')}${metrics.sourceOnlyValues.length > 5 ? '...' : ''}`);
      parts.push(`目标系统独有值: ${metrics.targetOnlyValues.slice(0, 5).join(', ')}${metrics.targetOnlyValues.length > 5 ? '...' : ''}`);
      return parts.join('；');
    }

    // 值集合差异
    if (metrics.sourceOnlyValues.length > 0) {
      parts.push(`源系统独有值: ${metrics.sourceOnlyValues.slice(0, 3).join(', ')}${metrics.sourceOnlyValues.length > 3 ? '...' : ''}`);
    }

    if (metrics.targetOnlyValues.length > 0) {
      parts.push(`目标系统独有值: ${metrics.targetOnlyValues.slice(0, 3).join(', ')}${metrics.targetOnlyValues.length > 3 ? '...' : ''}`);
    }

    // 偏移方向
    if (metrics.valueOffset.increased.length > 0) {
      parts.push(`占比增加的值: ${metrics.valueOffset.increased.slice(0, 3).join(', ')}${metrics.valueOffset.increased.length > 3 ? '...' : ''}`);
    }

    if (metrics.valueOffset.decreased.length > 0) {
      parts.push(`占比减少的值: ${metrics.valueOffset.decreased.slice(0, 3).join(', ')}${metrics.valueOffset.decreased.length > 3 ? '...' : ''}`);
    }

    if (parts.length === 0) {
      return `枚举分布基本一致，漂移分数=${metrics.distributionDrift.toFixed(3)}`;
    }

    return parts.join('；');
  }

  /**
   * 汇总字段枚举特征
   */
  private summarizeField(field: FieldInfo): string {
    const dist = field.enumDistribution;
    if (!dist || dist.length === 0) {
      return `${field.uniqueCount}个唯一值`;
    }

    const topValues = dist
      .sort((a, b) => b.percentage - a.percentage)
      .slice(0, 3)
      .map(e => `${e.value}(${(e.percentage * 100).toFixed(1)}%)`)
      .join(', ');

    return `${field.uniqueCount}个枚举值，TOP: ${topValues}`;
  }

  /**
   * 创建无冲突结果
   */
  private createNoConflictResult(sourceField: FieldInfo, targetField: FieldInfo): EnumAnalysisResult {
    const detail: ConflictDetail = {
      type: 'enum',
      description: '无足够枚举数据进行分析',
      sourceValue: this.summarizeField(sourceField),
      targetValue: this.summarizeField(targetField),
      metrics: {},
    };

    return {
      driftScore: 0,
      severity: 'info',
      detail,
    };
  }
}