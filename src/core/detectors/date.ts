/**
 * 日期字段语义冲突检测引擎
 * 检测日期格式差异和日期范围差异
 */

import { FieldInfo, ConflictDetail, ConflictSeverity } from '../../types';

export interface DateDetectorConfig {
  warningThreshold: number;   // 漂移分数 > 此值为警告 (默认 0.3)
  criticalThreshold: number;  // 漂移分数 > 此值为严重冲突 (默认 0.6)
}

export interface DateAnalysisResult {
  driftScore: number;           // 综合漂移分数 (0-1)
  severity: ConflictSeverity;     // 冲突级别
  detail: ConflictDetail;        // 冲突详情
}

export interface DateDiffMetrics {
  formatInconsistency: number;   // 格式不一致度 (0-1)
  sourceFormats: string[];      // 源系统日期格式列表
  targetFormats: string[];       // 目标系统日期格式列表
  rangeOverlap: number;          // 日期范围重叠度
  sourceRange: { min: string; max: string };
  targetRange: { min: string; max: string };
  formatMismatch: boolean;       // 是否有格式冲突
}

// 常见日期格式模式
const DATE_FORMAT_PATTERNS = [
  { pattern: /^\d{4}-\d{2}-\d{2}$/, name: 'YYYY-MM-DD' },
  { pattern: /^\d{4}\/\d{2}\/\d{2}$/, name: 'YYYY/MM/DD' },
  { pattern: /^\d{2}\/\d{2}\/\d{4}$/, name: 'MM/DD/YYYY' },
  { pattern: /^\d{2}-\d{2}-\d{4}$/, name: 'DD-MM-YYYY' },
  { pattern: /^\d{8}$/, name: 'YYYYMMDD' },
  { pattern: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/, name: 'ISO8601' },
  { pattern: /^\d{4}年\d{1,2}月\d{1,2}日$/, name: '中文日期' },
];

/**
 * 识别日期字符串的格式
 */
function detectDateFormat(dateStr: string): string {
  if (!dateStr || dateStr.length < 6) return 'unknown';

  for (const { pattern, name } of DATE_FORMAT_PATTERNS) {
    if (pattern.test(dateStr)) {
      return name;
    }
  }

  // 尝试其他模式
  if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(dateStr)) {
    return 'DD-MM-YYYY_or_MM-DD-YYYY';
  }

  return 'unknown';
}

/**
 * 解析日期字符串为 comparable 数字 (用于范围比较)
 * 返回 year*10000 + month*100 + day
 */
function parseDateToComparable(dateStr: string): number | null {
  if (!dateStr) return null;

  // YYYY-MM-DD 或 YYYY/MM/DD
  let match = dateStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (match) {
    return parseInt(match[1]) * 10000 + parseInt(match[2]) * 100 + parseInt(match[3]);
  }

  // YYYYMMDD
  match = dateStr.match(/^(\d{8})$/);
  if (match) {
    return parseInt(match[1]);
  }

  // ISO8601
  match = dateStr.match(/^(\d{4})-\d{2}-\d{2}/);
  if (match) {
    return parseInt(match[1]) * 10000;
  }

  return null;
}

/**
 * 计算两个日期范围的 overlap
 */
function calculateDateRangeOverlap(
  sourceMin: string, sourceMax: string,
  targetMin: string, targetMax: string
): number {
  const srcMinComp = parseDateToComparable(sourceMin);
  const srcMaxComp = parseDateToComparable(sourceMax);
  const tgtMinComp = parseDateToComparable(targetMin);
  const tgtMaxComp = parseDateToComparable(targetMax);

  if (srcMinComp === null || srcMaxComp === null || tgtMinComp === null || tgtMaxComp === null) {
    return 1; // 无法比较，假设无冲突
  }

  if (srcMaxComp < tgtMinComp || tgtMaxComp < srcMinComp) {
    return 0; // 完全不重叠
  }

  const overlapMin = Math.max(srcMinComp, tgtMinComp);
  const overlapMax = Math.min(srcMaxComp, tgtMaxComp);

  const srcRange = srcMaxComp - srcMinComp;
  const tgtRange = tgtMaxComp - tgtMinComp;
  const totalRange = Math.max(srcMaxComp, tgtMaxComp) - Math.min(srcMinComp, tgtMinComp);

  if (totalRange === 0) return 1;

  return Math.max(0, (overlapMax - overlapMin) / totalRange);
}

/**
 * 计算格式不一致度
 */
function calculateFormatInconsistency(sourceFormats: Set<string>, targetFormats: Set<string>): number {
  if (sourceFormats.size === 0 && targetFormats.size === 0) return 0;
  if (sourceFormats.size === 0 || targetFormats.size === 0) return 1;

  // 完全相同的格式
  const sourceUnique = new Set([...sourceFormats].filter(f => !targetFormats.has(f)));
  const targetUnique = new Set([...targetFormats].filter(f => !sourceFormats.has(f)));

  const totalUnique = sourceUnique.size + targetUnique.size;
  const totalFormats = sourceFormats.size + targetFormats.size;

  return Math.min(1, totalUnique / Math.max(4, totalFormats));
}

