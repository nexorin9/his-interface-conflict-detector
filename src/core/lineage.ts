/**
 * 字段血缘构建器
 * 根据数据源配置和接口关系构建字段血缘图
 */

import {
  SystemDataset,
  FieldPair,
  LineageGraph,
  LineageNode,
  LineageEdge,
  SystemRelation,
  FieldDataType,
} from '../types';

/**
 * 字段角色类型
 */
export type FieldRole = 'source' | 'intermediate' | 'target';

/**
 * 字段血缘信息
 */
export interface FieldLineageInfo {
  fieldName: string;
  systemName: string;
  role: FieldRole;
  dataType: FieldDataType;
  pairedWith?: string;      // 配对的目标字段
  targetSystem?: string;    // 目标系统
  conflicts?: number;       // 冲突数
}

/**
 * 系统血缘信息
 */
export interface SystemLineageInfo {
  systemName: string;
  role: 'source' | 'intermediate' | 'target';
  fieldCount: number;
  incomingRelations: string[];  // 流入的关系
  outgoingRelations: string[];  // 流出的关系
}

/**
 * 血缘图构建器配置
 */
export interface LineageBuilderConfig {
  /** 系统关系定义 */
  systemRelations?: SystemRelation[];
  /** 是否自动推断系统关系（基于字段配对） */
  autoInferRelations?: boolean;
  /** 中间系统标记（多系统场景） */
  intermediateSystems?: string[];
}

/**
 * 血缘图构建器
 * 将数据源、字段配对和系统关系整合为可视化血缘图
 */
export class LineageBuilder {
  private config: LineageBuilderConfig;
  private datasets: SystemDataset[] = [];
  private fieldPairs: FieldPair[] = [];
  private nodes: Map<string, LineageNode> = new Map();
  private edges: Map<string, LineageEdge> = new Map();
  private fieldLineage: Map<string, FieldLineageInfo> = new Map();
  private systemLineage: Map<string, SystemLineageInfo> = new Map();

  constructor(config?: LineageBuilderConfig) {
    this.config = {
      systemRelations: config?.systemRelations || [],
      autoInferRelations: config?.autoInferRelations ?? true,
      intermediateSystems: config?.intermediateSystems || [],
    };
  }

  /**
   * 设置系统关系
   */
  setSystemRelations(relations: SystemRelation[]): void {
    this.config.systemRelations = relations;
  }

  /**
   * 添加系统关系
   */
  addSystemRelation(source: string, target: string, description?: string): void {
    this.config.systemRelations = this.config.systemRelations || [];
    this.config.systemRelations.push({ source, target, description });
  }

  /**
   * 设置中间系统（多系统场景）
   */
  setIntermediateSystems(systems: string[]): void {
    this.config.intermediateSystems = systems;
  }

  /**
   * 设置数据集
   */
  setDatasets(datasets: SystemDataset[]): void {
    this.datasets = datasets;
  }

  /**
   * 设置字段配对
   */
  setFieldPairs(pairs: FieldPair[]): void {
    this.fieldPairs = pairs;
  }

  /**
   * 判断系统角色
   */
  private determineSystemRole(systemName: string): 'source' | 'intermediate' | 'target' {
    const relations = this.config.systemRelations || [];

    // 检查是否是目标系统（没有流出关系）
    const hasOutgoing = relations.some(r => r.source.toUpperCase() === systemName.toUpperCase());
    const hasIncoming = relations.some(r => r.target.toUpperCase() === systemName.toUpperCase());

    if (!hasIncoming && hasOutgoing) {
      return 'source';
    }
    if (hasIncoming && !hasOutgoing) {
      return 'target';
    }
    if (hasIncoming && hasOutgoing) {
      return 'intermediate';
    }

    // 自动推断：根据配置中的 intermediateSystems
    if (this.config.intermediateSystems?.some(s => s.toUpperCase() === systemName.toUpperCase())) {
      return 'intermediate';
    }

    // 默认：第一个系统为源，其他为目标
    if (this.datasets.length > 0 && this.datasets[0].systemName.toUpperCase() === systemName.toUpperCase()) {
      return 'source';
    }
    return 'target';
  }

  /**
   * 判断字段角色
   */
  private determineFieldRole(fieldName: string, systemName: string): FieldRole {
    const systemRole = this.determineSystemRole(systemName);

    // 根据系统角色推断字段角色
    if (systemRole === 'source') {
      // 源系统字段，查找是否有配对的目标字段
      const hasTarget = this.fieldPairs.some(
        p => p.sourceField === fieldName && p.sourceSystem.toUpperCase() === systemName.toUpperCase()
      );
      return hasTarget ? 'source' : 'source';
    }

    if (systemRole === 'target') {
      return 'target';
    }

    // 中间系统字段
    return 'intermediate';
  }

