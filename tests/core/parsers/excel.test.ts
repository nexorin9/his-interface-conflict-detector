/**
 * Excel 解析器单元测试
 */

import * as path from 'path';
import * as fs from 'fs';
import * as XLSX from 'xlsx';
import { parseExcel } from '../../../src/core/parsers/excel';

const TEST_DATA_DIR = path.join(__dirname);
const sampleExcelPath = path.join(TEST_DATA_DIR, 'sample.xlsx');

describe('Excel Parser', () => {
  // Create a sample Excel file before tests
  beforeAll(() => {
    const data = [
      {
        patient_id: 'P001',
        gender: 'M',
        age: 45,
        status: 'active',
        birth_date: '1980-05-15',
        diagnosis_code: 'J18.9',
      },
      {
        patient_id: 'P002',
        gender: 'F',
        age: 32,
        status: 'active',
        birth_date: '1992-08-22',
        diagnosis_code: 'K25.3',
      },
      {
        patient_id: 'P003',
        gender: 'M',
        age: 67,
        status: 'active',
        birth_date: '1957-03-10',
        diagnosis_code: 'I10',
      },
      {
        patient_id: 'P004',
        gender: 'F',
        age: 28,
        status: 'inactive',
        birth_date: '1996-11-30',
        diagnosis_code: 'J18.9',
      },
      {
        patient_id: 'P005',
        gender: 'M',
        age: null,
        status: 'active',
        birth_date: '1985-07-08',
        diagnosis_code: 'K35.0',
      },
      {
        patient_id: 'P006',
        gender: 'F',
        age: 55,
        status: 'inactive',
        birth_date: '1969-02-14',
        diagnosis_code: 'I10',
      },
      {
        patient_id: 'P007',
        gender: 'M',
        age: 41,
        status: 'active',
        birth_date: '1983-09-28',
        diagnosis_code: 'K25.3',
      },
      {
        patient_id: 'P008',
        gender: 'F',
        age: 38,
        status: 'inactive',
        birth_date: '1986-04-03',
        diagnosis_code: 'J18.9',
      },
      {
        patient_id: 'P009',
        gender: 'M',
        age: 62,
        status: 'active',
        birth_date: '1962-12-17',
        diagnosis_code: 'I10',
      },
      {
        patient_id: 'P010',
        gender: 'F',
        age: 29,
        status: 'active',
        birth_date: '1995-08-09',
        diagnosis_code: 'K35.0',
      },
    ];

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    XLSX.writeFile(wb, sampleExcelPath);
  });

  // Clean up after tests
  afterAll(() => {
    if (fs.existsSync(sampleExcelPath)) {
      fs.unlinkSync(sampleExcelPath);
    }
  });

  describe('parseExcel', () => {
    it('should parse Excel file', async () => {
      const result = await parseExcel(sampleExcelPath);

      expect(result.systemName).toBe('sample');
      expect(result.fileType).toBe('excel');
      expect(result.totalRecords).toBe(10);
      expect(result.fields.length).toBeGreaterThan(0);
      expect(result.loadedAt).toBeDefined();
    });

    it('should correctly detect field types', async () => {
      const result = await parseExcel(sampleExcelPath);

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
      const result = await parseExcel(sampleExcelPath);

      const fieldMap = new Map(result.fields.map((f) => [f.fieldName, f]));
      const ageField = fieldMap.get('age');

      // P005 has null age
      expect(ageField?.nullCount).toBe(1);
      expect(ageField?.nullRate).toBeCloseTo(0.1, 2);
    });

    it('should include sample values', async () => {
      const result = await parseExcel(sampleExcelPath);

      const fieldMap = new Map(result.fields.map((f) => [f.fieldName, f]));
      const patientIdField = fieldMap.get('patient_id');

      expect(patientIdField?.sampleValues).toBeDefined();
      expect(patientIdField?.sampleValues.length).toBeGreaterThan(0);
    });

    it('should include numeric range for numeric fields', async () => {
      const result = await parseExcel(sampleExcelPath);

      const fieldMap = new Map(result.fields.map((f) => [f.fieldName, f]));
      const ageField = fieldMap.get('age');

      expect(ageField?.numericRange).toBeDefined();
      expect(ageField?.numericRange?.min).toBe(28);
      expect(ageField?.numericRange?.max).toBe(67);
    });

    it('should include enum distribution for enum fields', async () => {
      const result = await parseExcel(sampleExcelPath);

      const fieldMap = new Map(result.fields.map((f) => [f.fieldName, f]));
      const genderField = fieldMap.get('gender');

      expect(genderField?.enumDistribution).toBeDefined();
      expect(genderField?.enumDistribution?.length).toBe(2); // M and F
    });

    it('should support custom system name', async () => {
      const result = await parseExcel(sampleExcelPath, { systemName: 'CustomSystem' });

      expect(result.systemName).toBe('CustomSystem');
    });

    it('should respect maxSamples option', async () => {
      const result = await parseExcel(sampleExcelPath, { maxSamples: 2 });

      expect(result.totalRecords).toBe(10);
      expect(result.fields.length).toBeGreaterThan(0);
    });

    it('should throw error for non-existent file', async () => {
      const nonExistentPath = path.join(TEST_DATA_DIR, 'non_existent.xlsx');

      await expect(parseExcel(nonExistentPath)).rejects.toThrow();
    });
  });
});
