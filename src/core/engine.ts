/**
 * 语义冲突检测统一引擎
 * 整合各类型检测器，提供统一的分析和报告接口
 */

import {
  SystemDataset,
  FieldPair,
  FieldInfo,
  ConflictReport,
  ConflictSummary,
  ConflictSeverity,
  LineageGraph,
  ConflictDetail,
} from '../types';
import {
  NumericDetector,
  EnumDetector,
  DateDetector,
  TextDetector,
} from './detectors';

export interface ConflictEngineConfig {
  warningThreshold: number;    // 漂移分数 > 此值为警告 (默认 0.3)
  criticalThreshold: number;   // 漂移分数 > 此值为严重冲突 (默认 0.6)
}

export interface FieldPairAnalysis {
  fieldPair: FieldPair;
  sourceField: FieldInfo;
  targetField: FieldInfo;
  conflictDetail: ConflictDetail;
}

/**
 * 多系统联合分析报告
 */
export interface MultiSystemReport {
  generatedAt: string;
  datasets: {
    systemName: string;
    fieldCount: number;
    totalRecords: number;
  }[];
  summary: ConflictSummary;
  systemPairReports: {
    sourceSystem: string;
    targetSystem: string;
    summary: ConflictSummary;
  }[];
  allFieldPairs: FieldPair[];
  suggestions: string[];
}

/**
 * 语义冲突检测统一引擎
 */
export class ConflictEngine {
  private config: ConflictEngineConfig;
  private numericDetector: NumericDetector;
  private enumDetector: EnumDetector;
  private dateDetector: DateDetector;
  private textDetector: TextDetector;

  constructor(config?: Partial<ConflictEngineConfig>) {
    this.config = {
      warningThreshold: config?.warningThreshold ?? 0.3,
      criticalThreshold: config?.criticalThreshold ?? 0.6,
    };

    // 初始化各类型检测器，使用相同的阈值配置
    this.numericDetector = new NumericDetector({
      warningThreshold: this.config.warningThreshold,
      criticalThreshold: this.config.criticalThreshold,
    });
    this.enumDetector = new EnumDetector({
      warningThreshold: this.config.warningThreshold,
      criticalThreshold: this.config.criticalThreshold,
    });
    this.dateDetector = new DateDetector({
      warningThreshold: this.config.warningThreshold,
      criticalThreshold: this.config.criticalThreshold,
    });
    this.textDetector = new TextDetector({
      warningThreshold: this.config.warningThreshold,
      criticalThreshold: this.config.criticalThreshold,
    });
  }

  /**
   * 设置告警阈值
   */
  setSeverityThreshold(warning: number, critical: number): void {
    this.config.warningThreshold = warning;
    this.config.criticalThreshold = critical;

    // 同步更新所有检测器阈值
    this.numericDetector.setThresholds(warning, critical);
    this.enumDetector.setThresholds(warning, critical);
    this.dateDetector.setThresholds(warning, critical);
    this.textDetector.setThresholds(warning, critical);
  }

  /**
   * 根据字段类型选择对应检测器
   */
  private selectDetector(dataType: string): {
    detector: NumericDetector | EnumDetector | DateDetector | TextDetector;
    type: 'numeric' | 'enum' | 'date' | 'text';
  } {
    switch (dataType) {
      case 'number':
        return { detector: this.numericDetector, type: 'numeric' };
      case 'enum':
        return { detector: this.enumDetector, type: 'enum' };
      case 'date':
        return { detector: this.dateDetector, type: 'date' };
      case 'string':
      case 'unknown':
      default:
        return { detector: this.textDetector, type: 'text' };
    }
  }

  /**
   * 从 SystemDataset 中获取指定字段的 FieldInfo
   */
  private getFieldInfo(dataset: SystemDataset, fieldName: string): FieldInfo | undefined {
    return dataset.fields.find(f => f.fieldName === fieldName);
  }

  /**
   * 分析单个字段配对的语义冲突
   */
  analyzeFieldPair(
    sourceDs: SystemDataset,
    targetDs: SystemDataset,
    fieldPair: FieldPair
  ): FieldPairAnalysis | null {
    const sourceField = this.getFieldInfo(sourceDs, fieldPair.sourceField);
    const targetField = this.getFieldInfo(targetDs, fieldPair.targetField);

    if (!sourceField || !targetField) {
      return null;
    }

    // 根据字段类型选择检测器
    const { detector, type } = this.selectDetector(sourceField.dataType);

    // 执行分析
    let result: { driftScore: number; severity: ConflictSeverity; detail: ConflictDetail };
    switch (type) {
      case 'numeric':
        result = this.numericDetector.analyze(sourceField, targetField);
        break;
      case 'enum':
        result = this.enumDetector.analyze(sourceField, targetField);
        break;
      case 'date':
        result = this.dateDetector.analyze(sourceField, targetField);
        break;
      case 'text':
      default:
        result = this.textDetector.analyze(sourceField, targetField);
        break;
    }

    // 更新字段配对的漂移信息和冲突详情
    fieldPair.driftScore = result.driftScore;
    fieldPair.severity = result.severity;
    fieldPair.conflictDetail = result.detail;

    return { fieldPair, sourceField, targetField, conflictDetail: result.detail };
  }

