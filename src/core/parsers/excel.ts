/**
 * Excel 文件解析器
 * 使用 xlsx 解析 .xlsx/.xls 文件，自动检测字段类型，构建字段元数据
 */

import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import {
  FieldInfo,
  FieldDataType,
  DataRecord,
  SystemDataset,
  EnumValueDistribution,
  NumericRange,
} from '../../types';

// 日期格式模式
const DATE_PATTERNS = [
  { pattern: /^\d{4}-\d{2}-\d{2}$/, format: 'YYYY-MM-DD' },
  { pattern: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/, format: 'ISO8601' },
  { pattern: /^\d{4}\/\d{2}\/\d{2}$/, format: 'YYYY/MM/DD' },
  { pattern: /^\d{2}\/\d{2}\/\d{4}$/, format: 'MM/DD/YYYY' },
  { pattern: /^\d{8}$/, format: 'YYYYMMDD' },
];

// 特殊格式模式
const PATTERN_TYPES: Array<{ pattern: RegExp; type: string }> = [
  { pattern: /^1[3-9]\d{9}$/, type: 'phone' },
  { pattern: /^\d{17}[\dXx]$/, type: 'idcard' },
  { pattern: /^[\d\.]+\.\d{2}$/, type: 'currency' },
];

/**
 * 检测单个值的字段类型
 */
function detectFieldType(values: unknown[]): FieldDataType {
  const nonNullValues = values.filter((v) => v !== null && v !== undefined && v !== '');
  if (nonNullValues.length === 0) return 'unknown';

  // 尝试数值
  const numericCount = nonNullValues.filter((v) => !isNaN(Number(v))).length;
  if (numericCount / nonNullValues.length > 0.8) return 'number';

  // 尝试日期
  const dateCount = nonNullValues.filter((v) => {
    const str = String(v);
    return DATE_PATTERNS.some((p) => p.pattern.test(str)) || !isNaN(Date.parse(str));
  }).length;
  if (dateCount / nonNullValues.length > 0.8) return 'date';

  // 检查枚举（唯一值数量 <= 总数的 20% 视为枚举）
  const uniqueValues = new Set(nonNullValues.map((v) => String(v)));
  if (uniqueValues.size <= nonNullValues.length * 0.2 && uniqueValues.size <= 50) {
    return 'enum';
  }

  // 检查布尔值
  const boolValues = new Set(nonNullValues.map((v) => String(v).toLowerCase()));
  if (['true', 'false', '0', '1', 'yes', 'no'].some((v) => boolValues.has(v)) && boolValues.size <= 2) {
    return 'enum';
  }

  return 'string';
}

/**
 * 检测日期格式
 */
function detectDateFormat(value: string): string {
  for (const dp of DATE_PATTERNS) {
    if (dp.pattern.test(value)) return dp.format;
  }
  return 'unknown';
}

/**
 * 检测特殊格式
 */
function detectPattern(value: string): { hasPattern: boolean; patternType?: string } {
  for (const pt of PATTERN_TYPES) {
    if (pt.pattern.test(value)) return { hasPattern: true, patternType: pt.type };
  }
  return { hasPattern: false };
}

/**
 * 计算数值字段统计信息
 */
function computeNumericStats(values: number[]): NumericRange {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  const mean = sum / n;
  const variance = sorted.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / n;
  const stdDev = Math.sqrt(variance);
  const median = n % 2 === 0 ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2 : sorted[Math.floor(n / 2)];

  return {
    min: sorted[0],
    max: sorted[n - 1],
    mean,
    stdDev,
    median,
  };
}

/**
 * 计算枚举值分布
 */
function computeEnumDistribution(values: string[]): EnumValueDistribution[] {
  const counts: Record<string, number> = {};
  for (const v of values) {
    counts[v] = (counts[v] || 0) + 1;
  }
  const total = values.length;
  return Object.entries(counts)
    .map(([value, count]) => ({ value, count, percentage: count / total }))
    .sort((a, b) => b.count - a.count);
}

/**
 * 构建单个字段的元信息
 */
