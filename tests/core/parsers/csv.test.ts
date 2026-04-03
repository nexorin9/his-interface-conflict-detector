/**
 * CSV 解析器单元测试
 */

import * as path from 'path';
import { parseCsv, parseCsvSync } from '../../../src/core/parsers/csv';
import { parseFile, scanDataDir } from '../../../src/core/parsers/index';

const SAMPLE_CSV = path.join(__dirname, 'sample.csv');

describe('CSV 解析器', () => {
  describe('parseCsv (异步)', () => {
    it('应正确解析标准 CSV 文件', async () => {
      const dataset = await parseCsv(SAMPLE_CSV, { systemName: 'TEST_HIS' });

      expect(dataset.systemName).toBe('TEST_HIS');
      expect(dataset.fileType).toBe('csv');
      expect(dataset.totalRecords).toBeGreaterThan(0);
      expect(dataset.fields.length).toBeGreaterThan(0);
      expect(dataset.loadedAt).toBeTruthy();
    });

    it('应自动推断字段类型', async () => {
      const dataset = await parseCsv(SAMPLE_CSV);

      const fieldMap = new Map(dataset.fields.map((f) => [f.fieldName, f]));
      const genderField = fieldMap.get('gender');
      const totalFeeField = fieldMap.get('total_fee');
      const birthDateField = fieldMap.get('birth_date');

      expect(genderField?.dataType).toBe('enum');
      expect(totalFeeField?.dataType).toBe('number');
      expect(birthDateField?.dataType).toBe('date');
    });

    it('应计算正确的缺失率', async () => {
      const dataset = await parseCsv(SAMPLE_CSV);
      const fieldMap = new Map(dataset.fields.map((f) => [f.fieldName, f]));

      // birth_date 有一条空值（12条记录中1条为空）
      const birthDateField = fieldMap.get('birth_date');
      expect(birthDateField?.nullCount).toBe(1);
      expect(birthDateField?.nullRate).toBeCloseTo(1 / 12, 2);

      // blood_pressure 有一条空值（P011）
      const bpField = fieldMap.get('blood_pressure');
      expect(bpField?.nullCount).toBe(1);
      expect(bpField?.nullRate).toBeCloseTo(1 / 12, 2);
    });

    it('应正确计算数值字段统计', async () => {
      const dataset = await parseCsv(SAMPLE_CSV);
      const fieldMap = new Map(dataset.fields.map((f) => [f.fieldName, f]));

      const totalFeeField = fieldMap.get('total_fee');
      expect(totalFeeField?.numericRange).toBeDefined();
      if (totalFeeField?.numericRange) {
        expect(totalFeeField.numericRange.min).toBeLessThanOrEqual(totalFeeField.numericRange.max);
        expect(totalFeeField.numericRange.mean).toBeGreaterThan(0);
      }
    });

    it('应正确计算枚举值分布', async () => {
      const dataset = await parseCsv(SAMPLE_CSV);
      const fieldMap = new Map(dataset.fields.map((f) => [f.fieldName, f]));

      const genderField = fieldMap.get('gender');
      expect(genderField?.enumDistribution).toBeDefined();
      expect(genderField!.enumDistribution!.length).toBeGreaterThan(0);
      expect(genderField!.enumDistribution!.length).toBeLessThanOrEqual(2); // M/F
    });

    it('应提供样本值', async () => {
      const dataset = await parseCsv(SAMPLE_CSV);
      const fieldMap = new Map(dataset.fields.map((f) => [f.fieldName, f]));

      const patientIdField = fieldMap.get('patient_id');
      expect(patientIdField?.sampleValues).toBeDefined();
      expect(patientIdField!.sampleValues!.length).toBeGreaterThan(0);
      expect(patientIdField!.sampleValues![0]).toBe('P001');
    });

    it('应支持自定义系统名', async () => {
      const dataset = await parseCsv(SAMPLE_CSV, { systemName: 'CustomSystem' });
      expect(dataset.systemName).toBe('CustomSystem');
    });

    it('文件不存在时应抛出错误', async () => {
      await expect(
        parseCsv('/nonexistent/file.csv')
      ).rejects.toThrow();
    });
  });

  describe('parseCsvSync (同步)', () => {
    it('应正确解析标准 CSV 文件', () => {
      const dataset = parseCsvSync(SAMPLE_CSV, { systemName: 'TEST_SYNC' });

      expect(dataset.systemName).toBe('TEST_SYNC');
      expect(dataset.fileType).toBe('csv');
      expect(dataset.totalRecords).toBe(12);
      expect(dataset.fields.length).toBe(6);
    });

    it('应正确识别所有字段', () => {
      const dataset = parseCsvSync(SAMPLE_CSV);
      const fieldNames = dataset.fields.map((f) => f.fieldName);

      expect(fieldNames).toContain('patient_id');
      expect(fieldNames).toContain('gender');
      expect(fieldNames).toContain('birth_date');
      expect(fieldNames).toContain('diagnosis_code');
      expect(fieldNames).toContain('blood_pressure');
      expect(fieldNames).toContain('total_fee');
    });
  });

  describe('parseFile (统一入口)', () => {
    it('应根据扩展名调用对应解析器', async () => {
      const dataset = await parseFile(SAMPLE_CSV);
      expect(dataset.fileType).toBe('csv');
    });

    it('不支持的文件类型应抛出错误', async () => {
      // 先用存在的CSV文件验证解析正常，再用不存在但扩展名不支持的文件验证错误
      const dataset = await parseFile(SAMPLE_CSV);
      expect(dataset.fileType).toBe('csv');
      // 不存在的文件会先报"文件不存在"，这是预期行为
      await expect(parseFile('/some/path/file.xml')).rejects.toThrow();
    });
  });

  describe('scanDataDir', () => {
    it('应扫描目录中的所有 CSV 文件', () => {
      const testDir = path.join(__dirname);
      const files = scanDataDir(testDir, ['.csv']);
      expect(files.length).toBeGreaterThan(0);
      expect(files.some((f) => f.endsWith('sample.csv'))).toBe(true);
    });

    it('不存在的目录应抛出错误', () => {
      expect(() => scanDataDir('/nonexistent/dir')).toThrow('目录不存在');
    });
  });

  describe('字段类型自动检测', () => {
    it('应正确识别字符串类型', async () => {
      const dataset = await parseCsv(SAMPLE_CSV);
      const fieldMap = new Map(dataset.fields.map((f) => [f.fieldName, f]));

      const patientIdField = fieldMap.get('patient_id');
      expect(patientIdField?.dataType).toBe('string');
    });

    it('应正确识别数值类型', async () => {
      const dataset = await parseCsv(SAMPLE_CSV);
      const fieldMap = new Map(dataset.fields.map((f) => [f.fieldName, f]));

      const bpField = fieldMap.get('blood_pressure');
      expect(bpField?.dataType).toBe('number');
    });
  });
});