  /**
   * 批量分析所有字段配对
   */
  analyzeAllFieldPairs(
    sourceDs: SystemDataset,
    targetDs: SystemDataset,
    fieldPairs: FieldPair[]
  ): FieldPair[] {
    for (const pair of fieldPairs) {
      // 跳过白名单配对（默认无冲突）
      if (pair.matchType === 'whitelist') {
        pair.driftScore = 0;
        pair.severity = 'info';
        pair.conflictDetail = {
          type: 'text',
          description: '白名单配对，跳过冲突检测',
          sourceValue: '-',
          targetValue: '-',
          metrics: {},
        };
        continue;
      }

      this.analyzeFieldPair(sourceDs, targetDs, pair);
    }

    return fieldPairs;
  }

  /**
   * 生成统计总览
   */
  private generateSummary(fieldPairs: FieldPair[]): ConflictSummary {
    const matchedPairs = fieldPairs.filter(p => p.matchType !== 'whitelist').length;
    const whitelistPairs = fieldPairs.filter(p => p.matchType === 'whitelist').length;

    // 按严重程度统计
    const conflictsBySeverity = {
      critical: fieldPairs.filter(p => p.severity === 'critical').length,
      warning: fieldPairs.filter(p => p.severity === 'warning').length,
      info: fieldPairs.filter(p => p.severity === 'info').length,
    };

    // 按类型统计
    const conflictsByType = {
      numeric: fieldPairs.filter(p => p.conflictDetail?.type === 'numeric').length,
      enum: fieldPairs.filter(p => p.conflictDetail?.type === 'enum').length,
      date: fieldPairs.filter(p => p.conflictDetail?.type === 'date').length,
      text: fieldPairs.filter(p => p.conflictDetail?.type === 'text').length,
    };

    // 计算平均漂移分数（排除白名单）
    const nonWhitelistPairs = fieldPairs.filter(p => p.matchType !== 'whitelist');
    const avgDriftScore = nonWhitelistPairs.length > 0
      ? nonWhitelistPairs.reduce((sum, p) => sum + p.driftScore, 0) / nonWhitelistPairs.length
      : 0;

    return {
      totalFieldPairs: fieldPairs.length,
      matchedPairs,
      unmatchedFields: 0, // 由调用方填充
      whitelistPairs,
      conflictsBySeverity,
      conflictsByType,
      avgDriftScore,
    };
  }

