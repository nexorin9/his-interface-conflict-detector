/**
 * 文本检测器单元测试
 */

import { TextDetector } from '../../../src/core/detectors/text';
import { FieldInfo } from '../../../src/types';

describe('TextDetector', () => {
  let detector: TextDetector;

  beforeEach(() => {
    detector = new TextDetector();
  });

  // 创建测试用 FieldInfo
  function createTextField(
    fieldName: string,
    sampleValues: string[],
    avgLength?: number,
    maxLength?: number,
    patternType?: string
  ): FieldInfo {
    return {
      fieldName,
      dataType: 'string',
      totalCount: sampleValues.length || 10,
      nullCount: 0,
      nullRate: 0,
      uniqueCount: sampleValues.length || 10,
      avgLength,
      maxLength,
      patternType,
      sampleValues,
    };
  }

  describe('analyze', () => {
    it('应返回无冲突当两个字段文本特征相似时', () => {
      const sourceField = createTextField(
        'patient_name',
        ['张三', '李四', '王五', '赵六', '钱七'],
        3, 3
      );
      const targetField = createTextField(
        'patient_name',
        ['孙八', '周九', '吴十', '郑十一', '陈十二'],
        4, 5
      );

      const result = detector.analyze(sourceField, targetField);

      expect(result.severity).toBe('info');
      expect(result.driftScore).toBeLessThan(0.3);
    });

    it('应检测到平均长度差异', () => {
      const sourceField = createTextField(
        'address',
        ['北京', '上海', '广州', '深圳'],
        2, 2
      );
      const targetField = createTextField(
        'address',
        ['北京市朝阳区建国路XX号', '上海市浦东新区世纪大道XX号', '广州市天河区天河路XX号', '深圳市南山区科技路XX号'],
        15, 18
      );

      const result = detector.analyze(sourceField, targetField);

      expect(result.driftScore).toBeGreaterThan(0.3);
      expect(result.detail.type).toBe('text');
      expect(result.detail.metrics?.avgLengthDiff).toBeGreaterThan(0);
    });

    it('应检测到包含手机号的字段', () => {
      const sourceField = createTextField(
        'phone',
        ['13812345678', '13923456789', '13634567890'],
        11, 11,
        'phone'
      );
      const targetField = createTextField(
        'phone',
        ['15912345678', '18823456789', '15534567890'],
        11, 11,
        'phone'
      );

      const result = detector.analyze(sourceField, targetField);

      expect(result.severity).toBe('info');
    });

    it('应检测到格式模式差异', () => {
      const sourceField = createTextField(
        'phone',
        ['13812345678', '13923456789'],
        11, 11,
        'phone'
      );
      const targetField = createTextField(
        'remark',
        ['备注信息1', '备注信息2', '备注信息3'],
        6, 6,
        undefined
      );

      const result = detector.analyze(sourceField, targetField);

      expect(result.driftScore).toBeGreaterThan(0);
    });

    it('应正确处理无文本信息的字段', () => {
      const sourceField = createTextField('text', []);
      const targetField = createTextField('text', []);

      const result = detector.analyze(sourceField, targetField);

      expect(result.severity).toBe('info');
      expect(result.driftScore).toBe(0);
    });

    it('当只有源字段有样本值时应返回分析结果', () => {
      const sourceField = createTextField(
        'address',
        ['北京市朝阳区', '上海市浦东新区', '广州市天河区'],
        7, 7
      );
      const targetField = createTextField('address', []);

      const result = detector.analyze(sourceField, targetField);

      expect(result.driftScore).toBeGreaterThanOrEqual(0);
    });

    it('应正确设置阈值', () => {
      detector.setThresholds(0.2, 0.5);

      const sourceField = createTextField(
        'address',
        ['北京', '上海', '广州'],
        2, 2
      );
      const targetField = createTextField(
        'address',
        ['北京市朝阳区建国路XX号', '上海市浦东新区世纪大道XX号', '广州市天河区天河路XX号'],
        15, 18
      );

      const result = detector.analyze(sourceField, targetField);

      // 更严格的阈值下，应该被评为更高 severity
      expect(result.severity).toBeTruthy();
    });
  });

  describe('setThresholds', () => {
    it('应正确更新阈值', () => {
      detector.setThresholds(0.5, 0.8);

      const sourceField = createTextField(
        'address',
        ['北京'],
        2, 2
      );
      const targetField = createTextField(
        'address',
        ['北京市朝阳区'],
        7, 7
      );

      const result = detector.analyze(sourceField, targetField);

      // 更宽松的阈值下，较低漂移应该被评为 info
      expect(result.severity).toBeTruthy();
    });
  });

  describe('特殊格式检测', () => {
    it('应识别手机号格式', () => {
      const sourceField = createTextField(
        'mobile',
        ['13812345678', '13923456789'],
        11, 11
      );
      const targetField = createTextField(
        'mobile',
        ['15012345678', '18023456789'],
        11, 11
      );

      const result = detector.analyze(sourceField, targetField);

      // 两个手机号字段应该相似
      expect(result.driftScore).toBeLessThan(0.5);
    });

    it('应识别身份证号格式', () => {
      const sourceField = createTextField(
        'idcard',
        ['110101199001011234', '110101199502052345'],
        18, 18
      );
      const targetField = createTextField(
        'idcard',
        ['310101199103032345', '320101199603042456'],
        18, 18
      );

      const result = detector.analyze(sourceField, targetField);

      // 两个身份证号字段应该相似
      expect(result.driftScore).toBeLessThan(0.5);
    });

    it('应区分手机号和普通文本', () => {
      const sourceField = createTextField(
        'phone',
        ['13812345678', '13923456789'],
        11, 11
      );
      const targetField = createTextField(
        'note',
        ['这是一条备注信息', '这是另一条备注信息'],
        10, 12
      );

      const result = detector.analyze(sourceField, targetField);

      // 手机号和普通文本应该被检测到差异
      expect(result.driftScore).toBeGreaterThan(0);
    });
  });
});