  /**
   * 生成节点 ID
   */
  private nodeId(type: 'system' | 'field', name: string, systemName?: string): string {
    if (type === 'system') {
      return `system_${name.toLowerCase().replace(/\s+/g, '_')}`;
    }
    return `field_${systemName?.toLowerCase().replace(/\s+/g, '_')}_${name.toLowerCase().replace(/\s+/g, '_')}`;
  }

  /**
   * 生成边 ID
   */
  private edgeId(sourceId: string, targetId: string): string {
    return `edge_${sourceId}_${targetId}`;
  }

  /**
   * 初始化系统节点
   */
  private initializeSystemNodes(): void {
    for (const ds of this.datasets) {
      const id = this.nodeId('system', ds.systemName);
      const role = this.determineSystemRole(ds.systemName);

      this.nodes.set(id, {
        id,
        type: 'system',
        name: ds.systemName,
      });

      // 记录系统血缘信息
      const incoming = (this.config.systemRelations || [])
        .filter(r => r.target.toUpperCase() === ds.systemName.toUpperCase())
        .map(r => r.source);
      const outgoing = (this.config.systemRelations || [])
        .filter(r => r.source.toUpperCase() === ds.systemName.toUpperCase())
        .map(r => r.target);

      this.systemLineage.set(ds.systemName, {
        systemName: ds.systemName,
        role,
        fieldCount: ds.fields.length,
        incomingRelations: incoming,
        outgoingRelations: outgoing,
      });

      // 初始化字段血缘信息
      for (const field of ds.fields) {
        const fieldId = this.nodeId('field', field.fieldName, ds.systemName);
        const fieldRole = this.determineFieldRole(field.fieldName, ds.systemName);

        this.fieldLineage.set(fieldId, {
          fieldName: field.fieldName,
          systemName: ds.systemName,
          role: fieldRole,
          dataType: field.dataType,
        });
      }
    }
  }

  /**
   * 自动推断系统关系
   */
  private inferSystemRelations(): void {
    if (!this.config.autoInferRelations || this.datasets.length < 2) {
      return;
    }

    // 根据字段配对关系推断系统流向
    const inferredRelations = new Map<string, SystemRelation>();

    for (const pair of this.fieldPairs) {
      const key = `${pair.sourceSystem}->${pair.targetSystem}`;
      if (!inferredRelations.has(key)) {
        inferredRelations.set(key, {
          source: pair.sourceSystem,
          target: pair.targetSystem,
          description: '基于字段配对自动推断',
        });
      }
    }

    // 合并推断关系
    const existingRelations = new Set(
      (this.config.systemRelations || []).map(r => `${r.source}->${r.target}`)
    );

    for (const [key, relation] of inferredRelations) {
      if (!existingRelations.has(key)) {
        this.config.systemRelations = this.config.systemRelations || [];
        this.config.systemRelations.push(relation);
      }
    }
  }

  /**
   * 添加字段节点
   */
  private addFieldNode(ds: SystemDataset, fieldName: string, fieldType: FieldDataType): void {
    const id = this.nodeId('field', fieldName, ds.systemName);

    if (!this.nodes.has(id)) {
      const role = this.determineFieldRole(fieldName, ds.systemName);

      this.nodes.set(id, {
        id,
        type: 'field',
        name: fieldName,
        systemName: ds.systemName,
        fieldType,
      });

      // 更新字段血缘信息
      if (this.fieldLineage.has(id)) {
        const info = this.fieldLineage.get(id)!;
        info.role = role;
        info.dataType = fieldType;
      } else {
        this.fieldLineage.set(id, {
          fieldName,
          systemName: ds.systemName,
          role,
          dataType: fieldType,
        });
      }
    }
  }