/**
 * 从 FieldInfo 提取日期格式集合
 */
function extractDateFormats(field: FieldInfo): Set<string> {
  if (field.dataType !== 'date') return new Set();
  if (!field.dateFormat || field.dateFormat === 'unknown') return new Set();

  return new Set([field.dateFormat]);
}

/**
 * 日期字段冲突检测器
 */
export class DateDetector {
  private config: DateDetectorConfig;

  constructor(config?: Partial<DateDetectorConfig>) {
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
   * 分析两个日期字段的格式和范围差异
   */
  analyze(sourceField: FieldInfo, targetField: FieldInfo): DateAnalysisResult {
    // 获取日期格式
    const sourceFormats = extractDateFormats(sourceField);
    const targetFormats = extractDateFormats(targetField);

    // 获取日期范围
    const sourceRange = sourceField.dateRange || { min: '', max: '' };
    const targetRange = targetField.dateRange || { min: '', max: '' };

    // 如果无法提取日期信息，返回无冲突
    if (sourceFormats.size === 0 && targetFormats.size === 0 &&
        !sourceRange.min && !targetRange.min) {
      return this.createNoConflictResult(sourceField, targetField);
    }

    // 计算格式不一致度
    const formatInconsistency = calculateFormatInconsistency(sourceFormats, targetFormats);

    // 计算日期范围重叠度
    let rangeOverlap = 1;
    if (sourceRange.min && sourceRange.max && targetRange.min && targetRange.max) {
      rangeOverlap = calculateDateRangeOverlap(
        sourceRange.min, sourceRange.max,
        targetRange.min, targetRange.max
      );
    }

    // 检测格式不匹配
    const formatMismatch = sourceFormats.size > 0 && targetFormats.size > 0 &&
      ![...sourceFormats].some(f => targetFormats.has(f));

    // 综合漂移分数
    const driftScore = Math.min(1, Math.max(0,
      formatInconsistency * 0.6 +
      (1 - rangeOverlap) * 0.3 +
      (formatMismatch ? 0.2 : 0)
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
      { formatInconsistency, sourceFormats: [...sourceFormats], targetFormats: [...targetFormats],
        rangeOverlap, sourceRange, targetRange, formatMismatch }
    );

    const detail: ConflictDetail = {
      type: 'date',
      description,
      sourceValue: this.summarizeField(sourceField),
      targetValue: this.summarizeField(targetField),
      metrics: {
        formatInconsistency,
        rangeOverlap,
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
    metrics: DateDiffMetrics
  ): string {
    const parts: string[] = [];

    // 格式差异
    if (metrics.sourceFormats.length > 0 && metrics.targetFormats.length > 0) {
      const commonFormats = metrics.sourceFormats.filter(f => metrics.targetFormats.includes(f));
      if (commonFormats.length === 0) {
        parts.push(`日期格式完全不同：源=${metrics.sourceFormats.join(',')}，目标=${metrics.targetFormats.join(',')}`);
      } else if (metrics.formatInconsistency > 0.3) {
        parts.push(`日期格式存在差异：源=${metrics.sourceFormats.join(',')}，目标=${metrics.targetFormats.join(',')}`);
      }
    } else if (metrics.sourceFormats.length > 0) {
      parts.push(`源系统日期格式：${metrics.sourceFormats.join(',')}`);
    } else if (metrics.targetFormats.length > 0) {
      parts.push(`目标系统日期格式：${metrics.targetFormats.join(',')}`);
    }

    // 范围差异
    if (metrics.rangeOverlap < 0.8 && metrics.sourceRange.min && metrics.targetRange.min) {
      parts.push(`日期范围重叠度仅${(metrics.rangeOverlap * 100).toFixed(1)}%`);
      parts.push(`源范围：${metrics.sourceRange.min} ~ ${metrics.sourceRange.max}`);
      parts.push(`目标范围：${metrics.targetRange.min} ~ ${metrics.targetRange.max}`);
    }

    if (parts.length === 0) {
      return '日期格式和范围基本一致';
    }

    return parts.join('；');
  }

  /**
   * 汇总字段日期特征
   */
  private summarizeField(field: FieldInfo): string {
    const parts: string[] = [];

    if (field.dateFormat && field.dateFormat !== 'unknown') {
      parts.push(`格式=${field.dateFormat}`);
    }

    if (field.dateRange && field.dateRange.min) {
      parts.push(`范围=${field.dateRange.min}~${field.dateRange.max}`);
    }

    return parts.length > 0 ? parts.join(', ') : '无日期信息';
  }

  /**
   * 创建无冲突结果
   */
  private createNoConflictResult(sourceField: FieldInfo, targetField: FieldInfo): DateAnalysisResult {
    const detail: ConflictDetail = {
      type: 'date',
      description: '无足够日期数据进行分析',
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