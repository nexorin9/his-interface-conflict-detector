/**
 * 数值字段冲突检测器单元测试
 */

import { NumericDetector } from '../../../src/core/detectors/numeric';
import { FieldInfo } from '../../../src/types';

describe('NumericDetector', () => {
  let detector: NumericDetector;

  beforeEach(() => {
    detector = new NumericDetector({ warningThreshold: 0.3, criticalThreshold: 0.6 });
  });

  /**
   * 创建模拟数值字段
   */
  function createNumericField(fieldName: string, samples: string[], range?: { min: number; max: number; mean: number; stdDev: number; median: number }): FieldInfo {
    return {
      fieldName,
      dataType: 'number',
      totalCount: samples.length,
      nullCount: 0,
      nullRate: 0,
      uniqueCount: new Set(samples).size,
      numericRange: range ?? {
        min: 0,
        max: 100,
        mean: 50,
        stdDev: 10,
        median: 50,
      },
      sampleValues: samples,
    };
  }

  describe('KS 检验', () => {
    it('应正确识别完全相同分布', () => {
      const field1 = createNumericField('age', ['25', '30', '35', '40', '45'], { min: 25, max: 45, mean: 35, stdDev: 8, median: 35 });
      const field2 = createNumericField('age', ['25', '30', '35', '40', '45'], { min: 25, max: 45, mean: 35, stdDev: 8, median: 35 });

      const result = detector.analyze(field1, field2);

      // 完全相同的数据 KS 统计量应该接近 0
      expect(result.detail.metrics?.ksStatistic).toBeLessThan(0.1);
      expect(result.driftScore).toBeLessThan(0.1);
      expect(result.severity).toBe('info');
    });

    it('应正确识别完全不同分布', () => {
      const field1 = createNumericField('age', ['1', '2', '3', '4', '5'], { min: 1, max: 5, mean: 3, stdDev: 1.5, median: 3 });
      const field2 = createNumericField('age', ['100', '200', '300', '400', '500'], { min: 100, max: 500, mean: 300, stdDev: 150, median: 300 });

      const result = detector.analyze(field1, field2);

      // 完全不同分布 KS 统计量应该接近 1
      expect(result.detail.metrics?.ksStatistic).toBeGreaterThan(0.8);
      expect(result.driftScore).toBeGreaterThan(0.5);
      expect(result.severity).toBe('critical');
    });

    it('应正确识别部分重叠分布', () => {
      const field1 = createNumericField('score', ['10', '20', '30', '40', '50'], { min: 10, max: 50, mean: 30, stdDev: 15, median: 30 });
      const field2 = createNumericField('score', ['30', '40', '50', '60', '70'], { min: 30, max: 70, mean: 50, stdDev: 15, median: 50 });

      const result = detector.analyze(field1, field2);

      // 部分重叠分布 KS 应该在 0.2-0.6 之间
      expect(result.detail.metrics?.ksStatistic).toBeGreaterThan(0.1);
      expect(result.detail.metrics?.ksStatistic).toBeLessThan(0.9);
    });
  });

  describe('均值/标准差差异', () => {
    it('应检测均值偏移', () => {
      const field1 = createNumericField('price', ['100', '110', '120', '130', '140'], { min: 100, max: 140, mean: 120, stdDev: 15, median: 120 });
      const field2 = createNumericField('price', ['200', '210', '220', '230', '240'], { min: 200, max: 240, mean: 220, stdDev: 15, median: 220 });

      const result = detector.analyze(field1, field2);

      expect(result.detail.metrics?.meanDiff).toBeGreaterThan(0.5);
      expect(result.detail.description).toContain('均值');
    });

    it('应检测标准差差异', () => {
      const field1 = createNumericField('value', ['45', '50', '55', '60', '65'], { min: 45, max: 65, mean: 55, stdDev: 8, median: 55 });
      const field2 = createNumericField('value', ['20', '50', '80', '90', '95'], { min: 20, max: 95, mean: 67, stdDev: 30, median: 80 });

      const result = detector.analyze(field1, field2);

      expect(result.detail.metrics?.stdDiff).toBeGreaterThan(0.3);
    });
  });

  describe('值域重叠度', () => {
    it('应正确计算完全重叠', () => {
      const field1 = createNumericField('temp', ['20', '21', '22', '23', '24'], { min: 20, max: 24, mean: 22, stdDev: 1.5, median: 22 });
      const field2 = createNumericField('temp', ['20', '21', '22', '23', '24'], { min: 20, max: 24, mean: 22, stdDev: 1.5, median: 22 });

      const result = detector.analyze(field1, field2);

      expect(result.detail.metrics?.rangeOverlap).toBe(1);
    });

    it('应正确计算部分重叠', () => {
      const field1 = createNumericField('temp', ['0', '10', '20', '30', '40'], { min: 0, max: 40, mean: 20, stdDev: 15, median: 20 });
      const field2 = createNumericField('temp', ['20', '30', '40', '50', '60'], { min: 20, max: 60, mean: 40, stdDev: 15, median: 40 });

      const result = detector.analyze(field1, field2);

      expect(result.detail.metrics?.rangeOverlap).toBeGreaterThan(0.2);
      expect(result.detail.metrics?.rangeOverlap).toBeLessThan(0.8);
    });

    it('应正确处理无重叠', () => {
      const field1 = createNumericField('temp', ['1', '2', '3', '4', '5'], { min: 1, max: 5, mean: 3, stdDev: 1.5, median: 3 });
      const field2 = createNumericField('temp', ['100', '101', '102', '103', '104'], { min: 100, max: 104, mean: 102, stdDev: 1.5, median: 102 });

      const result = detector.analyze(field1, field2);

      expect(result.detail.metrics?.rangeOverlap).toBe(0);
    });
  });

  describe('阈值和严重级别', () => {
    it('应正确识别严重冲突 (drift > 0.6)', () => {
      const field1 = createNumericField('amt', ['1', '2', '3', '4', '5'], { min: 1, max: 5, mean: 3, stdDev: 1.5, median: 3 });
      const field2 = createNumericField('amt', ['1000', '2000', '3000', '4000', '5000'], { min: 1000, max: 5000, mean: 3000, stdDev: 1500, median: 3000 });

      const result = detector.analyze(field1, field2);

      expect(result.severity).toBe('critical');
      expect(result.driftScore).toBeGreaterThan(0.6);
    });

    it('应正确识别警告 (0.3 < drift <= 0.6)', () => {
      const field1 = createNumericField('score', ['50', '55', '60', '65', '70'], { min: 50, max: 70, mean: 60, stdDev: 8, median: 60 });
      const field2 = createNumericField('score', ['60', '70', '80', '90', '100'], { min: 60, max: 100, mean: 80, stdDev: 15, median: 80 });

      const result = detector.analyze(field1, field2);

      expect(result.severity).toBe('warning');
      expect(result.driftScore).toBeGreaterThan(0.3);
      expect(result.driftScore).toBeLessThanOrEqual(0.6);
    });

    it('应正确识别正常 (drift <= 0.3)', () => {
      const field1 = createNumericField('weight', ['60', '62', '65', '68', '70'], { min: 60, max: 70, mean: 65, stdDev: 4, median: 65 });
      const field2 = createNumericField('weight', ['61', '63', '66', '69', '71'], { min: 61, max: 71, mean: 66, stdDev: 4, median: 66 });

      const result = detector.analyze(field1, field2);

      expect(result.severity).toBe('info');
      expect(result.driftScore).toBeLessThanOrEqual(0.3);
    });
  });

  describe('边界情况', () => {
    it('应处理空样本值', () => {
      const field1 = createNumericField('empty', []);
      const field2 = createNumericField('empty', []);

      const result = detector.analyze(field1, field2);

      expect(result.driftScore).toBe(0);
      expect(result.severity).toBe('info');
      expect(result.detail.description).toContain('无足够数值数据');
    });

    it('应处理非数值样本', () => {
      const field1 = createNumericField('mixed', ['a', 'b', 'c']);
      const field2 = createNumericField('mixed', ['x', 'y', 'z']);

      const result = detector.analyze(field1, field2);

      expect(result.driftScore).toBe(0);
      expect(result.severity).toBe('info');
    });

    it('应正确处理单点分布', () => {
      const field1 = createNumericField('single', ['5', '5', '5', '5', '5'], { min: 5, max: 5, mean: 5, stdDev: 0, median: 5 });
      const field2 = createNumericField('single', ['5', '5', '5', '5', '5'], { min: 5, max: 5, mean: 5, stdDev: 0, median: 5 });

      const result = detector.analyze(field1, field2);

      expect(result.detail.metrics?.ksStatistic).toBe(0);
      expect(result.driftScore).toBe(0);
    });
  });

  describe('阈值配置', () => {
    it('应允许自定义阈值', () => {
      const customDetector = new NumericDetector({ warningThreshold: 0.2, criticalThreshold: 0.4 });

      const field1 = createNumericField('val', ['10', '20', '30', '40', '50'], { min: 10, max: 50, mean: 30, stdDev: 15, median: 30 });
      const field2 = createNumericField('val', ['15', '25', '35', '45', '55'], { min: 15, max: 55, mean: 35, stdDev: 15, median: 35 });

      const result = customDetector.analyze(field1, field2);

      // 自定义阈值后同一个分析结果可能分级不同
      expect(result.severity).toBeDefined();
    });

    it('应允许动态调整阈值', () => {
      detector.setThresholds(0.1, 0.2);

      const field1 = createNumericField('val', ['10', '20', '30', '40', '50'], { min: 10, max: 50, mean: 30, stdDev: 15, median: 30 });
      const field2 = createNumericField('val', ['60', '70', '80', '90', '100'], { min: 60, max: 100, mean: 80, stdDev: 15, median: 80 });

      const result = detector.analyze(field1, field2);

      expect(result.severity).toBe('critical');
    });
  });

  describe('漂移分数计算', () => {
    it('漂移分数应在 0-1 范围内', () => {
      const field1 = createNumericField('v1', ['1', '2', '3', '4', '5'], { min: 1, max: 5, mean: 3, stdDev: 1.5, median: 3 });
      const field2 = createNumericField('v2', ['10', '20', '30', '40', '50'], { min: 10, max: 50, mean: 30, stdDev: 15, median: 30 });

      const result = detector.analyze(field1, field2);

      expect(result.driftScore).toBeGreaterThanOrEqual(0);
      expect(result.driftScore).toBeLessThanOrEqual(1);
    });

    it('KS 统计量应在 0-1 范围内', () => {
      const field1 = createNumericField('v1', Array.from({ length: 100 }, (_, i) => String(i)), { min: 0, max: 99, mean: 49.5, stdDev: 29, median: 49.5 });
      const field2 = createNumericField('v2', Array.from({ length: 100 }, (_, i) => String(i * 2)), { min: 0, max: 198, mean: 99, stdDev: 57, median: 98 });

      const result = detector.analyze(field1, field2);

      expect(result.detail.metrics?.ksStatistic).toBeGreaterThanOrEqual(0);
      expect(result.detail.metrics?.ksStatistic).toBeLessThanOrEqual(1);
    });
  });
});
