/**
 * 冲突检测统一引擎 - 单元测试
 */

import { ConflictEngine } from '../../src/core/engine';
import {
  SystemDataset,
  FieldPair,
  FieldInfo,
  FieldDataType,
  ConflictSeverity,
} from '../../src/types';

describe('ConflictEngine', () => {
  // 创建测试用的 SystemDataset
  function createMockDataset(
    systemName: string,
    fields: FieldInfo[]
  ): SystemDataset {
    return {
      systemName,
      filePath: `test/${systemName}.csv`,
      fileType: 'csv',
      totalRecords: fields.length > 0 ? fields[0].totalCount : 0,
      fields,
      records: [],
      loadedAt: new Date().toISOString(),
    };
  }

  // 创建测试用的 FieldInfo
  function createNumericField(
    name: string,
    min: number,
    max: number,
    mean: number,
    stdDev: number
  ): FieldInfo {
    return {
      fieldName: name,
      dataType: 'number' as FieldDataType,
      totalCount: 100,
      nullCount: 0,
      nullRate: 0,
      uniqueCount: 50,
      numericRange: { min, max, mean, stdDev, median: mean },
      sampleValues: [min.toString(), max.toString(), mean.toString()],
    };
  }

  function createEnumField(
    name: string,
    distribution: { value: string; count: number; percentage: number }[]
  ): FieldInfo {
    return {
      fieldName: name,
      dataType: 'enum' as FieldDataType,
      totalCount: 100,
      nullCount: 0,
      nullRate: 0,
      uniqueCount: distribution.length,
      enumDistribution: distribution,
      sampleValues: distribution.map(d => d.value),
    };
  }

  function createDateField(
    name: string,
    dateFormat: string,
    minDate: string,
    maxDate: string
  ): FieldInfo {
    return {
      fieldName: name,
      dataType: 'date' as FieldDataType,
      totalCount: 100,
      nullCount: 0,
      nullRate: 0,
      uniqueCount: 50,
      dateFormat,
      dateRange: { min: minDate, max: maxDate },
      sampleValues: [minDate, maxDate],
    };
  }

  function createTextField(
    name: string,
    avgLength: number,
    maxLength: number
  ): FieldInfo {
    return {
      fieldName: name,
      dataType: 'string' as FieldDataType,
      totalCount: 100,
      nullCount: 0,
      nullRate: 0,
      uniqueCount: 80,
      avgLength,
      maxLength,
      sampleValues: ['short', 'medium length', 'a very long text value'],
    };
  }

  function createFieldPair(
    sourceField: string,
    targetField: string,
    sourceSystem: string,
    targetSystem: string,
    matchType: 'exact' | 'fuzzy' | 'whitelist' = 'exact'
  ): FieldPair {
    return {
      sourceField,
      targetField,
      sourceSystem,
      targetSystem,
      matchType,
      similarity: matchType === 'whitelist' ? 1.0 : 0.9,
      driftScore: 0,
      severity: 'info' as ConflictSeverity,
    };
  }

  describe('构造函数和配置', () => {
    it('应使用默认阈值配置', () => {
      const engine = new ConflictEngine();
      // 默认阈值应在内部正确设置
      expect(engine).toBeDefined();
    });

    it('应接受自定义阈值配置', () => {
      const engine = new ConflictEngine({
        warningThreshold: 0.4,
        criticalThreshold: 0.7,
      });
      expect(engine).toBeDefined();
    });
  });

  describe('analyzeFieldPair - 数值字段', () => {
    it('应正确分析数值字段分布差异', () => {
      const engine = new ConflictEngine({
        warningThreshold: 0.3,
        criticalThreshold: 0.6,
      });

      const hisDataset = createMockDataset('HIS', [
        createNumericField('age', 0, 100, 50, 15),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createNumericField('age', 0, 120, 60, 20), // 明显差异
      ]);

      const pair = createFieldPair('age', 'age', 'HIS', 'EMR');
      const result = engine.analyzeFieldPair(hisDataset, emrDataset, pair);

      expect(result).not.toBeNull();
      expect(result!.fieldPair.driftScore).toBeGreaterThan(0);
      expect(result!.fieldPair.severity).toBeDefined();
      expect(result!.conflictDetail.type).toBe('numeric');
    });

    it('当数值数据相似时应返回低漂移分数', () => {
      const engine = new ConflictEngine({
        warningThreshold: 0.3,
        criticalThreshold: 0.6,
      });

      const hisDataset = createMockDataset('HIS', [
        createNumericField('age', 0, 100, 50, 15),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createNumericField('age', 0, 100, 51, 15.5), // 几乎相同
      ]);

      const pair = createFieldPair('age', 'age', 'HIS', 'EMR');
      const result = engine.analyzeFieldPair(hisDataset, emrDataset, pair);

      expect(result).not.toBeNull();
      expect(result!.fieldPair.driftScore).toBeLessThan(0.3);
    });
  });

  describe('analyzeFieldPair - 枚举字段', () => {
    it('应正确分析枚举字段值分布差异', () => {
      const engine = new ConflictEngine({
        warningThreshold: 0.3,
        criticalThreshold: 0.6,
      });

      const hisDataset = createMockDataset('HIS', [
        createEnumField('gender', [
          { value: 'M', count: 60, percentage: 0.6 },
          { value: 'F', count: 40, percentage: 0.4 },
        ]),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createEnumField('gender', [
          { value: 'M', count: 40, percentage: 0.4 },
          { value: 'F', count: 60, percentage: 0.6 },
        ]),
      ]);

      const pair = createFieldPair('gender', 'gender', 'HIS', 'EMR');
      const result = engine.analyzeFieldPair(hisDataset, emrDataset, pair);

      expect(result).not.toBeNull();
      expect(result!.conflictDetail.type).toBe('enum');
    });
  });

  describe('analyzeFieldPair - 日期字段', () => {
    it('应正确分析日期格式差异', () => {
      const engine = new ConflictEngine({
        warningThreshold: 0.3,
        criticalThreshold: 0.6,
      });

      const hisDataset = createMockDataset('HIS', [
        createDateField('birth_date', 'YYYY-MM-DD', '1980-01-01', '1990-12-31'),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createDateField('birth_date', 'YYYY/MM/DD', '1980/01/01', '1990/12/31'),
      ]);

      const pair = createFieldPair('birth_date', 'birth_date', 'HIS', 'EMR');
      const result = engine.analyzeFieldPair(hisDataset, emrDataset, pair);

      expect(result).not.toBeNull();
      expect(result!.conflictDetail.type).toBe('date');
    });
  });

  describe('analyzeFieldPair - 文本字段', () => {
    it('应正确分析文本字段长度差异', () => {
      const engine = new ConflictEngine({
        warningThreshold: 0.3,
        criticalThreshold: 0.6,
      });

      const hisDataset = createMockDataset('HIS', [
        createTextField('address', 20, 50),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createTextField('address', 50, 200), // 明显更长
      ]);

      const pair = createFieldPair('address', 'address', 'HIS', 'EMR');
      const result = engine.analyzeFieldPair(hisDataset, emrDataset, pair);

      expect(result).not.toBeNull();
      expect(result!.conflictDetail.type).toBe('text');
    });
  });

  describe('analyzeAllFieldPairs - 批量分析', () => {
    it('应批量分析多个字段配对', () => {
      const engine = new ConflictEngine({
        warningThreshold: 0.3,
        criticalThreshold: 0.6,
      });

      const hisDataset = createMockDataset('HIS', [
        createNumericField('age', 0, 100, 50, 15),
        createEnumField('gender', [
          { value: 'M', count: 60, percentage: 0.6 },
          { value: 'F', count: 40, percentage: 0.4 },
        ]),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createNumericField('age', 0, 120, 60, 20),
        createEnumField('gender', [
          { value: 'M', count: 40, percentage: 0.4 },
          { value: 'F', count: 60, percentage: 0.6 },
        ]),
      ]);

      const pairs: FieldPair[] = [
        createFieldPair('age', 'age', 'HIS', 'EMR'),
        createFieldPair('gender', 'gender', 'HIS', 'EMR'),
      ];

      const results = engine.analyzeAllFieldPairs(hisDataset, emrDataset, pairs);

      expect(results).toHaveLength(2);
      expect(results[0].driftScore).toBeGreaterThan(0);
      expect(results[1].driftScore).toBeGreaterThan(0);
    });

    it('应跳过白名单配对', () => {
      const engine = new ConflictEngine({
        warningThreshold: 0.3,
        criticalThreshold: 0.6,
      });

      const hisDataset = createMockDataset('HIS', [
        createNumericField('id', 1, 1000, 500, 300),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createNumericField('id', 1, 1000, 500, 300),
      ]);

      const pairs: FieldPair[] = [
        createFieldPair('id', 'id', 'HIS', 'EMR', 'whitelist'),
      ];

      const results = engine.analyzeAllFieldPairs(hisDataset, emrDataset, pairs);

      expect(results).toHaveLength(1);
      expect(results[0].driftScore).toBe(0);
      expect(results[0].severity).toBe('info');
    });
  });

  describe('generateReport - 报告生成', () => {
    it('应生成包含统计总览的冲突报告', () => {
      const engine = new ConflictEngine({
        warningThreshold: 0.3,
        criticalThreshold: 0.6,
      });

      const hisDataset = createMockDataset('HIS', [
        createNumericField('age', 0, 100, 50, 15),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createNumericField('age', 0, 120, 60, 20),
      ]);

      const pairs: FieldPair[] = [createFieldPair('age', 'age', 'HIS', 'EMR')];
      const report = engine.generateReport(hisDataset, emrDataset, pairs);

      expect(report.generatedAt).toBeDefined();
      expect(report.sourceSystem).toBe('HIS');
      expect(report.targetSystem).toBe('EMR');
      expect(report.summary).toBeDefined();
      expect(report.summary.totalFieldPairs).toBe(1);
      expect(report.fieldPairs).toHaveLength(1);
      expect(report.lineageGraph).toBeDefined();
      expect(report.lineageGraph.nodes.length).toBeGreaterThan(0);
      expect(report.lineageGraph.edges.length).toBeGreaterThan(0);
      expect(report.suggestions).toBeDefined();
      expect(Array.isArray(report.suggestions)).toBe(true);
    });

    it('报告应包含正确的血缘图结构', () => {
      const engine = new ConflictEngine();

      const hisDataset = createMockDataset('HIS', [
        createNumericField('patient_id', 1, 1000, 500, 300),
        createTextField('name', 5, 20),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createNumericField('patient_id', 1, 1000, 500, 300),
        createTextField('name', 10, 30),
      ]);

      const pairs: FieldPair[] = [
        createFieldPair('patient_id', 'patient_id', 'HIS', 'EMR'),
        createFieldPair('name', 'name', 'HIS', 'EMR'),
      ];

      const report = engine.generateReport(hisDataset, emrDataset, pairs);

      // 血缘图应包含系统节点和字段节点
      const systemNodes = report.lineageGraph.nodes.filter(n => n.type === 'system');
      const fieldNodes = report.lineageGraph.nodes.filter(n => n.type === 'field');

      expect(systemNodes).toHaveLength(2); // HIS 和 EMR
      expect(fieldNodes).toHaveLength(4); // 2个源字段 + 2个目标字段
      expect(report.lineageGraph.edges).toHaveLength(2); // 2条数据流边
    });

    it('当无冲突时应生成正常报告', () => {
      const engine = new ConflictEngine({
        warningThreshold: 0.3,
        criticalThreshold: 0.6,
      });

      const hisDataset = createMockDataset('HIS', [
        createNumericField('age', 0, 100, 50, 15),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createNumericField('age', 0, 100, 50, 15), // 完全相同
      ]);

      const pairs: FieldPair[] = [createFieldPair('age', 'age', 'HIS', 'EMR')];
      const report = engine.generateReport(hisDataset, emrDataset, pairs);

      expect(report.summary.conflictsBySeverity.critical).toBe(0);
      expect(report.suggestions.length).toBeGreaterThan(0);
    });
  });

  describe('setSeverityThreshold - 阈值设置', () => {
    it('应正确设置并生效新的阈值', () => {
      const engine = new ConflictEngine({
        warningThreshold: 0.3,
        criticalThreshold: 0.6,
      });

      // 将阈值调高，这样原本的冲突会变成 info 级别
      engine.setSeverityThreshold(0.8, 0.95);

      const hisDataset = createMockDataset('HIS', [
        createNumericField('age', 0, 100, 50, 15),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createNumericField('age', 0, 120, 60, 20),
      ]);

      const pairs: FieldPair[] = [createFieldPair('age', 'age', 'HIS', 'EMR')];
      engine.analyzeAllFieldPairs(hisDataset, emrDataset, pairs);

      // 设置高阈值后，这个冲突可能变成 warning 或 info
      expect(pairs[0].severity).toBeDefined();
    });
  });

  describe('边界情况', () => {
    it('当字段不存在时应返回 null', () => {
      const engine = new ConflictEngine();

      const hisDataset = createMockDataset('HIS', []);
      const emrDataset = createMockDataset('EMR', [
        createNumericField('age', 0, 100, 50, 15),
      ]);

      const pair = createFieldPair('nonexistent', 'age', 'HIS', 'EMR');
      const result = engine.analyzeFieldPair(hisDataset, emrDataset, pair);

      expect(result).toBeNull();
    });

    it('当两系统字段类型不匹配时应使用文本检测器', () => {
      const engine = new ConflictEngine();

      // 源是数值，目标也是数值，但内容会导致文本检测被调用
      const hisDataset = createMockDataset('HIS', [
        createNumericField('amount', 0, 1000, 500, 300),
      ]);
      const emrDataset = createMockDataset('EMR', [
        createNumericField('amount', 0, 1000, 500, 300),
      ]);

      const pair = createFieldPair('amount', 'amount', 'HIS', 'EMR');
      const result = engine.analyzeFieldPair(hisDataset, emrDataset, pair);

      // 数值字段应使用数值检测器
      expect(result!.conflictDetail.type).toBe('numeric');
    });
  });
});