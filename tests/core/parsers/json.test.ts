/**
 * JSON 解析器单元测试
 */

import * as path from 'path';
import * as fs from 'fs';
import { parseJson } from '../../../src/core/parsers/json';

const TEST_DATA_DIR = path.join(__dirname);

describe('JSON Parser', () => {
  const sampleJsonPath = path.join(TEST_DATA_DIR, 'sample.json');
  const nestedJsonPath = path.join(TEST_DATA_DIR, 'sample_nested.json');

  describe('parseJson', () => {
    it('should parse simple JSON array file', async () => {
      const result = await parseJson(sampleJsonPath);

      expect(result.systemName).toBe('sample');
      expect(result.fileType).toBe('json');
      expect(result.totalRecords).toBe(10);
      expect(result.fields.length).toBeGreaterThan(0);
      expect(result.loadedAt).toBeDefined();
    });

    it('should correctly detect field types', async () => {
      const result = await parseJson(sampleJsonPath);

      const fieldMap = new Map(result.fields.map((f) => [f.fieldName, f]));
      const genderField = fieldMap.get('gender');
      const ageField = fieldMap.get('age');
      const statusField = fieldMap.get('status');

      // With 10 records and 2 unique values (M/F), gender should be enum (2 <= 10*0.2 = 2)
      expect(genderField?.dataType).toBe('enum');
      expect(ageField?.dataType).toBe('number');
      // With 10 records and 2 unique values (active/inactive), status should be enum
      expect(statusField?.dataType).toBe('enum');
    });

    it('should calculate null rates correctly', async () => {
      const result = await parseJson(sampleJsonPath);

      const fieldMap = new Map(result.fields.map((f) => [f.fieldName, f]));
      const ageField = fieldMap.get('age');

      // P005 has null age
      expect(ageField?.nullCount).toBe(1);
      expect(ageField?.nullRate).toBeCloseTo(0.1, 2);
    });

    it('should include sample values', async () => {
      const result = await parseJson(sampleJsonPath);

      const fieldMap = new Map(result.fields.map((f) => [f.fieldName, f]));
      const patientIdField = fieldMap.get('patient_id');

      expect(patientIdField?.sampleValues).toBeDefined();
      expect(patientIdField?.sampleValues.length).toBeGreaterThan(0);
    });

    it('should include numeric range for numeric fields', async () => {
      const result = await parseJson(sampleJsonPath);

      const fieldMap = new Map(result.fields.map((f) => [f.fieldName, f]));
      const ageField = fieldMap.get('age');

      expect(ageField?.numericRange).toBeDefined();
      expect(ageField?.numericRange?.min).toBe(28);
      expect(ageField?.numericRange?.max).toBe(67);
    });

    it('should include enum distribution for enum fields', async () => {
      const result = await parseJson(sampleJsonPath);

      const fieldMap = new Map(result.fields.map((f) => [f.fieldName, f]));
      const genderField = fieldMap.get('gender');

      expect(genderField?.enumDistribution).toBeDefined();
      expect(genderField?.enumDistribution?.length).toBe(2); // M and F
    });

    it('should support custom system name', async () => {
      const result = await parseJson(sampleJsonPath, { systemName: 'CustomSystem' });

      expect(result.systemName).toBe('CustomSystem');
    });

    it('should respect maxSamples option', async () => {
      const result = await parseJson(sampleJsonPath, { maxSamples: 2 });

      // Should still have totalRecords = 10 (all records)
      expect(result.totalRecords).toBe(10);
      // Fields are built from sampled records, but totalRecords reflects full dataset
      expect(result.fields.length).toBeGreaterThan(0);
    });

    it('should parse nested JSON with data wrapper', async () => {
      const result = await parseJson(nestedJsonPath);

      expect(result.totalRecords).toBe(3);
      expect(result.systemName).toBe('sample_nested');
      // Should have fields including nested ones
      expect(result.fields.length).toBeGreaterThan(3);
    });

    it('should throw error for invalid JSON', async () => {
      const invalidPath = path.join(TEST_DATA_DIR, 'invalid.json');

      // Create an invalid JSON file temporarily
      fs.writeFileSync(invalidPath, '{ invalid json }');

      await expect(parseJson(invalidPath)).rejects.toThrow();

      // Clean up
      fs.unlinkSync(invalidPath);
    });

    it('should throw error for non-existent file', async () => {
      const nonExistentPath = path.join(TEST_DATA_DIR, 'non_existent.json');

      await expect(parseJson(nonExistentPath)).rejects.toThrow();
    });

    it('should throw error for empty JSON array', async () => {
      const emptyPath = path.join(TEST_DATA_DIR, 'empty.json');

      fs.writeFileSync(emptyPath, '[]');

      await expect(parseJson(emptyPath)).rejects.toThrow('无数据');

      // Clean up
      fs.unlinkSync(emptyPath);
    });

    it('should handle single object (not array)', async () => {
      const singleObjPath = path.join(TEST_DATA_DIR, 'single_obj.json');

      fs.writeFileSync(
        singleObjPath,
        JSON.stringify({
          patient_id: 'P001',
          gender: 'M',
          age: 45,
        })
      );

      const result = await parseJson(singleObjPath);

      expect(result.totalRecords).toBe(1);
      expect(result.fields.some((f) => f.fieldName === 'patient_id')).toBe(true);

      // Clean up
      fs.unlinkSync(singleObjPath);
    });
  });
});
