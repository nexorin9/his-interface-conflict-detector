/**
 * 数据解析器统一入口
 * 根据文件扩展名自动选择对应的解析器
 */

import * as path from 'path';
import * as fs from 'fs';
import { SystemDataset } from '../../types';
import { parseCsv, parseCsvSync } from './csv';

import { parseJson } from './json';
import { parseExcel } from './excel';

/**
 * 解析选项
 */
export interface ParseOptions {
  systemName?: string;
  encoding?: BufferEncoding;
  maxSamples?: number;
  /** 是否使用同步解析（仅支持 CSV） */
  sync?: boolean;
}

/**
 * 根据文件扩展名解析文件
 * @param filePath 文件路径
 * @param options 解析选项
 * @returns Promise<SystemDataset>
 */
export async function parseFile(
  filePath: string,
  options: ParseOptions = {}
): Promise<SystemDataset> {
  const ext = path.extname(filePath).toLowerCase();

  if (!fs.existsSync(filePath)) {
    throw new Error(`文件不存在: ${filePath}`);
  }

  switch (ext) {
    case '.csv':
      return parseCsv(filePath, options);

    case '.json':
      return parseJson(filePath, options);

    case '.xlsx':
    case '.xls':
      return parseExcel(filePath, options);

    default:
      throw new Error(`不支持的文件类型: ${ext}，仅支持 CSV/JSON/Excel`);
  }
}

/**
 * 同步解析（仅支持 CSV）
 */
export function parseFileSync(
  filePath: string,
  options: ParseOptions = {}
): SystemDataset {
  const ext = path.extname(filePath).toLowerCase();

  if (!fs.existsSync(filePath)) {
    throw new Error(`文件不存在: ${filePath}`);
  }

  switch (ext) {
    case '.csv':
      return parseCsvSync(filePath, options);
    default:
      throw new Error(
        `同步解析仅支持 CSV，当前文件类型: ${ext}`
      );
  }
}

/**
 * 扫描目录下所有支持的文件
 */
export function scanDataDir(
  dirPath: string,
  extensions: string[] = ['.csv', '.json', '.xlsx', '.xls']
): string[] {
  if (!fs.existsSync(dirPath)) {
    throw new Error(`目录不存在: ${dirPath}`);
  }

  const files: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...scanDataDir(fullPath, extensions));
    } else {
      const ext = path.extname(entry.name).toLowerCase();
      if (extensions.includes(ext)) {
        files.push(fullPath);
      }
    }
  }

  return files;
}

// 导出各个解析器供直接使用
export { parseCsv, parseCsvSync } from './csv';
export { parseJson } from './json';
export { parseExcel } from './excel';
