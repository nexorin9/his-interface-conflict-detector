/**
 * load 命令 - 从配置文件或数据目录加载数据源
 */

import { Command } from 'commander';
import chalk from 'chalk';
import * as path from 'path';
import * as fs from 'fs';
import { ConfigLoader } from '../core/loader';
import { SystemDataset } from '../types';

// 进度输出函数（使用 chalk 美化）
function progress(message: string): void {
  const clean = message.replace(/\[ConfigLoader\]/g, chalk.gray('[ConfigLoader]'));
  console.log(clean);
}

export function createLoadCommand(): Command {
  const command = new Command('load');

  command
    .description('加载数据源（从配置文件或数据目录）')
    .option('-c, --config <path>', '配置文件路径 (JSON 格式)')
    .option('-d, --data-dir <path>', '数据目录路径（自动扫描 CSV/JSON/Excel）')
    .option('-o, --output <path>', '输出文件路径（默认: loaded-datasets.json）')
    .option('-s, --system-map <json>', '系统名映射 JSON，例如: {"file1.csv":"HIS","file2.csv":"EMR"}')
    .action(async (options) => {
      try {
        const loader = new ConfigLoader(progress);
        let datasets: SystemDataset[] = [];

        if (options.config) {
          // 从配置文件加载
          console.log(chalk.blue('\n=== 从配置文件加载 ===\n'));
          const configPath = path.resolve(process.cwd(), options.config);

          if (!fs.existsSync(configPath)) {
            console.error(chalk.red(`✗ 配置文件不存在: ${configPath}`));
            process.exit(1);
          }

          datasets = await loader.loadFromConfig(configPath);
        } else if (options.dataDir) {
          // 从数据目录加载
          console.log(chalk.blue('\n=== 从数据目录加载 ===\n'));
          const dataDir = path.resolve(process.cwd(), options.dataDir);

          if (!fs.existsSync(dataDir)) {
            console.error(chalk.red(`✗ 数据目录不存在: ${dataDir}`));
            process.exit(1);
          }

          // 解析系统名映射
          let systemNameMapping: Record<string, string> | undefined;
          if (options.systemMap) {
            try {
              systemNameMapping = JSON.parse(options.systemMap);
            } catch {
              console.error(chalk.red('✗ 系统名映射 JSON 格式错误'));
              process.exit(1);
            }
          }

          datasets = await loader.loadFromDataDir(dataDir, systemNameMapping);
        } else {
          console.error(chalk.red('✗ 请指定 --config 或 --data-dir'));
          command.help();
          process.exit(1);
        }

        // 输出结果
        console.log(chalk.blue('\n=== 加载结果 ===\n'));

        // 按系统分组显示
        const bySystem = new Map<string, number>();
        for (const ds of datasets) {
          bySystem.set(ds.systemName, (bySystem.get(ds.systemName) || 0) + ds.totalRecords);
        }

        for (const [systemName, recordCount] of bySystem) {
          console.log(`  ${chalk.green(systemName)}: ${chalk.yellow(recordCount.toString())} 条记录`);
        }

        console.log(chalk.gray(`\n总计: ${datasets.length} 个数据集, ${datasets.reduce((s, d) => s + d.totalRecords, 0)} 条记录`));

        // 保存结果
        const outputPath = options.output
          ? path.resolve(process.cwd(), options.output)
          : path.join(process.cwd(), 'loaded-datasets.json');

        // 只保存元数据，不保存原始记录（避免文件过大）
        const metadata = datasets.map(ds => ({
          systemName: ds.systemName,
          filePath: ds.filePath,
          fileType: ds.fileType,
          totalRecords: ds.totalRecords,
          fields: ds.fields.map(f => ({
            fieldName: f.fieldName,
            dataType: f.dataType,
            nullRate: f.nullRate,
            uniqueCount: f.uniqueCount,
          })),
          loadedAt: ds.loadedAt,
        }));

        fs.writeFileSync(outputPath, JSON.stringify(metadata, null, 2), 'utf-8');
        console.log(chalk.green(`\n✓ 结果已保存到: ${outputPath}`));

        // 保存完整分析配置
        const analysisConfig = loader.generateAnalysisConfig();
        const configPath_out = outputPath.replace('.json', '-config.json');
        fs.writeFileSync(configPath_out, JSON.stringify(analysisConfig, null, 2), 'utf-8');
        console.log(chalk.green(`✓ 分析配置已保存到: ${configPath_out}`));

      } catch (error) {
        console.error(chalk.red(`\n✗ 加载失败: ${(error as Error).message}`));
        process.exit(1);
      }
    });

  return command;
}