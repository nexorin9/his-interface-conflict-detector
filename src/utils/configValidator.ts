/**
 * 配置文件校验器
 * 在加载配置文件前校验格式，拒绝无效配置
 */

import * as fs from 'fs';
import * as path from 'path';

// 支持的数据文件格式
const SUPPORTED_EXTENSIONS = ['.csv', '.json', '.xlsx', '.xls'];

// 配置验证错误
export interface ValidationError {
  field: string;
  message: string;
  suggestion?: string;
}

// 验证结果
export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

/**
 * 校验配置文件格式
 */
export function validateConfig(configData: unknown): ValidationResult {
  const errors: ValidationError[] = [];

  // 基础类型检查
  if (configData === null || configData === undefined) {
    errors.push({
      field: 'config',
      message: '配置文件不能为空',
      suggestion: '请提供有效的 JSON 配置文件',
    });
    return { valid: false, errors };
  }

  if (typeof configData !== 'object') {
    errors.push({
      field: 'config',
      message: '配置文件格式错误：期望 JSON 对象',
      suggestion: '请检查配置文件是否为有效的 JSON 格式',
    });
    return { valid: false, errors };
  }

  const config = configData as Record<string, unknown>;

  // 校验 dataSources
  const dataSourcesResult = validateDataSources(config.dataSources);
  errors.push(...dataSourcesResult.errors);

  // 校验 systemRelations (可选，但如果有则需校验格式)
  if (config.systemRelations !== undefined) {
    const relationsResult = validateSystemRelations(config.systemRelations);
    errors.push(...relationsResult.errors);
  }

  // 校验 severityThreshold (可选)
  if (config.severityThreshold !== undefined) {
    const thresholdResult = validateSeverityThreshold(config.severityThreshold);
    errors.push(...thresholdResult.errors);
  }

  // 校验 matchThreshold (可选)
  if (config.matchThreshold !== undefined) {
    const thresholdResult = validateMatchThreshold(config.matchThreshold);
    errors.push(...thresholdResult.errors);
  }

  return { valid: errors.length === 0, errors };
}

/**
 * 校验数据源配置
 */