  /**
   * 生成整改建议
   */
  private generateSuggestions(fieldPairs: FieldPair[]): string[] {
    const suggestions: string[] = [];

    // 按严重程度分组
    const criticalPairs = fieldPairs.filter(p => p.severity === 'critical');
    const warningPairs = fieldPairs.filter(p => p.severity === 'warning');

    // 严重冲突建议
    if (criticalPairs.length > 0) {
      suggestions.push(
        `【严重】发现 ${criticalPairs.length} 个严重冲突字段对，需优先处理：`
      );
      for (const pair of criticalPairs.slice(0, 5)) {
        suggestions.push(
          `  - ${pair.sourceSystem}.${pair.sourceField} ↔ ${pair.targetSystem}.${pair.targetField}：${pair.conflictDetail?.description || '详见报告'}`
        );
      }
      if (criticalPairs.length > 5) {
        suggestions.push(`  ...及其他 ${criticalPairs.length - 5} 个严重冲突`);
      }
      suggestions.push('建议：立即核查数据源头和接口映射规则，确认是否为口径不一致或数据错误。');
    }

    // 警告级冲突建议
    if (warningPairs.length > 0) {
      suggestions.push(
        `【警告】发现 ${warningPairs.length} 个警告级冲突字段对，建议排查：`
      );
      for (const pair of warningPairs.slice(0, 5)) {
        suggestions.push(
          `  - ${pair.sourceSystem}.${pair.sourceField} ↔ ${pair.targetSystem}.${pair.targetField}：${pair.conflictDetail?.description || '详见报告'}`
        );
      }
      if (warningPairs.length > 5) {
        suggestions.push(`  ...及其他 ${warningPairs.length - 5} 个警告级冲突`);
      }
      suggestions.push('建议：核对两端数据口径，确认是否为业务含义差异或数据采集时间差异。');
    }

    // 按类型统计建议
    const enumConflicts = fieldPairs.filter(
      p => p.severity !== 'info' && p.conflictDetail?.type === 'enum'
    );
    const numericConflicts = fieldPairs.filter(
      p => p.severity !== 'info' && p.conflictDetail?.type === 'numeric'
    );
    const dateConflicts = fieldPairs.filter(
      p => p.severity !== 'info' && p.conflictDetail?.type === 'date'
    );
    const textConflicts = fieldPairs.filter(
      p => p.severity !== 'info' && p.conflictDetail?.type === 'text'
    );

    if (enumConflicts.length > 0) {
      suggestions.push(`枚举类型冲突 ${enumConflicts.length} 个：建议统一两端的值域定义和代码表。`);
    }
    if (numericConflicts.length > 0) {
      suggestions.push(`数值类型冲突 ${numericConflicts.length} 个：建议核查数值精度和单位是否一致。`);
    }
    if (dateConflicts.length > 0) {
      suggestions.push(`日期类型冲突 ${dateConflicts.length} 个：建议统一日期格式（如 YYYY-MM-DD）。`);
    }
    if (textConflicts.length > 0) {
      suggestions.push(`文本类型冲突 ${textConflicts.length} 个：建议检查文本长度限制和格式规范。`);
    }

    if (suggestions.length === 0) {
      suggestions.push('未发现明显语义冲突，数据接口运行正常。');
    }

    return suggestions;
  }

  /**
   * 生成冲突报告
   */
  generateReport(
    sourceDs: SystemDataset,
    targetDs: SystemDataset,
    fieldPairs: FieldPair[]
  ): ConflictReport {
    // 批量分析所有字段配对
    this.analyzeAllFieldPairs(sourceDs, targetDs, fieldPairs);

    // 生成统计总览
    const summary = this.generateSummary(fieldPairs);

    // 生成整改建议
    const suggestions = this.generateSuggestions(fieldPairs);

    // 构建血缘图
    const lineageGraph = this.buildLineageGraph(sourceDs, targetDs, fieldPairs);

    return {
      generatedAt: new Date().toISOString(),
      sourceSystem: sourceDs.systemName,
      targetSystem: targetDs.systemName,
      summary,
      fieldPairs,
      lineageGraph,
      suggestions,
    };
  }

  /**
   * 构建字段血缘图
   */
  private buildLineageGraph(
    sourceDs: SystemDataset,
    targetDs: SystemDataset,
    fieldPairs: FieldPair[]
  ): LineageGraph {
    const nodes: LineageGraph['nodes'] = [];
    const edges: LineageGraph['edges'] = [];
    const nodeIds = new Set<string>();

    // 添加源系统节点
    const srcSystemId = `system_${sourceDs.systemName}`;
    if (!nodeIds.has(srcSystemId)) {
      nodes.push({
        id: srcSystemId,
        type: 'system',
        name: sourceDs.systemName,
      });
      nodeIds.add(srcSystemId);
    }

    // 添加目标系统节点
    const tgtSystemId = `system_${targetDs.systemName}`;
    if (!nodeIds.has(tgtSystemId)) {
      nodes.push({
        id: tgtSystemId,
        type: 'system',
        name: targetDs.systemName,
      });
      nodeIds.add(tgtSystemId);
    }

    // 添加字段节点和边
    for (const pair of fieldPairs) {
      // 源字段节点
      const srcFieldId = `field_${sourceDs.systemName}_${pair.sourceField}`;
      if (!nodeIds.has(srcFieldId)) {
        const srcField = this.getFieldInfo(sourceDs, pair.sourceField);
        nodes.push({
          id: srcFieldId,
          type: 'field',
          name: pair.sourceField,
          systemName: sourceDs.systemName,
          fieldType: srcField?.dataType || 'unknown',
        });
        nodeIds.add(srcFieldId);
      }

      // 目标字段节点
      const tgtFieldId = `field_${targetDs.systemName}_${pair.targetField}`;
      if (!nodeIds.has(tgtFieldId)) {
        const tgtField = this.getFieldInfo(targetDs, pair.targetField);
        nodes.push({
          id: tgtFieldId,
          type: 'field',
          name: pair.targetField,
          systemName: targetDs.systemName,
          fieldType: tgtField?.dataType || 'unknown',
        });
        nodeIds.add(tgtFieldId);
      }

      // 添加数据流边
      const edgeId = `edge_${pair.sourceField}_${pair.targetField}`;
      edges.push({
        id: edgeId,
        source: srcFieldId,
        target: tgtFieldId,
        label: pair.severity !== 'info' ? `冲突(${pair.severity})` : '正常',
      });
    }

    return { nodes, edges };
  }