  /**
   * 构建血缘边
   */
  private buildEdges(): void {
    for (const pair of this.fieldPairs) {
      const sourceSystemId = this.nodeId('system', pair.sourceSystem);
      const targetSystemId = this.nodeId('system', pair.targetSystem);
      const sourceFieldId = this.nodeId('field', pair.sourceField, pair.sourceSystem);
      const targetFieldId = this.nodeId('field', pair.targetField, pair.targetSystem);

      // 添加字段节点（如果不存在）
      const sourceDs = this.datasets.find(d => d.systemName === pair.sourceSystem);
      const targetDs = this.datasets.find(d => d.systemName === pair.targetSystem);

      if (sourceDs) {
        const fieldInfo = sourceDs.fields.find(f => f.fieldName === pair.sourceField);
        this.addFieldNode(sourceDs, pair.sourceField, fieldInfo?.dataType || 'unknown');
      }

      if (targetDs) {
        const fieldInfo = targetDs.fields.find(f => f.fieldName === pair.targetField);
        this.addFieldNode(targetDs, pair.targetField, fieldInfo?.dataType || 'unknown');
      }

      // 添加系统到字段的边
      const systemToFieldId = this.edgeId(sourceSystemId, sourceFieldId);
      if (!this.edges.has(systemToFieldId)) {
        this.edges.set(systemToFieldId, {
          id: systemToFieldId,
          source: sourceSystemId,
          target: sourceFieldId,
          label: '字段',
        });
      }

      // 添加字段到字段的边（数据流）
      const fieldToFieldId = this.edgeId(sourceFieldId, targetFieldId);
      if (!this.edges.has(fieldToFieldId)) {
        // 确定边的标签
        let label = '数据流';
        if (pair.severity === 'critical') {
          label = '冲突(严重)';
        } else if (pair.severity === 'warning') {
          label = '冲突(警告)';
        } else if (pair.severity === 'info') {
          label = '正常';
        }

        this.edges.set(fieldToFieldId, {
          id: fieldToFieldId,
          source: sourceFieldId,
          target: targetFieldId,
          label,
        });
      }

      // 添加字段到系统的边
      const fieldToSystemId = this.edgeId(targetFieldId, targetSystemId);
      if (!this.edges.has(fieldToSystemId)) {
        this.edges.set(fieldToSystemId, {
          id: fieldToSystemId,
          source: targetFieldId,
          target: targetSystemId,
          label: '字段',
        });
      }

      // 更新字段配对信息
      const sourceFieldId2 = this.nodeId('field', pair.sourceField, pair.sourceSystem);
      const targetFieldId2 = this.nodeId('field', pair.targetField, pair.targetSystem);

      const sourceInfo = this.fieldLineage.get(sourceFieldId2);
      const targetInfo = this.fieldLineage.get(targetFieldId2);

      if (sourceInfo) {
        sourceInfo.pairedWith = pair.targetField;
        sourceInfo.targetSystem = pair.targetSystem;
      }
      if (targetInfo) {
        targetInfo.pairedWith = pair.sourceField;
      }

      // 标记冲突
      if (pair.severity !== 'info') {
        if (sourceInfo) sourceInfo.conflicts = (sourceInfo.conflicts || 0) + 1;
        if (targetInfo) targetInfo.conflicts = (targetInfo.conflicts || 0) + 1;
      }
    }
  }

  /**
   * 构建血缘图
   */
  build(): LineageGraph {
    // 清空现有数据
    this.nodes.clear();
    this.edges.clear();
    this.fieldLineage.clear();
    this.systemLineage.clear();

    // 自动推断系统关系
    this.inferSystemRelations();

    // 初始化系统节点
    this.initializeSystemNodes();

    // 构建边
    this.buildEdges();

    return {
      nodes: Array.from(this.nodes.values()),
      edges: Array.from(this.edges.values()),
    };
  }

  /**
   * 获取字段血缘信息
   */
  getFieldLineage(): Map<string, FieldLineageInfo> {
    return this.fieldLineage;
  }

  /**
   * 获取系统血缘信息
   */
  getSystemLineage(): Map<string, SystemLineageInfo> {
    return this.systemLineage;
  }

  /**
   * 获取某个字段的详细信息
   */
  getFieldInfo(fieldName: string, systemName: string): FieldLineageInfo | undefined {
    const id = this.nodeId('field', fieldName, systemName);
    return this.fieldLineage.get(id);
  }

  /**
   * 获取某个系统的详细信息
   */
  getSystemInfo(systemName: string): SystemLineageInfo | undefined {
    return this.systemLineage.get(systemName);
  }

  /**
   * 导出为 JSON 格式
   */
  toJSON(): string {
    const graph = this.build();
    const metadata = {
      generatedAt: new Date().toISOString(),
      systemCount: this.datasets.length,
      fieldPairCount: this.fieldPairs.length,
      nodeCount: graph.nodes.length,
      edgeCount: graph.edges.length,
      systemRelations: this.config.systemRelations || [],
      systemLineage: Object.fromEntries(this.systemLineage),
      fieldLineage: Object.fromEntries(this.fieldLineage),
    };

    return JSON.stringify({
      graph,
      metadata,
    }, null, 2);
  }

  /**
   * 导出血缘数据（供可视化使用）
   */
  exportForVisualization(): {
    graph: LineageGraph;
    systemLineage: Record<string, SystemLineageInfo>;
    fieldLineage: Record<string, FieldLineageInfo>;
    relations: SystemRelation[];
  } {
    const graph = this.build();

    return {
      graph,
      systemLineage: Object.fromEntries(this.systemLineage),
      fieldLineage: Object.fromEntries(this.fieldLineage),
      relations: this.config.systemRelations || [],
    };
  }
}

/**
 * 便捷函数：从数据集和字段配对构建血缘图
 */
export function buildLineageGraph(
  datasets: SystemDataset[],
  fieldPairs: FieldPair[],
  relations?: SystemRelation[]
): LineageGraph {
  const builder = new LineageBuilder({ systemRelations: relations });
  builder.setDatasets(datasets);
  builder.setFieldPairs(fieldPairs);
  return builder.build();
}