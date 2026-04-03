/**
 * HIS 接口方言冲突检测器 - 核心类型定义
 */

// 字段数据类型枚举
export type FieldDataType = 'string' | 'number' | 'date' | 'enum' | 'boolean' | 'unknown';

// 枚举值分布
export interface EnumValueDistribution {
  value: string;
  count: number;
  percentage: number;
}

// 数值范围
export interface NumericRange {
  min: number;
  max: number;
  mean: number;
  stdDev: number;
  median: number;
}

// 字段信息
export interface FieldInfo {
  fieldName: string;                    // 字段名
  dataType: FieldDataType;               // 数据类型
  totalCount: number;                    // 总记录数
  nullCount: number;                     // 空值数
  nullRate: number;                      // 空值率
  uniqueCount: number;                   // 唯一值数量
  // 数值类型特有
  numericRange?: NumericRange;           // 数值范围
  // 枚举类型特有
  enumDistribution?: EnumValueDistribution[];  // 枚举值分布
  // 文本类型特有
  avgLength?: number;                    // 平均文本长度
  maxLength?: number;                    // 最大文本长度
  hasPattern?: boolean;                  // 是否包含特殊格式
  patternType?: string;                  // 特殊格式类型（如 phone, idcard）
  // 日期类型特有
  dateFormat?: string;                   // 日期格式
  dateRange?: { min: string; max: string };  // 日期范围
  // 样本值
  sampleValues: string[];                // 样本值（前10个）
}

// 单条数据记录
export interface DataRecord {
  [fieldName: string]: unknown;
}

// 系统数据集
export interface SystemDataset {
  systemName: string;                    // 系统名称（如 HIS, EMR, LIS）
  filePath: string;                      // 数据源文件路径
  fileType: 'csv' | 'json' | 'excel';   // 文件类型
  totalRecords: number;                  // 总记录数
  fields: FieldInfo[];                   // 字段列表
  records: DataRecord[];                 // 数据记录（原始数据）
  loadedAt: string;                      // 加载时间
}

// 冲突级别
export type ConflictSeverity = 'critical' | 'warning' | 'info';

// 冲突详情
export interface ConflictDetail {
  type: 'numeric' | 'enum' | 'date' | 'text';  // 冲突类型
  description: string;                   // 冲突描述
  sourceValue: string;                   // 源字段值特征
  targetValue: string;                   // 目标字段值特征
  // 冲突指标（各类型通用 + 特有）
  metrics?: {
    // 数值/枚举通用
    ksStatistic?: number;                // KS 统计量
    iou?: number;                        // 枚举值重叠度 (Intersection over Union)
    meanDiff?: number;                   // 均值差异
    stdDiff?: number;                    // 标准差差异
    rangeOverlap?: number;                // 值域重叠度
    // 日期类型特有
    formatInconsistency?: number;         // 格式不一致度
    // 文本类型特有
    avgLengthDiff?: number;              // 平均长度差异
    maxLengthDiff?: number;              // 最大长度差异
    patternOverlap?: number;             // 模式重叠度
    lengthDistDrift?: number;             // 长度分布漂移
  };
}

// 字段配对结果
export interface FieldPair {
  sourceField: string;                   // 源字段名
  targetField: string;                   // 目标字段名
  sourceSystem: string;                  // 源系统名
  targetSystem: string;                  // 目标系统名
  matchType: 'exact' | 'fuzzy' | 'whitelist';  // 匹配类型
  similarity?: number;                   // 相似度分数 (0-1)
  driftScore: number;                    // 漂移分数 (0-1)
  severity: ConflictSeverity;             // 冲突级别
  conflictDetail?: ConflictDetail;       // 冲突详情
}

// 血缘节点
export interface LineageNode {
  id: string;                            // 节点ID
  type: 'system' | 'field';              // 节点类型
  name: string;                          // 节点名称
  systemName?: string;                    // 所属系统（field 类型时）
  fieldType?: FieldDataType;              // 字段类型（field 类型时）
}

// 血缘边
export interface LineageEdge {
  id: string;                            // 边ID
  source: string;                        // 源节点ID
  target: string;                        // 目标节点ID
  label?: string;                        // 边标签（如 "接口同步"）
}

// 字段血缘图
export interface LineageGraph {
  nodes: LineageNode[];                 // 节点列表
  edges: LineageEdge[];                  // 边列表
}

// 统计总览
export interface ConflictSummary {
  totalFieldPairs: number;               // 总配对字段数
  matchedPairs: number;                  // 已匹配字段数
  unmatchedFields: number;               // 未匹配字段数
  whitelistPairs: number;                // 白名单配对数
  conflictsBySeverity: {
    critical: number;                    // 严重冲突数
    warning: number;                     // 警告数
    info: number;                        // 提示数
  };
  conflictsByType: {
    numeric: number;                     // 数值类型冲突
    enum: number;                        // 枚举类型冲突
    date: number;                        // 日期类型冲突
    text: number;                        // 文本类型冲突
  };
  avgDriftScore: number;                 // 平均漂移分数
}

// 冲突报告
export interface ConflictReport {
  generatedAt: string;                    // 生成时间
  sourceSystem: string;                  // 源系统名
  targetSystem: string;                  // 目标系统名
  summary: ConflictSummary;              // 统计总览
  fieldPairs: FieldPair[];               // 字段配对列表（含冲突信息）
  lineageGraph: LineageGraph;            // 字段血缘图
  suggestions: string[];                 // 整改建议
}

// 系统关系定义（用于配置）
export interface SystemRelation {
  source: string;                        // 源系统
  target: string;                        // 目标系统
  description?: string;                  // 关系描述
}

// 数据源配置
export interface DataSourceConfig {
  systemName: string;                    // 系统名称
  filePaths: string[];                   // 文件路径列表
}

// 完整分析配置
export interface AnalysisConfig {
  dataSources: DataSourceConfig[];      // 数据源列表
  systemRelations: SystemRelation[];    // 系统关系列表
  severityThreshold: {
    critical: number;                    // 严重冲突阈值
    warning: number;                     // 警告阈值
  };
  matchThreshold: number;                // 匹配阈值
  outputDir: string;                     // 输出目录
  llmEnabled: boolean;                  // 是否启用 LLM 解释
}
