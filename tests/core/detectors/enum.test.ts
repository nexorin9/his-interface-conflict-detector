/**
 * 枚举字段冲突检测器单元测试
 */

import { EnumDetector } from '../../../src/core/detectors/enum';
import { FieldInfo } from '../../../src/types';

describe('EnumDetector', () => {
  let detector: EnumDetector;

  beforeEach(() => {
    detector = new EnumDetector({ warningThreshold: 0.3, criticalThreshold: 0.6 });
  });

  /**
   * 创建模拟枚举字段
   */
  function createEnumField(
    fieldName: string,
    distribution: { value: string; count: number; percentage: number }[]
  ): FieldInfo {
    const totalCount = distribution.reduce((sum, d) => sum + d.count, 0);
    return {
      fieldName,
      dataType: 'enum',
      totalCount,
      nullCount: 0,
      nullRate: 0,
      uniqueCount: distribution.length,
      enumDistribution: distribution,
      sampleValues: distribution.map(d => d.value),
    };
  }

  describe('IoU 计算', () => {
    it('应正确识别完全相同的枚举值集合', () => {
      const field1 = createEnumField('gender', [
        { value: 'M', count: 50, percentage: 0.5 },
        { value: 'F', count: 50, percentage: 0.5 },
      ]);
      const field2 = createEnumField('gender', [
        { value: 'M', count: 50, percentage: 0.5 },
        { value: 'F', count: 50, percentage: 0.5 },
      ]);

      const result = detector.analyze(field1, field2);

      expect(result.detail.metrics?.iou).toBe(1);
      expect(result.driftScore).toBeLessThan(0.1);
      expect(result.severity).toBe('info');
    });

    it('应正确识别完全不同枚举值集合', () => {
      const field1 = createEnumField('status', [
        { value: 'A', count: 30, percentage: 0.3 },
        { value: 'B', count: 40, percentage: 0.4 },
        { value: 'C', count: 30, percentage: 0.3 },
      ]);
      const field2 = createEnumField('status', [
        { value: 'X', count: 30, percentage: 0.3 },
        { value: 'Y', count: 40, percentage: 0.4 },
        { value: 'Z', count: 30, percentage: 0.3 },
      ]);

      const result = detector.analyze(field1, field2);

      // 完全不同集合 IoU = 0
      expect(result.detail.metrics?.iou).toBe(0);
      expect(result.driftScore).toBeGreaterThan(0.8);
      expect(result.severity).toBe('critical');
    });

    it('应正确识别部分重叠枚举值集合', () => {
      const field1 = createEnumField('blood_type', [
        { value: 'A', count: 30, percentage: 0.3 },
        { value: 'B', count: 20, percentage: 0.2 },
        { value: 'O', count: 30, percentage: 0.3 },
        { value: 'AB', count: 20, percentage: 0.2 },
      ]);
      const field2 = createEnumField('blood_type', [
        { value: 'A', count: 25, percentage: 0.25 },
        { value: 'B', count: 25, percentage: 0.25 },
        { value: 'X', count: 25, percentage: 0.25 },
        { value: 'Y', count: 25, percentage: 0.25 },
      ]);

      const result = detector.analyze(field1, field2);

      // 部分重叠 IoU 应该在 0.25 左右 (2/7)
      expect(result.detail.metrics?.iou).toBeGreaterThan(0.2);
      expect(result.detail.metrics?.iou).toBeLessThan(0.5);
    });

    it('应正确处理子集关系', () => {
      const field1 = createEnumField('category', [
        { value: 'A', count: 50, percentage: 0.5 },
        { value: 'B', count: 30, percentage: 0.3 },
        { value: 'C', count: 20, percentage: 0.2 },
      ]);
      const field2 = createEnumField('category', [
        { value: 'A', count: 70, percentage: 0.7 },
        { value: 'B', count: 30, percentage: 0.3 },
      ]);

      const result = detector.analyze(field1, field2);

      // B 是 A 的子集，IoU = 2/3
      expect(result.detail.metrics?.iou).toBe(2 / 3);
    });
  });

  describe('枚举值偏移方向检测', () => {
    it('应正确识别占比增加的值', () => {
      const field1 = createEnumField('payment', [
        { value: 'cash', count: 60, percentage: 0.6 },
        { value: 'card', count: 30, percentage: 0.3 },
        { value: 'transfer', count: 10, percentage: 0.1 },
      ]);
      const field2 = createEnumField('payment', [
        { value: 'cash', count: 30, percentage: 0.3 },
        { value: 'card', count: 50, percentage: 0.5 },
        { value: 'transfer', count: 20, percentage: 0.2 },
      ]);

      const result = detector.analyze(field1, field2);

      // card 从 30% 增加到 50%，transfer 从 10% 增加到 20%
      expect(result.detail.description).toContain('card');
      expect(result.detail.description).toContain('transfer');
    });

    it('应正确识别占比减少的值', () => {
      const field1 = createEnumField('method', [
        { value: 'online', count: 80, percentage: 0.8 },
        { value: 'offline', count: 20, percentage: 0.2 },
      ]);
      const field2 = createEnumField('method', [
        { value: 'online', count: 30, percentage: 0.3 },
        { value: 'offline', count: 70, percentage: 0.7 },
      ]);

      const result = detector.analyze(field1, field2);

      // online 从 80% 减少到 30%
      expect(result.detail.description).toContain('online');
    });

    it('应正确识别新增和消失的值', () => {
      const field1 = createEnumField('channel', [
        { value: 'web', count: 40, percentage: 0.4 },
        { value: 'app', count: 60, percentage: 0.6 },
      ]);
      const field2 = createEnumField('channel', [
        { value: 'web', count: 30, percentage: 0.3 },
        { value: 'mini_program', count: 40, percentage: 0.4 },
        { value: 'official_account', count: 30, percentage: 0.3 },
      ]);

      const result = detector.analyze(field1, field2);

      // app 消失了，mini_program 和 official_account 是新增的
      expect(result.detail.description).toContain('app');
      expect(result.detail.description).toContain('mini_program');
    });
  });

  describe('完全冲突检测', () => {
    it('应正确识别完全冲突（枚举值集合完全不同）', () => {
      const field1 = createEnumField('level', [
        { value: 'low', count: 33, percentage: 0.33 },
        { value: 'medium', count: 34, percentage: 0.34 },
        { value: 'high', count: 33, percentage: 0.33 },
      ]);
      const field2 = createEnumField('level', [
        { value: 'level_1', count: 50, percentage: 0.5 },
        { value: 'level_2', count: 30, percentage: 0.3 },
        { value: 'level_3', count: 20, percentage: 0.2 },
      ]);

      const result = detector.analyze(field1, field2);

      expect(result.detail.metrics?.iou).toBe(0);
      expect(result.severity).toBe('critical');
      expect(result.detail.description).toContain('完全冲突');
    });
  });

  describe('阈值和严重级别', () => {
    it('应正确识别严重冲突 (drift > 0.6)', () => {
      const field1 = createEnumField('type', [
        { value: 'A', count: 50, percentage: 0.5 },
        { value: 'B', count: 50, percentage: 0.5 },
      ]);
      const field2 = createEnumField('type', [
        { value: 'X', count: 50, percentage: 0.5 },
        { value: 'Y', count: 50, percentage: 0.5 },
      ]);

      const result = detector.analyze(field1, field2);

      expect(result.severity).toBe('critical');
      expect(result.driftScore).toBeGreaterThan(0.6);
    });

    it('应正确识别警告 (0.3 < drift <= 0.6)', () => {
      const field1 = createEnumField('grade', [
        { value: 'A', count: 40, percentage: 0.4 },
        { value: 'B', count: 35, percentage: 0.35 },
        { value: 'C', count: 25, percentage: 0.25 },
      ]);
      const field2 = createEnumField('grade', [
        { value: 'A', count: 20, percentage: 0.2 },
        { value: 'B', count: 50, percentage: 0.5 },
        { value: 'C', count: 30, percentage: 0.3 },
      ]);

      const result = detector.analyze(field1, field2);

      expect(result.severity).toBe('warning');
      expect(result.driftScore).toBeGreaterThan(0.3);
      expect(result.driftScore).toBeLessThanOrEqual(0.6);
    });

    it('应正确识别正常 (drift <= 0.3)', () => {
      const field1 = createEnumField('size', [
        { value: 'S', count: 30, percentage: 0.3 },
        { value: 'M', count: 40, percentage: 0.4 },
        { value: 'L', count: 30, percentage: 0.3 },
      ]);
      const field2 = createEnumField('size', [
        { value: 'S', count: 32, percentage: 0.32 },
        { value: 'M', count: 38, percentage: 0.38 },
        { value: 'L', count: 30, percentage: 0.3 },
      ]);

      const result = detector.analyze(field1, field2);

      expect(result.severity).toBe('info');
      expect(result.driftScore).toBeLessThanOrEqual(0.3);
    });
  });

  describe('边界情况', () => {
    it('应处理空枚举值', () => {
      const field1: FieldInfo = {
        fieldName: 'empty',
        dataType: 'enum',
        totalCount: 0,
        nullCount: 0,
        nullRate: 0,
        uniqueCount: 0,
        sampleValues: [],
      };
      const field2: FieldInfo = {
        fieldName: 'empty',
        dataType: 'enum',
        totalCount: 0,
        nullCount: 0,
        nullRate: 0,
        uniqueCount: 0,
        sampleValues: [],
      };

      const result = detector.analyze(field1, field2);

      expect(result.driftScore).toBe(0);
      expect(result.severity).toBe('info');
      expect(result.detail.description).toContain('无足够枚举数据');
    });

    it('应处理单值枚举', () => {
      const field1 = createEnumField('flag', [
        { value: 'yes', count: 100, percentage: 1.0 },
      ]);
      const field2 = createEnumField('flag', [
        { value: 'yes', count: 80, percentage: 0.8 },
        { value: 'no', count: 20, percentage: 0.2 },
      ]);

      const result = detector.analyze(field1, field2);

      expect(result.driftScore).toBeGreaterThan(0);
      expect(result.detail.metrics?.iou).toBeLessThan(1);
    });

    it('应处理相同枚举值但不同分布', () => {
      const field1 = createEnumField('result', [
        { value: 'pass', count: 90, percentage: 0.9 },
        { value: 'fail', count: 10, percentage: 0.1 },
      ]);
      const field2 = createEnumField('result', [
        { value: 'pass', count: 60, percentage: 0.6 },
        { value: 'fail', count: 40, percentage: 0.4 },
      ]);

      const result = detector.analyze(field1, field2);

      // 相同枚举值但分布差异大
      expect(result.detail.metrics?.iou).toBe(1);
      expect(result.driftScore).toBeGreaterThan(0.3);
    });
  });

  describe('阈值配置', () => {
    it('应允许自定义阈值', () => {
      const customDetector = new EnumDetector({ warningThreshold: 0.2, criticalThreshold: 0.4 });

      const field1 = createEnumField('v1', [
        { value: 'A', count: 50, percentage: 0.5 },
        { value: 'B', count: 50, percentage: 0.5 },
      ]);
      const field2 = createEnumField('v2', [
        { value: 'A', count: 40, percentage: 0.4 },
        { value: 'B', count: 60, percentage: 0.6 },
      ]);

      const result = customDetector.analyze(field1, field2);

      expect(result.severity).toBeDefined();
    });

    it('应允许动态调整阈值', () => {
      detector.setThresholds(0.1, 0.2);

      const field1 = createEnumField('val', [
        { value: 'A', count: 50, percentage: 0.5 },
        { value: 'B', count: 50, percentage: 0.5 },
      ]);
      const field2 = createEnumField('val', [
        { value: 'X', count: 50, percentage: 0.5 },
        { value: 'Y', count: 50, percentage: 0.5 },
      ]);

      const result = detector.analyze(field1, field2);

      expect(result.severity).toBe('critical');
    });
  });

  describe('漂移分数计算', () => {
    it('漂移分数应在 0-1 范围内', () => {
      const field1 = createEnumField('v1', [
        { value: 'A', count: 33, percentage: 0.33 },
        { value: 'B', count: 33, percentage: 0.33 },
        { value: 'C', count: 34, percentage: 0.34 },
      ]);
      const field2 = createEnumField('v2', [
        { value: 'X', count: 33, percentage: 0.33 },
        { value: 'Y', count: 33, percentage: 0.33 },
        { value: 'Z', count: 34, percentage: 0.34 },
      ]);

      const result = detector.analyze(field1, field2);

      expect(result.driftScore).toBeGreaterThanOrEqual(0);
      expect(result.driftScore).toBeLessThanOrEqual(1);
    });

    it('IoU 应在 0-1 范围内', () => {
      const field1 = createEnumField('t1', [
        { value: 'A', count: 50, percentage: 0.5 },
        { value: 'B', count: 50, percentage: 0.5 },
      ]);
      const field2 = createEnumField('t2', [
        { value: 'C', count: 50, percentage: 0.5 },
        { value: 'D', count: 50, percentage: 0.5 },
      ]);

      const result = detector.analyze(field1, field2);

      expect(result.detail.metrics?.iou).toBeGreaterThanOrEqual(0);
      expect(result.detail.metrics?.iou).toBeLessThanOrEqual(1);
    });
  });

  describe('分布漂移', () => {
    it('应检测到相同枚举值但不同分布的漂移', () => {
      const field1 = createEnumField('opinion', [
        { value: 'positive', count: 80, percentage: 0.8 },
        { value: 'neutral', count: 15, percentage: 0.15 },
        { value: 'negative', count: 5, percentage: 0.05 },
      ]);
      const field2 = createEnumField('opinion', [
        { value: 'positive', count: 30, percentage: 0.3 },
        { value: 'neutral', count: 40, percentage: 0.4 },
        { value: 'negative', count: 30, percentage: 0.3 },
      ]);

      const result = detector.analyze(field1, field2);

      // 相同枚举值但分布完全不同
      expect(result.detail.metrics?.iou).toBe(1);
      expect(result.driftScore).toBeGreaterThan(0.5);
    });
  });
});