function validateDataSources(dataSources: unknown): ValidationResult {
  const errors: ValidationError[] = [];

  if (dataSources === undefined) {
    errors.push({
      field: 'dataSources',
      message: '缺少必需字段：dataSources',
      suggestion: '请在配置文件中添加 dataSources 数组',
    });
    return { valid: false, errors };
  }

  if (!Array.isArray(dataSources)) {
    errors.push({
      field: 'dataSources',
      message: 'dataSources 必须是数组格式',
      suggestion: '请将 dataSources 改为数组格式：[{ "systemName": "HIS", "filePaths": [...] }]',
    });
    return { valid: false, errors };
  }

  if (dataSources.length === 0) {
    errors.push({
      field: 'dataSources',
      message: 'dataSources 数组不能为空',
      suggestion: '请至少添加一个数据源配置',
    });
    return { valid: false, errors };
  }

  // 检查系统名重复
  const systemNames: string[] = [];
  const duplicateNames: string[] = [];

  dataSources.forEach((ds: unknown, index: number) => {
    if (!ds || typeof ds !== 'object') {
      errors.push({
        field: `dataSources[${index}]`,
        message: `dataSources[${index}] 格式错误：期望对象`,
        suggestion: '请确保 dataSources 数组中的每个元素都是有效对象',
      });
      return;
    }

    const dataSource = ds as Record<string, unknown>;

    // 校验 systemName
    if (dataSource.systemName === undefined) {
      errors.push({
        field: `dataSources[${index}].systemName`,
        message: `缺少必需字段：dataSources[${index}].systemName`,
        suggestion: `请为第 ${index + 1} 个数据源添加 systemName 字段`,
      });
    } else if (typeof dataSource.systemName !== 'string') {
      errors.push({
        field: `dataSources[${index}].systemName`,
        message: `systemName 必须是字符串类型`,
        suggestion: `请将 systemName 改为字符串格式`,
      });
    } else if (dataSource.systemName.trim() === '') {
      errors.push({
        field: `dataSources[${index}].systemName`,
        message: `systemName 不能为空字符串`,
        suggestion: `请为第 ${index + 1} 个数据源指定有效的系统名称`,
      });
    } else {
      // 检查重复
      const upperName = dataSource.systemName.toUpperCase().trim();
      if (systemNames.includes(upperName)) {
        if (!duplicateNames.includes(upperName)) {
          duplicateNames.push(upperName);
        }
      } else {
        systemNames.push(upperName);
      }
    }

    // 校验 filePaths
    if (dataSource.filePaths === undefined) {
      errors.push({
        field: `dataSources[${index}].filePaths`,
        message: `缺少必需字段：dataSources[${index}].filePaths`,
        suggestion: `请为 "${dataSource.systemName || `第 ${index + 1} 个数据源`}" 添加 filePaths 数组`,
      });
    } else if (!Array.isArray(dataSource.filePaths)) {
      errors.push({
        field: `dataSources[${index}].filePaths`,
        message: `filePaths 必须是数组格式`,
        suggestion: `请将 filePaths 改为数组格式：["file1.csv", "file2.json"]`,
      });
    } else if (dataSource.filePaths.length === 0) {
      errors.push({
        field: `dataSources[${index}].filePaths`,
        message: `filePaths 数组不能为空`,
        suggestion: `请为 "${dataSource.systemName || `第 ${index + 1} 个数据源`}" 添加至少一个文件路径`,
      });
    } else {
      // 校验每个文件路径
      dataSource.filePaths.forEach((filePath: unknown, fileIndex: number) => {
        if (typeof filePath !== 'string') {
          errors.push({
            field: `dataSources[${index}].filePaths[${fileIndex}]`,
            message: `文件路径必须是字符串类型`,
            suggestion: `请将文件路径改为字符串格式`,
          });
        } else if (filePath.trim() === '') {
          errors.push({
            field: `dataSources[${index}].filePaths[${fileIndex}]`,
            message: `文件路径不能为空`,
            suggestion: `请提供有效的文件路径`,
          });
        } else {
          // 校验文件扩展名
          const ext = path.extname(filePath).toLowerCase();
          if (!SUPPORTED_EXTENSIONS.includes(ext)) {
            errors.push({
              field: `dataSources[${index}].filePaths[${fileIndex}]`,
              message: `不支持的数据文件格式：${ext}`,
              suggestion: `仅支持以下格式：${SUPPORTED_EXTENSIONS.join(', ')}`,
            });
          }

          // 校验文件是否存在（如果路径是绝对的或者相对于配置目录）
          // 注意：这里只做基础校验，完整路径解析由 ConfigLoader 处理
          if (!path.isAbsolute(filePath)) {
            // 相对路径会在 ConfigLoader 中与配置文件目录拼接后检查
            // 这里只做扩展名和空值校验
          }
        }
      });
    }
  });

  // 报告重复的系统名
  duplicateNames.forEach(name => {
    errors.push({
      field: 'dataSources',
      message: `系统名重复：${name}`,
      suggestion: 'dataSources 中的 systemName 必须唯一，请修改重复的系统名',
    });
  });

  return { valid: errors.length === 0, errors };
}

/**
 * 校验系统关系配置
 */
function validateSystemRelations(relations: unknown): ValidationResult {
  const errors: ValidationError[] = [];

  if (!Array.isArray(relations)) {
    errors.push({
      field: 'systemRelations',
      message: 'systemRelations 必须是数组格式',
      suggestion: '请将 systemRelations 改为数组格式',
    });
    return { valid: false, errors };
  }

  relations.forEach((rel: unknown, index: number) => {
    if (!rel || typeof rel !== 'object') {
      errors.push({
        field: `systemRelations[${index}]`,
        message: `systemRelations[${index}] 格式错误`,
        suggestion: '请确保 systemRelations 数组中的每个元素都是有效对象',
      });
      return;
    }

    const relation = rel as Record<string, unknown>;

    if (typeof relation.source !== 'string' || relation.source.trim() === '') {
      errors.push({
        field: `systemRelations[${index}].source`,
        message: `source 必须是有效的字符串`,
        suggestion: '请指定源系统名称',
      });
    }

    if (typeof relation.target !== 'string' || relation.target.trim() === '') {
      errors.push({
        field: `systemRelations[${index}].target`,
        message: `target 必须是有效的字符串`,
        suggestion: '请指定目标系统名称',
      });
    }
  });

  return { valid: errors.length === 0, errors };
}

