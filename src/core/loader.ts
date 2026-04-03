/**
 * 数据源加载器
 * 支持从配置文件或数据目录批量加载系统数据集
 */

import * as fs from 'fs';
import * as path from 'path';
import { SystemDataset, DataSourceConfig, AnalysisConfig } from '../types';
import { parseFile, scanDataDir } from './parsers';
import {
  validateConfig,
  validateFilePaths,
  formatValidationErrors,
  ValidationResult
} from '../utils/configValidator';

// 使用动态导入避免必须安装 yaml 库
// 如果需要 YAML 支持，请运行: npm install js-yaml
// 并将下面的 yamlImport 启用

// let yaml: typeof import('js-yaml');
// async function loadYaml(): Promise<typeof yaml> {
//   if (!yaml) {
//     yaml = await import('js-yaml');
//   }
//   return yaml;
// }

/**
 * 配置文件格式
 */
export interface ConfigFile {
  dataSources: DataSourceConfig[];
  systemRelations?: {
    source: string;
    target: string;
    description?: string;
  }[];
  severityThreshold?: {
    critical: number;
    warning: number;
  };
  matchThreshold?: number;
  outputDir?: string;
  llmEnabled?: boolean;
}

/**
 * 加载进度回调
 */
export type ProgressCallback = (message: string) => void;

/**
 * 默认进度输出
 */
function defaultProgress(message: string): void {
  console.log(message);
}

/**
 * 数据源加载器
 */
export class ConfigLoader {
  private config: ConfigFile | null = null;
  private datasets: SystemDataset[] = [];
  private progress: ProgressCallback;

  constructor(progressCallback?: ProgressCallback) {
    this.progress = progressCallback || defaultProgress;
  }

  /**
   * 从配置文件加载
   * 支持 JSON 格式
   */
  async loadFromConfig(configPath: string): Promise<SystemDataset[]> {
    this.progress(`[ConfigLoader] 加载配置文件: ${configPath}`);

    if (!fs.existsSync(configPath)) {
      throw new Error(`配置文件不存在: ${configPath}`);
    }

    const content = fs.readFileSync(configPath, 'utf-8');
    const ext = path.extname(configPath).toLowerCase();

    let configData: ConfigFile;

    if (ext === '.json') {
      try {
        configData = JSON.parse(content);
      } catch (e) {
        throw new Error(`配置文件 JSON 解析失败：${(e as Error).message}`);
      }
    }
    // else if (ext === '.yaml' || ext === '.yml') {
    //   const yamlModule = await loadYaml();
    //   configData = yamlModule.load(content) as ConfigFile;
    // }
    else {
      throw new Error(`不支持的配置文件格式: ${ext}，仅支持 JSON`);
    }

    // 校验配置文件格式
    const validationResult = validateConfig(configData);
    if (!validationResult.valid) {
      const errorMsg = formatValidationErrors(validationResult);
      throw new Error(`配置文件校验失败：\n${errorMsg}`);
    }

    // 校验文件路径是否存在
    const filePathResult = validateFilePaths(configPath, configData.dataSources);
    if (!filePathResult.valid) {
      const errorMsg = formatValidationErrors(filePathResult);
      throw new Error(`文件路径校验失败：\n${errorMsg}`);
    }

    this.config = configData;
    this.datasets = [];

    // 加载每个数据源
    const dataSources = configData.dataSources || [];
    this.progress(`[ConfigLoader] 找到 ${dataSources.length} 个数据源配置`);

    for (let i = 0; i < dataSources.length; i++) {
      const ds = dataSources[i];
      this.progress(`[ConfigLoader] [${i + 1}/${dataSources.length}] 加载系统: ${ds.systemName}`);

      for (const filePath of ds.filePaths) {
        const resolvedPath = path.isAbsolute(filePath)
          ? filePath
          : path.resolve(path.dirname(configPath), filePath);

        this.progress(`[ConfigLoader]   - 解析文件: ${resolvedPath}`);

        try {
          const dataset = await parseFile(resolvedPath, {
            systemName: ds.systemName,
          });
          this.datasets.push(dataset);
          this.progress(`[ConfigLoader]     ✓ 加载成功 (${dataset.totalRecords} 条记录, ${dataset.fields.length} 个字段)`);
        } catch (err) {
          this.progress(`[ConfigLoader]     ✗ 加载失败: ${(err as Error).message}`);
          throw err;
        }
      }
    }

    this.progress(`[ConfigLoader] 完成! 共加载 ${this.datasets.length} 个数据集`);
    return this.datasets;
  }