function buildFieldInfo(
  fieldName: string,
  values: unknown[],
  totalCount: number
): FieldInfo {
  const nonNullValues = values.filter((v) => v !== null && v !== undefined && v !== '');
  const nullCount = totalCount - nonNullValues.length;
  const dataType = detectFieldType(values);
  const uniqueValues = [...new Set(nonNullValues.map((v) => String(v)))];

  const fieldInfo: FieldInfo = {
    fieldName,
    dataType,
    totalCount,
    nullCount,
    nullRate: nullCount / totalCount,
    uniqueCount: uniqueValues.length,
    sampleValues: nonNullValues.slice(0, 10).map((v) => String(v)),
  };

  if (dataType === 'number') {
    const numericValues = nonNullValues.map((v) => Number(v)).filter((v) => !isNaN(v));
    fieldInfo.numericRange = computeNumericStats(numericValues);
  } else if (dataType === 'enum') {
    fieldInfo.enumDistribution = computeEnumDistribution(nonNullValues.map((v) => String(v)));
  } else if (dataType === 'date') {
    const dateValues = nonNullValues.map((v) => String(v));
    const formats = dateValues.map(detectDateFormat);
    const formatCounts: Record<string, number> = {};
    for (const f of formats) {
      formatCounts[f] = (formatCounts[f] || 0) + 1;
    }
    const mainFormat = Object.entries(formatCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'unknown';

    const parsedDates = dateValues
      .map((v) => new Date(v).getTime())
      .filter((v) => !isNaN(v))
      .sort((a, b) => a - b);
    fieldInfo.dateFormat = mainFormat;
    if (parsedDates.length > 0) {
      fieldInfo.dateRange = {
        min: new Date(parsedDates[0]).toISOString(),
        max: new Date(parsedDates[parsedDates.length - 1]).toISOString(),
      };
    }
  } else if (dataType === 'string') {
    const lengths = nonNullValues.map((v) => String(v).length);
    fieldInfo.avgLength = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    fieldInfo.maxLength = Math.max(...lengths);

    // 检测特殊格式
    const firstWithValue = nonNullValues.find((v) => detectPattern(String(v)).hasPattern);
    if (firstWithValue) {
      const detected = detectPattern(String(firstWithValue));
      if (detected.hasPattern) {
        fieldInfo.hasPattern = true;
        fieldInfo.patternType = detected.patternType;
      }
    }
  }

  return fieldInfo;
}

/**
 * 解析 Excel 文件
 * @param filePath Excel 文件路径
 * @param options 解析选项
 * @returns Promise<SystemDataset>
 */
export async function parseExcel(
  filePath: string,
  options: {
    systemName?: string;
    maxSamples?: number;
    sheetName?: string;
  } = {}
): Promise<SystemDataset> {
  const { systemName, maxSamples = 10000, sheetName } = options;

  // 从文件名推断系统名
  const inferredSystemName =
    systemName ||
    path.basename(filePath, path.extname(filePath)).replace(/[_\-]?\d+$/, '');

  // 读取 Excel 文件
  const workbook = XLSX.readFile(filePath);

  // 选择工作表
  let worksheet: XLSX.WorkSheet;
  if (sheetName && workbook.SheetNames.includes(sheetName)) {
    worksheet = workbook.Sheets[sheetName];
  } else {
    // 默认选择第一个工作表
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error(`Excel 文件没有工作表: ${filePath}`);
    }
    worksheet = workbook.Sheets[firstSheetName];
  }

  // 转换为 JSON
  const rawData = XLSX.utils.sheet_to_json<DataRecord>(worksheet, {
    defval: null,  // 默认值为 null
    raw: false,    // 尝试转换值为原始类型
  });

  if (rawData.length === 0) {
    throw new Error(`Excel 文件无数据: ${filePath}`);
  }

  // 获取字段名
  const fields = Object.keys(rawData[0]);

  // 采样处理
  const sampledRecords = rawData.slice(0, Math.min(rawData.length, maxSamples));

  // 构建每个字段的取值数组
  const fieldValues: Record<string, unknown[]> = {};
  for (const field of fields) {
    fieldValues[field] = [];
  }

  for (const record of sampledRecords) {
    for (const field of fields) {
      fieldValues[field].push(record[field] ?? null);
    }
  }

  // 构建字段信息
  const fieldInfos: FieldInfo[] = fields.map((fieldName) =>
    buildFieldInfo(fieldName, fieldValues[fieldName], rawData.length)
  );

  const dataset: SystemDataset = {
    systemName: inferredSystemName,
    filePath,
    fileType: 'excel',
    totalRecords: rawData.length,
    fields: fieldInfos,
    records: rawData,
    loadedAt: new Date().toISOString(),
  };

  return dataset;
}

export default { parseExcel };