/**
 * 校验严重度阈值配置
 */
function validateSeverityThreshold(threshold: unknown): ValidationResult {
  const errors: ValidationError[] = [];

  if (!threshold || typeof threshold !== 'object') {
    errors.push({
      field: 'severityThreshold',
      message: 'severityThreshold 必须是对象格式',
      suggestion: '请使用格式：{ "critical": 0.6, "warning": 0.3 }',
    });
    return { valid: false, errors };
  }

  const t = threshold as Record<string, unknown>;

  if (t.critical !== undefined) {
    if (typeof t.critical !== 'number' || t.critical < 0 || t.critical > 1) {
      errors.push({
        field: 'severityThreshold.critical',
        message: 'critical 必须是 0-1 之间的数字',
        suggestion: '建议值：0.6（漂移分数 > 0.6 视为严重冲突）',
      });
    }
  }

  if (t.warning !== undefined) {
    if (typeof t.warning !== 'number' || t.warning < 0 || t.warning > 1) {
      errors.push({
        field: 'severityThreshold.warning',
        message: 'warning 必须是 0-1 之间的数字',
        suggestion: '建议值：0.3（漂移分数 > 0.3 视为警告）',
      });
    }
  }

  // 检查阈值逻辑
  if (typeof t.critical === 'number' && typeof t.warning === 'number') {
    if (t.critical <= t.warning) {
      errors.push({
        field: 'severityThreshold',
        message: 'critical 阈值必须大于 warning 阈值',
        suggestion: '建议：critical = 0.6, warning = 0.3',
      });
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * 校验匹配阈值配置
 */
function validateMatchThreshold(threshold: unknown): ValidationResult {
  const errors: ValidationError[] = [];

  if (typeof threshold !== 'number') {
    errors.push({
      field: 'matchThreshold',
      message: 'matchThreshold 必须是数字类型',
      suggestion: '请使用 0-1 之间的数字，如 0.8',
    });
    return { valid: false, errors };
  }

  if (threshold < 0 || threshold > 1) {
    errors.push({
      field: 'matchThreshold',
      message: 'matchThreshold 必须在 0-1 之间',
      suggestion: '建议值：0.8（相似度 > 0.8 的字段自动配对）',
    });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * 校验文件路径是否存在（基于配置文件目录）
 */
export function validateFilePaths(
  configPath: string,
  dataSources: { systemName: string; filePaths: string[] }[]
): ValidationResult {
  const errors: ValidationError[] = [];
  const configDir = path.dirname(configPath);

  dataSources.forEach(ds => {
    ds.filePaths.forEach(filePath => {
      const resolvedPath = path.isAbsolute(filePath)
        ? filePath
        : path.resolve(configDir, filePath);

      if (!fs.existsSync(resolvedPath)) {
        errors.push({
          field: `dataSources.${ds.systemName}`,
          message: `文件不存在：${filePath}`,
          suggestion: `请检查文件路径是否正确，或确保文件位于：${path.dirname(resolvedPath)}`,
        });
      }
    });
  });

  return { valid: errors.length === 0, errors };
}

/**
 * 格式化验证错误信息
 */
export function formatValidationErrors(result: ValidationResult): string {
  if (result.valid) {
    return '配置文件校验通过';
  }

  const lines: string[] = ['配置文件校验失败：'];

  result.errors.forEach((err, index) => {
    lines.push(`  ${index + 1}. [${err.field}] ${err.message}`);
    if (err.suggestion) {
      lines.push(`     → ${err.suggestion}`);
    }
  });

  return lines.join('\n');
}

/**
 * 便捷函数：校验并返回布尔值
 */
export function isValidConfig(configData: unknown): boolean {
  return validateConfig(configData).valid;
}