  /**
   * 从数据目录扫描并加载所有支持的文件
   */
  async loadFromDataDir(
    dataDir: string,
    systemNameMapping?: Record<string, string>
  ): Promise<SystemDataset[]> {
    this.progress(`[ConfigLoader] 扫描数据目录: ${dataDir}`);

    if (!fs.existsSync(dataDir)) {
      throw new Error(`数据目录不存在: ${dataDir}`);
    }

    const files = scanDataDir(dataDir);
    this.progress(`[ConfigLoader] 找到 ${files.length} 个支持的数据文件`);

    this.datasets = [];

    for (let i = 0; i < files.length; i++) {
      const filePath = files[i];
      const fileName = path.basename(filePath);
      // 从文件名推断系统名，例如 his_patient.csv -> his_patient 或 HIS
      let systemName = systemNameMapping?.[filePath] || this.inferSystemName(fileName);

      this.progress(`[ConfigLoader] [${i + 1}/${files.length}] 加载: ${fileName} (系统: ${systemName})`);

      try {
        const dataset = await parseFile(filePath, { systemName });
        this.datasets.push(dataset);
        this.progress(`[ConfigLoader]   ✓ ${dataset.totalRecords} 条记录, ${dataset.fields.length} 个字段`);
      } catch (err) {
        this.progress(`[ConfigLoader]   ✗ 失败: ${(err as Error).message}`);
        throw err;
      }
    }

    this.progress(`[ConfigLoader] 完成! 共加载 ${this.datasets.length} 个数据集`);
    return this.datasets;
  }

  /**
   * 从文件名推断系统名
   */
  private inferSystemName(fileName: string): string {
    // 移除扩展名
    const nameWithoutExt = path.basename(fileName, path.extname(fileName));
    // 常见系统名映射
    const knownSystems = ['his', 'emr', 'lis', 'pacs', 'ris', 'pharmacy', 'lab'];
    const lowerName = nameWithoutExt.toLowerCase();

    for (const sys of knownSystems) {
      if (lowerName.includes(sys)) {
        return sys.toUpperCase();
      }
    }

    // 默认使用下划线分割的第一部分
    const parts = nameWithoutExt.split(/[_-]/);
    return parts[0].toUpperCase();
  }

  /**
   * 获取已加载的数据集
   */
  getDatasets(): SystemDataset[] {
    return this.datasets;
  }

  /**
   * 获取配置
   */
  getConfig(): ConfigFile | null {
    return this.config;
  }

  /**
   * 生成完整的分析配置
   */
  generateAnalysisConfig(outputDir: string = './output'): AnalysisConfig {
    const config = this.config || { dataSources: [] };

    return {
      dataSources: config.dataSources || this.datasets.map(ds => ({
        systemName: ds.systemName,
        filePaths: [ds.filePath],
      })),
      systemRelations: config.systemRelations || [],
      severityThreshold: config.severityThreshold || {
        critical: 0.6,
        warning: 0.3,
      },
      matchThreshold: config.matchThreshold || 0.8,
      outputDir: config.outputDir || outputDir,
      llmEnabled: config.llmEnabled || false,
    };
  }
}

/**
 * 便捷函数：从配置文件加载
 */
export async function loadFromConfigFile(
  configPath: string,
  progressCallback?: ProgressCallback
): Promise<SystemDataset[]> {
  const loader = new ConfigLoader(progressCallback);
  return loader.loadFromConfig(configPath);
}

/**
 * 便捷函数：从数据目录加载
 */
export async function loadFromDataDirectory(
  dataDir: string,
  progressCallback?: ProgressCallback,
  systemNameMapping?: Record<string, string>
): Promise<SystemDataset[]> {
  const loader = new ConfigLoader(progressCallback);
  return loader.loadFromDataDir(dataDir, systemNameMapping);
}