  /**
   * 多系统联合分析
   * 对多个系统进行 N×N 分析，生成联合报告
   */
  generateMultiSystemReport(
    datasets: SystemDataset[],
    fieldPairsBySystem: Map<string, FieldPair[]>  // key: "sourceSystem::targetSystem"
  ): MultiSystemReport {
    const allPairs: FieldPair[] = [];
    const systemPairReports: MultiSystemReport['systemPairReports'] = [];

    // 对每对系统进行分析
    for (let i = 0; i < datasets.length; i++) {
      for (let j = i + 1; j < datasets.length; j++) {
        const sourceDs = datasets[i];
        const targetDs = datasets[j];
        const key = `${sourceDs.systemName}::${targetDs.systemName}`;
        const pairs = fieldPairsBySystem.get(key) || [];

        if (pairs.length === 0) continue;

        // 分析该系统对的字段配对
        this.analyzeAllFieldPairs(sourceDs, targetDs, pairs);
        allPairs.push(...pairs);

        // 生成该对的摘要
        const summary = this.generateSummary(pairs);
        systemPairReports.push({
          sourceSystem: sourceDs.systemName,
          targetSystem: targetDs.systemName,
          summary,
        });
      }
    }

    // 汇总所有系统的数据集信息
    const datasetInfos = datasets.map(ds => ({
      systemName: ds.systemName,
      fieldCount: ds.fields.length,
      totalRecords: ds.totalRecords,
    }));

    // 生成联合摘要
    const totalPairs = allPairs.length;
    const matchedPairs = allPairs.filter(p => p.matchType !== 'whitelist').length;
    const whitelistPairs = allPairs.filter(p => p.matchType === 'whitelist').length;

    const conflictsBySeverity = {
      critical: allPairs.filter(p => p.severity === 'critical').length,
      warning: allPairs.filter(p => p.severity === 'warning').length,
      info: allPairs.filter(p => p.severity === 'info').length,
    };

    const conflictsByType = {
      numeric: allPairs.filter(p => p.conflictDetail?.type === 'numeric').length,
      enum: allPairs.filter(p => p.conflictDetail?.type === 'enum').length,
      date: allPairs.filter(p => p.conflictDetail?.type === 'date').length,
      text: allPairs.filter(p => p.conflictDetail?.type === 'text').length,
    };

    const nonWhitelistPairs = allPairs.filter(p => p.matchType !== 'whitelist');
    const avgDriftScore = nonWhitelistPairs.length > 0
      ? nonWhitelistPairs.reduce((sum, p) => sum + p.driftScore, 0) / nonWhitelistPairs.length
      : 0;

    // 计算未匹配字段总数（估算）
    const allFieldNames = new Set<string>();
    const pairedFields = new Set<string>();
    datasets.forEach(ds => {
      ds.fields.forEach(f => {
        allFieldNames.add(`${ds.systemName}::${f.fieldName}`);
      });
    });
    allPairs.forEach(p => {
      pairedFields.add(`${p.sourceSystem}::${p.sourceField}`);
      pairedFields.add(`${p.targetSystem}::${p.targetField}`);
    });
    const unmatchedFields = allFieldNames.size - pairedFields.size;

    const summary: ConflictSummary = {
      totalFieldPairs: totalPairs,
      matchedPairs,
      unmatchedFields,
      whitelistPairs,
      conflictsBySeverity,
      conflictsByType,
      avgDriftScore,
    };

    // 生成联合整改建议
    const suggestions = this.generateMultiSystemSuggestions(allPairs, systemPairReports);

    return {
      generatedAt: new Date().toISOString(),
      datasets: datasetInfos,
      summary,
      systemPairReports,
      allFieldPairs: allPairs,
      suggestions,
    };
  }

