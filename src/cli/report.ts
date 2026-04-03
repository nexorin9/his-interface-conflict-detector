/**
 * CLI 报告生成器
 * 从 analyze 命令的输出生成易读的终端表格报告和文本报告文件
 */

import { Command } from 'commander';
import chalk from 'chalk';
import * as path from 'path';
import * as fs from 'fs';
// cli-table3 uses CommonJS export
const Table = require('cli-table3');

export interface ReportOptions {
  inputDir: string;
  outputDir: string;
  format: 'json' | 'text' | 'both';
  verbose: boolean;
}

interface ConflictData {
  generatedAt: string;
  datasets: Array<{
    systemName: string;
    filePath: string;
    totalRecords: number;
    fieldCount: number;
  }>;
  matchResults: Array<{
    source: string;
    target: string;
    paired: number;
    unmatchedSrc: number;
    unmatchedTgt: number;
  }>;
  lineageGraph: {
    nodes: Array<{
      id: string;
      type: 'system' | 'field';
      name: string;
      systemName?: string;
      fieldType?: string;
    }>;
    edges: Array<{
      id: string;
      source: string;
      target: string;
      label?: string;
    }>;
  };
  reports: Array<{
    sourceSystem: string;
    targetSystem: string;
    summary: {
      totalFieldPairs: number;
      matchedPairs: number;
      whitelistPairs: number;
      conflictsBySeverity: {
        critical: number;
        warning: number;
        info: number;
      };
      conflictsByType: {
        numeric: number;
        enum: number;
        date: number;
        text: number;
      };
      avgDriftScore: number;
    };
    suggestions: string[];
  }>;
  allFieldPairs: Array<{
    sourceSystem: string;
    targetSystem: string;
    sourceField: string;
    targetField: string;
    matchType: string;
    similarity?: number;
    driftScore: number;
    severity: string;
    conflictType?: string;
    conflictDescription?: string;
  }>;
}

/**
 * 从 JSON 文件加载冲突数据
 */
function loadConflictData(inputDir: string): ConflictData | null {
  const conflictsPath = path.join(inputDir, 'conflicts.json');
  if (!fs.existsSync(conflictsPath)) {
    return null;
  }
  try {
    const content = fs.readFileSync(conflictsPath, 'utf-8');
    return JSON.parse(content);
  } catch {
    return null;
  }
}

/**
 * 生成字段血缘路径字符串
 */
function getFieldLineagePath(
  data: ConflictData,
  sourceSystem: string,
  sourceField: string,
  targetSystem: string,
  targetField: string
): string {
  const pathParts: string[] = [];

  // 查找源系统节点
  const srcSystemNode = data.lineageGraph.nodes.find(
    n => n.type === 'system' && n.name === sourceSystem
  );
  // 查找目标系统节点
  const tgtSystemNode = data.lineageGraph.nodes.find(
    n => n.type === 'system' && n.name === targetSystem
  );
  // 查找源字段节点
  const srcFieldNode = data.lineageGraph.nodes.find(
    n => n.type === 'field' && n.name === sourceField && n.systemName === sourceSystem
  );
  // 查找目标字段节点
  const tgtFieldNode = data.lineageGraph.nodes.find(
    n => n.type === 'field' && n.name === targetField && n.systemName === targetSystem
  );

  // 构建路径
  if (srcSystemNode) pathParts.push(srcSystemNode.id);
  if (srcFieldNode) pathParts.push(srcFieldNode.id);
  if (tgtFieldNode) pathParts.push(tgtFieldNode.id);
  if (tgtSystemNode) pathParts.push(tgtSystemNode.id);

  return pathParts.join(' → ');
}

/**
 * 生成终端表格报告
 */
