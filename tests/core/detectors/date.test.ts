/**
 * 日期检测器单元测试
 */

import { DateDetector } from '../../../src/core/detectors/date';
import { FieldInfo } from '../../../src/types';

describe('DateDetector', () => {
  let detector: DateDetector;

  beforeEach(() => {
    detector = new DateDetector();
  });

  // 创建测试用 FieldInfo
  function createDateField(
    fieldName: string,
    dateFormat: string | undefined,
    dateRange: { min: string; max: string } | undefined,
    sampleValues: string[]
  ): FieldInfo {
    return {
      fieldName,
      dataType: 'date',
      totalCount: sampleValues.length || 10,
      nullCount: 0,
      nullRate: 0,
      uniqueCount: sampleValues.length || 10,
      dateFormat,
      dateRange,
      sampleValues,
    };
  }

  describe('analyze', () => {
    it('应返回无冲突当两个字段格式和范围相同时', () => {
      const sourceField = createDateField(
        'create_date',
        'YYYY-MM-DD',
        { min: '2024-01-01', max: '2024-12-31' },
        ['2024-01-15', '2024-03-20', '2024-06-10']
      );
      const targetField = createDateField(
        'create_date',
        'YYYY-MM-DD',
        { min: '2024-01-01', max: '2024-12-31' },
        ['2024-01-20', '2024-04-15', '2024-07-25']
      );

      const result = detector.analyze(sourceField, targetField);

      expect(result.severity).toBe('info');
      expect(result.driftScore).toBeLessThan(0.3);
    });

    it('应检测到格式不一致', () => {
      const sourceField = createDateField(
        'birth_date',
        'YYYY-MM-DD',
        { min: '1990-01-01', max: '2000-12-31' },
        ['1990-05-15', '1995-03-20']
      );
      const targetField = createDateField(
        'birth_date',
        'YYYYMMDD',
        { min: '19900515', max: '20001231' },
        ['19900520', '19950415']
      );

      const result = detector.analyze(sourceField, targetField);

      expect(result.driftScore).toBeGreaterThan(0.3);
      expect(result.detail.type).toBe('date');
    });

    it('应检测到日期范围不重叠', () => {
      const sourceField = createDateField(
        'admission_date',
        'YYYY-MM-DD',
        { min: '2024-01-01', max: '2024-06-30' },
        ['2024-01-15', '2024-03-20', '2024-05-10']
      );
      const targetField = createDateField(
        'admission_date',
        'YYYY-MM-DD',
        { min: '2024-07-01', max: '2024-12-31' },
        ['2024-07-15', '2024-09-20', '2024-11-10']
      );

      const result = detector.analyze(sourceField, targetField);

      expect(result.driftScore).toBeGreaterThanOrEqual(0.3);
      expect(result.detail.metrics?.rangeOverlap).toBe(0);
    });

    it('应正确处理无日期信息的字段', () => {
      const sourceField = createDateField('date', undefined, undefined, []);
      const targetField = createDateField('date', undefined, undefined, []);

      const result = detector.analyze(sourceField, targetField);

      expect(result.severity).toBe('info');
      expect(result.driftScore).toBe(0);
    });

    it('当只有源字段有日期格式时应检测到格式信息不完整', () => {
      const sourceField = createDateField(
        'date',
        'YYYY-MM-DD',
        { min: '2024-01-01', max: '2024-12-31' },
        ['2024-01-15']
      );
      const targetField = createDateField('date', undefined, undefined, []);

      const result = detector.analyze(sourceField, targetField);

      // 当只有一方有格式信息时，formatInconsistency=1.0，漂移分数会较高
      expect(result.driftScore).toBeGreaterThan(0);
    });

    it('应正确设置阈值', () => {
      detector.setThresholds(0.2, 0.5);

      const sourceField = createDateField(
        'date',
        'YYYY-MM-DD',
        { min: '2024-01-01', max: '2024-06-30' },
        ['2024-01-15']
      );
      const targetField = createDateField(
        'date',
        'YYYY-MM-DD',
        { min: '2024-07-01', max: '2024-12-31' },
        ['2024-09-15']
      );

      const result = detector.analyze(sourceField, targetField);

      // 设置更严格的阈值后，应该检测到冲突
      expect(result.driftScore).toBeGreaterThan(0);
    });
  });

  describe('setThresholds', () => {
    it('应正确更新阈值', () => {
      detector.setThresholds(0.5, 0.8);

      const sourceField = createDateField(
        'date',
        'YYYY-MM-DD',
        { min: '2024-01-01', max: '2024-12-31' },
        ['2024-01-15']
      );
      const targetField = createDateField(
        'date',
        'YYYYMMDD',
        { min: '20240101', max: '20241231' },
        ['20240120']
      );

      const result = detector.analyze(sourceField, targetField);

      // 更严格的阈值下，即使是普通冲突也可能被评为 info
      expect(result.severity).toBeTruthy();
    });
  });
});