  /**
   * 生成多系统联合整改建议
   */
  private generateMultiSystemSuggestions(
    allPairs: FieldPair[],
    systemPairReports: MultiSystemReport['systemPairReports']
  ): string[] {
    const suggestions: string[] = [];

    // 按严重程度分组
    const criticalPairs = allPairs.filter(p => p.severity === 'critical');
    const warningPairs = allPairs.filter(p => p.severity === 'warning');

    // 严重冲突建议
    if (criticalPairs.length > 0) {
      suggestions.push(
        `【严重】发现 ${criticalPairs.length} 个严重冲突字段对，跨 ${systemPairReports.filter(r => r.summary.conflictsBySeverity.critical > 0).length} 个系统对，需优先处理：`
      );
      for (const pair of criticalPairs.slice(0, 5)) {
        suggestions.push(
          `  - ${pair.sourceSystem}.${pair.sourceField} ↔ ${pair.targetSystem}.${pair.targetField}：${pair.conflictDetail?.description || '详见报告'}`
        );
      }
      if (criticalPairs.length > 5) {
        suggestions.push(`  ...及其他 ${criticalPairs.length - 5} 个严重冲突`);
      }
      suggestions.push('建议：立即核查数据源头和接口映射规则，确认是否为口径不一致或数据错误。');
    }

    // 警告级冲突建议
    if (warningPairs.length > 0) {
      suggestions.push(
        `【警告】发现 ${warningPairs.length} 个警告级冲突字段对，跨 ${systemPairReports.filter(r => r.summary.conflictsBySeverity.warning > 0).length} 个系统对，建议排查：`
      );
      for (const pair of warningPairs.slice(0, 5)) {
        suggestions.push(
          `  - ${pair.sourceSystem}.${pair.sourceField} ↔ ${pair.targetSystem}.${pair.targetField}：${pair.conflictDetail?.description || '详见报告'}`
        );
      }
      if (warningPairs.length > 5) {
        suggestions.push(`  ...及其他 ${warningPairs.length - 5} 个警告级冲突`);
      }
      suggestions.push('建议：核对两端数据口径，确认是否为业务含义差异或数据采集时间差异。');
    }

    // 按类型统计建议
    const enumConflicts = allPairs.filter(
      p => p.severity !== 'info' && p.conflictDetail?.type === 'enum'
    );
    const numericConflicts = allPairs.filter(
      p => p.severity !== 'info' && p.conflictDetail?.type === 'numeric'
    );
    const dateConflicts = allPairs.filter(
      p => p.severity !== 'info' && p.conflictDetail?.type === 'date'
    );
    const textConflicts = allPairs.filter(
      p => p.severity !== 'info' && p.conflictDetail?.type === 'text'
    );

    if (enumConflicts.length > 0) {
      suggestions.push(`枚举类型冲突 ${enumConflicts.length} 个：建议统一两端的值域定义和代码表。`);
    }
    if (numericConflicts.length > 0) {
      suggestions.push(`数值类型冲突 ${numericConflicts.length} 个：建议核查数值精度和单位是否一致。`);
    }
    if (dateConflicts.length > 0) {
      suggestions.push(`日期类型冲突 ${dateConflicts.length} 个：建议统一日期格式（如 YYYY-MM-DD）。`);
    }
    if (textConflicts.length > 0) {
      suggestions.push(`文本类型冲突 ${textConflicts.length} 个：建议检查文本长度限制和格式规范。`);
    }

    // 系统对级别分析
    const problematicPairs = systemPairReports.filter(
      r => r.summary.conflictsBySeverity.critical > 0 || r.summary.conflictsBySeverity.warning > 0
    );
    if (problematicPairs.length > 0) {
      suggestions.push(`\n【系统对分析】`);

      // 找出冲突最多的系统对
      const mostConflicted = [...problematicPairs].sort(
        (a, b) =>
          (b.summary.conflictsBySeverity.critical + b.summary.conflictsBySeverity.warning * 0.5) -
          (a.summary.conflictsBySeverity.critical + a.summary.conflictsBySeverity.warning * 0.5)
      )[0];

      suggestions.push(
        `  冲突最严重的系统对：${mostConflicted.sourceSystem} ↔ ${mostConflicted.targetSystem} ` +
        `(${mostConflicted.summary.conflictsBySeverity.critical} 严重, ${mostConflicted.summary.conflictsBySeverity.warning} 警告)`
      );

      // 找出完全没有冲突的系统对
      const cleanPairs = systemPairReports.filter(
        r => r.summary.conflictsBySeverity.critical === 0 && r.summary.conflictsBySeverity.warning === 0
      );
      if (cleanPairs.length > 0) {
        suggestions.push(`  数据一致性最好的系统对：${cleanPairs.map(p => `${p.sourceSystem} ↔ ${p.targetSystem}`).join(', ')}`);
      }
    }

    if (suggestions.length === 0) {
      suggestions.push('未发现明显语义冲突，所有数据接口运行正常。');
    }

    return suggestions;
  }
}