export function generateTerminalTable(data: ConflictData): void {
  console.log(chalk.blue('\n' + '='.repeat(60)));
  console.log(chalk.blue('HIS 接口方言冲突检测报告'));
  console.log(chalk.blue('='.repeat(60) + '\n'));

  // 总览信息
  console.log(chalk.cyan('【总览统计】'));
  console.log(`  生成时间: ${chalk.yellow(data.generatedAt)}`);
  console.log(`  数据集数量: ${chalk.yellow(data.datasets.length.toString())}`);
  for (const ds of data.datasets) {
    console.log(`    - ${ds.systemName}: ${ds.totalRecords} 条记录, ${ds.fieldCount} 个字段`);
  }
  console.log('');

  // 配对统计
  console.log(chalk.cyan('【字段配对统计】'));
  for (const result of data.matchResults) {
    console.log(
      `  ${result.source} ↔ ${result.target}: ` +
      `${chalk.green(result.paired.toString())} 配对, ` +
      `${chalk.red(result.unmatchedSrc.toString())} 未匹配源, ` +
      `${chalk.red(result.unmatchedTgt.toString())} 未匹配目标`
    );
  }
  console.log('');

  // 冲突汇总
  let totalCritical = 0;
  let totalWarning = 0;
  let totalInfo = 0;
  for (const report of data.reports) {
    totalCritical += report.summary.conflictsBySeverity.critical;
    totalWarning += report.summary.conflictsBySeverity.warning;
    totalInfo += report.summary.conflictsBySeverity.info;
  }

  console.log(chalk.cyan('【冲突汇总】'));
  console.log(`  ${chalk.red('●')} 严重冲突: ${chalk.red(totalCritical.toString())}`);
  console.log(`  ${chalk.yellow('●')} 警告冲突: ${chalk.yellow(totalWarning.toString())}`);
  console.log(`  ${chalk.green('●')} 正常/提示: ${chalk.green(totalInfo.toString())}`);
  console.log('');

  // 按系统对分组显示冲突字段对
  if (data.reports.length > 0) {
    console.log(chalk.cyan('【冲突字段对详情】'));

    for (const report of data.reports) {
      console.log(chalk.gray(`\n  ${report.sourceSystem} ↔ ${report.targetSystem}:`));

      // 按严重程度分组
      const criticalPairs = data.allFieldPairs.filter(
        p => p.sourceSystem === report.sourceSystem &&
             p.targetSystem === report.targetSystem &&
             p.severity === 'critical'
      );
      const warningPairs = data.allFieldPairs.filter(
        p => p.sourceSystem === report.sourceSystem &&
             p.targetSystem === report.targetSystem &&
             p.severity === 'warning'
      );
      const infoPairs = data.allFieldPairs.filter(
        p => p.sourceSystem === report.sourceSystem &&
             p.targetSystem === report.targetSystem &&
             p.severity === 'info'
      );

      // 创建表格
      const table = new Table({
        head: ['严重程度', '源字段', '目标字段', '漂移分数', '冲突类型'],
        colWidths: [12, 20, 20, 12, 15],
      });

      // 添加严重冲突
      for (const pair of criticalPairs) {
        const lineagePath = getFieldLineagePath(
          data, pair.sourceSystem, pair.sourceField,
          pair.targetSystem, pair.targetField
        );
        table.push([
          chalk.red('● 严重'),
          `${pair.sourceField}`,
          `${pair.targetField}`,
          chalk.red(pair.driftScore.toFixed(3)),
          pair.conflictType || '-',
        ]);
      }

      // 添加警告冲突
      for (const pair of warningPairs) {
        table.push([
          chalk.yellow('● 警告'),
          `${pair.sourceField}`,
          `${pair.targetField}`,
          chalk.yellow(pair.driftScore.toFixed(3)),
          pair.conflictType || '-',
        ]);
      }

      // 添加正常/提示
      for (const pair of infoPairs.slice(0, 5)) {
        table.push([
          chalk.green('○ 正常'),
          `${pair.sourceField}`,
          `${pair.targetField}`,
          chalk.green(pair.driftScore.toFixed(3)),
          pair.conflictType || '-',
        ]);
      }

      console.log(table.toString());

      if (infoPairs.length > 5) {
        console.log(chalk.gray(`    ... 还有 ${infoPairs.length - 5} 个正常/提示字段对`));
      }
    }
  }

  // 整改建议
  if (data.reports.length > 0 && data.reports[0].suggestions.length > 0) {
    console.log(chalk.cyan('\n【整改建议】'));
    for (const suggestion of data.reports[0].suggestions) {
      // 缩进并高亮建议内容
      const lines = suggestion.split('\n');
      for (const line of lines) {
        if (line.trim()) {
          console.log(`  ${chalk.gray('-')} ${line.trim()}`);
        } else {
          console.log('');
        }
      }
    }
  }

  console.log('');
}

/**
 * 生成文本报告文件
 */
export function generateTextReport(data: ConflictData, outputDir: string): string {
  const lines: string[] = [];

  lines.push('=' .repeat(70));
  lines.push('HIS 接口方言冲突检测报告');
  lines.push('=' .repeat(70));
  lines.push('');

  // 总览信息
  lines.push('【总览统计】');
  lines.push(`  生成时间: ${data.generatedAt}`);
  lines.push(`  数据集数量: ${data.datasets.length}`);
  for (const ds of data.datasets) {
    lines.push(`    - ${ds.systemName}: ${ds.totalRecords} 条记录, ${ds.fieldCount} 个字段`);
  }
  lines.push('');

  // 系统关系
  lines.push('【系统关系】');
  for (const result of data.matchResults) {
    lines.push(`  ${result.source} ↔ ${result.target}`);
    lines.push(`    配对字段: ${result.paired}`);
    lines.push(`    未匹配(源): ${result.unmatchedSrc}`);
    lines.push(`    未匹配(目标): ${result.unmatchedTgt}`);
  }
  lines.push('');

  // 冲突汇总
  let totalCritical = 0;
  let totalWarning = 0;
  let totalInfo = 0;
  for (const report of data.reports) {
    totalCritical += report.summary.conflictsBySeverity.critical;
    totalWarning += report.summary.conflictsBySeverity.warning;
    totalInfo += report.summary.conflictsBySeverity.info;
  }

  lines.push('【冲突汇总】');
  lines.push(`  严重冲突: ${totalCritical}`);
  lines.push(`  警告冲突: ${totalWarning}`);
  lines.push(`  正常/提示: ${totalInfo}`);
  lines.push('');

  // 冲突类型分布
  if (data.reports.length > 0) {
    const report = data.reports[0];
    lines.push('【冲突类型分布】');
    lines.push(`  数值类型: ${report.summary.conflictsByType.numeric}`);
    lines.push(`  枚举类型: ${report.summary.conflictsByType.enum}`);
    lines.push(`  日期类型: ${report.summary.conflictsByType.date}`);
    lines.push(`  文本类型: ${report.summary.conflictsByType.text}`);
    lines.push(`  平均漂移分数: ${report.summary.avgDriftScore.toFixed(3)}`);
    lines.push('');
  }

  // 冲突字段对详情
  lines.push('=' .repeat(70));
  lines.push('冲突字段对详情');
  lines.push('=' .repeat(70));

  for (const report of data.reports) {
    lines.push('');
    lines.push(`【${report.sourceSystem} ↔ ${report.targetSystem}】`);

    // 按严重程度分组
    const criticalPairs = data.allFieldPairs.filter(
      p => p.sourceSystem === report.sourceSystem &&
           p.targetSystem === report.targetSystem &&
           p.severity === 'critical'
    );
    const warningPairs = data.allFieldPairs.filter(
      p => p.sourceSystem === report.sourceSystem &&
           p.targetSystem === report.targetSystem &&
           p.severity === 'warning'
    );
    const infoPairs = data.allFieldPairs.filter(
      p => p.sourceSystem === report.sourceSystem &&
           p.targetSystem === report.targetSystem &&
           p.severity === 'info'
    );

    // 严重冲突
    if (criticalPairs.length > 0) {
      lines.push('');
      lines.push(`  严重冲突 (${criticalPairs.length}):`);
      for (const pair of criticalPairs) {
        const lineagePath = getFieldLineagePath(
          data, pair.sourceSystem, pair.sourceField,
          pair.targetSystem, pair.targetField
        );
        lines.push(`    ● ${pair.sourceSystem}.${pair.sourceField} ↔ ${pair.targetSystem}.${pair.targetField}`);
        lines.push(`      漂移分数: ${pair.driftScore.toFixed(3)} | 类型: ${pair.conflictType || '-'}`);
        lines.push(`      描述: ${pair.conflictDescription || '无'}`);
        lines.push(`      血缘路径: ${lineagePath}`);
        lines.push('');
      }
    }

    // 警告冲突
    if (warningPairs.length > 0) {
      lines.push('');
      lines.push(`  警告冲突 (${warningPairs.length}):`);
      for (const pair of warningPairs.slice(0, 20)) {
        const lineagePath = getFieldLineagePath(
          data, pair.sourceSystem, pair.sourceField,
          pair.targetSystem, pair.targetField
        );
        lines.push(`    ● ${pair.sourceSystem}.${pair.sourceField} ↔ ${pair.targetSystem}.${pair.targetField}`);
        lines.push(`      漂移分数: ${pair.driftScore.toFixed(3)} | 类型: ${pair.conflictType || '-'}`);
        lines.push(`      描述: ${pair.conflictDescription || '无'}`);
        lines.push(`      血缘路径: ${lineagePath}`);
        lines.push('');
      }
      if (warningPairs.length > 20) {
        lines.push(`    ... 还有 ${warningPairs.length - 20} 个警告冲突`);
        lines.push('');
      }
    }

    // 正常/提示
    if (infoPairs.length > 0) {
      lines.push('');
      lines.push(`  正常/提示 (显示前 10 个，共 ${infoPairs.length}):`);
      for (const pair of infoPairs.slice(0, 10)) {
        lines.push(`    ○ ${pair.sourceSystem}.${pair.sourceField} ↔ ${pair.targetSystem}.${pair.targetField} (漂移: ${pair.driftScore.toFixed(3)})`);
      }
      if (infoPairs.length > 10) {
        lines.push(`    ... 还有 ${infoPairs.length - 10} 个正常字段对`);
      }
      lines.push('');
    }
  }

  // 整改建议
  if (data.reports.length > 0 && data.reports[0].suggestions.length > 0) {
    lines.push('=' .repeat(70));
    lines.push('整改建议');
    lines.push('=' .repeat(70));
    lines.push('');
    for (const suggestion of data.reports[0].suggestions) {
      const trimmed = suggestion.trim();
      if (trimmed) {
        lines.push(`  - ${trimmed}`);
      } else {
        lines.push('');
      }
    }
    lines.push('');
  }

  // 血缘图统计
  lines.push('=' .repeat(70));
  lines.push('字段血缘图统计');
  lines.push('=' .repeat(70));
  lines.push('');
  lines.push(`  节点数: ${data.lineageGraph.nodes.length}`);
  lines.push(`  边数: ${data.lineageGraph.edges.length}`);
  lines.push('');
  lines.push('  系统节点:');
  for (const node of data.lineageGraph.nodes.filter(n => n.type === 'system')) {
    lines.push(`    - ${node.name}`);
  }
  lines.push('');

  const reportContent = lines.join('\n');

  // 写入文件
  const reportPath = path.join(outputDir, 'report.txt');
  fs.writeFileSync(reportPath, reportContent, 'utf-8');

  return reportPath;
}

/**
 * 创建 report 命令
 */
export function createReportCommand(): Command {
  const command = new Command('report');

  command
    .description('从 analyze 命令的输出生成易读的终端表格报告和文本报告文件')
    .option('-i, --input <path>', '输入目录（包含 conflicts.json，默认: output）', 'output')
    .option('-o, --output <path>', '输出目录（默认与输入相同）')
    .option('-f, --format <type>', '输出格式: json/text/both（默认: both）', 'both')
    .option('-v, --verbose', '显示详细输出')
    .action((options) => {
      const inputDir = path.resolve(process.cwd(), options.input);
      const outputDir = options.output
        ? path.resolve(process.cwd(), options.output)
        : inputDir;
      const format = options.format as 'json' | 'text' | 'both';
      const verbose = options.verbose || false;

      // 加载冲突数据
      if (verbose) {
        console.log(chalk.gray(`[Report] 读取输入目录: ${inputDir}`));
      }

      const data = loadConflictData(inputDir);
      if (!data) {
        console.error(chalk.red(`✗ 未找到冲突报告数据`));
        console.error(chalk.gray(`  请先运行 analyze 命令，或确认 ${inputDir}/conflicts.json 存在`));
        process.exit(1);
      }

      if (verbose) {
        console.log(chalk.gray(`[Report] 加载了 ${data.allFieldPairs.length} 个字段配对`));
      }

      // 确保输出目录存在
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
      }

      // 生成报告
      const outputFormats: string[] = [];

      if (format === 'text' || format === 'both') {
        // 生成终端表格报告
        generateTerminalTable(data);
        outputFormats.push('终端表格');

        // 生成文本报告文件
        const reportPath = generateTextReport(data, outputDir);
        console.log(chalk.green(`\n✓ 文本报告已保存: ${reportPath}`));
        outputFormats.push(`文本文件 (${reportPath})`);
      }

      if (format === 'json' || format === 'both') {
        // JSON 格式已在 analyze 时生成，这里只做确认
        const conflictsPath = path.join(inputDir, 'conflicts.json');
        if (fs.existsSync(conflictsPath)) {
          outputFormats.push(`JSON 文件 (${conflictsPath})`);
        }
      }

      console.log(chalk.green(`\n✓ 报告生成完成！`));
      console.log(chalk.gray(`  输出格式: ${outputFormats.join(', ')}`));
    });

  return command;
}