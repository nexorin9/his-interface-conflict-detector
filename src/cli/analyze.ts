/**
 * analyze 命令 - 主分析命令
 * 整合所有模块：加载数据源 → 字段配对 → 血缘构建 → 冲突检测 → 输出报告
 */

import { Command } from 'commander';
import chalk from 'chalk';
import * as path from 'path';
import * as fs from 'fs';
import { ConfigLoader } from '../core/loader';
import { FieldMatcher } from '../core/matcher';
import { ConflictEngine } from '../core/engine';
import { LineageBuilder } from '../core/lineage';
import { LLMExplainer } from '../core/llm';
import { SystemDataset, FieldPair } from '../types';
import { generateTerminalTable, generateTextReport } from './report';

// 进度输出函数
function progress(message: string, color: 'info' | 'success' | 'warning' | 'error' = 'info'): void {
  const prefix = chalk.gray('[Analyzer]');
  switch (color) {
    case 'success':
      console.log(chalk.green(`${prefix} ${message}`));
      break;
    case 'warning':
      console.log(chalk.yellow(`${prefix} ${message}`));
      break;
    case 'error':
      console.log(chalk.red(`${prefix} ${message}`));
      break;
    default:
      console.log(`${prefix} ${message}`);
  }
}

export function createAnalyzeCommand(): Command {
  const command = new Command('analyze');

  command
    .description('运行完整分析：加载数据源 → 字段配对 → 血缘构建 → 冲突检测 → 输出报告')
    .option('-c, --config <path>', '配置文件路径 (JSON 格式)')
    .option('-d, --data-dir <path>', '数据目录路径（与 --config 二选一）')
    .option('-o, --output <dir>', '输出目录路径（默认: output）', 'output')
    .option('-t, --threshold <number>', '匹配阈值 0-1（默认: 0.8）', '0.8')
    .option('--severity-warning <number>', '警告阈值 0-1（默认: 0.3）', '0.3')
    .option('--severity-critical <number>', '严重阈值 0-1（默认: 0.6）', '0.6')
    .option('--dry-run', '干跑模式：不写入文件，只显示预览')
    .option('-s, --system-map <json>', '系统名映射 JSON')
    .option('--format <type>', '报告格式: json/text/both（默认: both）', 'both')
    .option('--llm', '启用 LLM 字段解释（需配置 OPENAI_API_KEY 或 ANTHROPIC_API_KEY）')
    .action(async (options) => {
      try {
        // 解析阈值参数
        const matchThreshold = parseFloat(options.threshold);
        const warningThreshold = parseFloat(options.severityWarning);
        const criticalThreshold = parseFloat(options.severityCritical);

        if (isNaN(matchThreshold) || matchThreshold < 0 || matchThreshold > 1) {
          console.error(chalk.red('✗ 匹配阈值必须在 0-1 之间'));
          process.exit(1);
        }
        if (isNaN(warningThreshold) || isNaN(criticalThreshold)) {
          console.error(chalk.red('✗ 阈值参数必须是数字'));
          process.exit(1);
        }

        // 创建输出目录
        const outputDir = path.resolve(process.cwd(), options.output);
        if (!options.dryRun && !fs.existsSync(outputDir)) {
          fs.mkdirSync(outputDir, { recursive: true });
          progress(`创建输出目录: ${outputDir}`, 'success');
        }

        // ========== 阶段 1: 加载数据源 ==========
        console.log(chalk.blue('\n' + '='.repeat(60)));
        console.log(chalk.blue('阶段 1/5: 加载数据源'));
        console.log(chalk.blue('='.repeat(60) + '\n'));

        const loader = new ConfigLoader(progress);
        let datasets: SystemDataset[] = [];

        if (options.config) {
          const configPath = path.resolve(process.cwd(), options.config);
          if (!fs.existsSync(configPath)) {
            console.error(chalk.red(`✗ 配置文件不存在: ${configPath}`));
            process.exit(1);
          }
          datasets = await loader.loadFromConfig(configPath);
        } else if (options.dataDir) {
          const dataDir = path.resolve(process.cwd(), options.dataDir);
          if (!fs.existsSync(dataDir)) {
            console.error(chalk.red(`✗ 数据目录不存在: ${dataDir}`));
            process.exit(1);
          }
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

        console.log(chalk.green(`\n✓ 共加载 ${datasets.length} 个数据集`));

        if (datasets.length < 2) {
          console.error(chalk.red('✗ 至少需要 2 个数据集才能进行分析'));
          process.exit(1);
        }

        // ========== 阶段 2: 字段配对 ==========
        console.log(chalk.blue('\n' + '='.repeat(60)));
        console.log(chalk.blue('阶段 2/5: 字段配对'));
        console.log(chalk.blue('='.repeat(60) + '\n'));

        // 获取白名单路径
        const whitelistPath = path.join(process.cwd(), 'whitelist.json');
        const hasWhitelist = fs.existsSync(whitelistPath);

        const matcher = new FieldMatcher({
          matchThreshold,
          enableFuzzy: true,
          whitelistPath: hasWhitelist ? whitelistPath : undefined,
        });

        if (hasWhitelist) {
          progress(`加载白名单: ${whitelistPath}`, 'success');
        }

        const allPairs: FieldPair[] = [];
        const matchResults: { source: string; target: string; paired: number; unmatchedSrc: number; unmatchedTgt: number }[] = [];

        // 对每对系统进行字段配对
        for (let i = 0; i < datasets.length; i++) {
          for (let j = i + 1; j < datasets.length; j++) {
            const sourceDs = datasets[i];
            const targetDs = datasets[j];
            progress(`配对 ${sourceDs.systemName} ↔ ${targetDs.systemName}...`);

            const result = matcher.matchFieldPairs(sourceDs, targetDs);
            allPairs.push(...result.paired);

            matchResults.push({
              source: sourceDs.systemName,
              target: targetDs.systemName,
              paired: result.paired.length,
              unmatchedSrc: result.unmatchedSource.length,
              unmatchedTgt: result.unmatchedTarget.length,
            });

            progress(
              `  已配对: ${result.paired.length}, 未匹配源: ${result.unmatchedSource.length}, 未匹配目标: ${result.unmatchedTarget.length}`,
              'success'
            );
          }
        }

        console.log(chalk.green(`\n✓ 总计配对 ${allPairs.length} 个字段对`));

        // ========== 阶段 3: 血缘构建 ==========
        console.log(chalk.blue('\n' + '='.repeat(60)));
        console.log(chalk.blue('阶段 3/5: 血缘构建'));
        console.log(chalk.blue('='.repeat(60) + '\n'));

        const config = loader.getConfig();
        const relations = config?.systemRelations || [];

        const lineageBuilder = new LineageBuilder({
          systemRelations: relations,
          autoInferRelations: true,
        });
        lineageBuilder.setDatasets(datasets);
        lineageBuilder.setFieldPairs(allPairs);
        const lineageGraph = lineageBuilder.build();

        progress(`生成 ${lineageGraph.nodes.length} 个节点, ${lineageGraph.edges.length} 条边`, 'success');

        // ========== 阶段 4: 冲突检测 ==========
        console.log(chalk.blue('\n' + '='.repeat(60)));
        console.log(chalk.blue('阶段 4/5: 冲突检测'));
        console.log(chalk.blue('='.repeat(60) + '\n'));

        const engine = new ConflictEngine({
          warningThreshold,
          criticalThreshold,
        });

        // 对每对系统进行冲突检测
        const reports: { source: string; target: string; report: any }[] = [];

        for (let i = 0; i < datasets.length; i++) {
          for (let j = i + 1; j < datasets.length; j++) {
            const sourceDs = datasets[i];
            const targetDs = datasets[j];

            // 筛选出该系统对的字段配对
            const systemPairs = allPairs.filter(
              p => (p.sourceSystem === sourceDs.systemName && p.targetSystem === targetDs.systemName) ||
                   (p.sourceSystem === targetDs.systemName && p.targetSystem === sourceDs.systemName)
            );

            if (systemPairs.length === 0) continue;

            progress(`检测 ${sourceDs.systemName} ↔ ${targetDs.systemName} 的冲突...`);

            const report = engine.generateReport(sourceDs, targetDs, systemPairs);
            reports.push({
              source: sourceDs.systemName,
              target: targetDs.systemName,
              report,
            });

            // 统计冲突
            const critical = report.summary.conflictsBySeverity.critical;
            const warning = report.summary.conflictsBySeverity.warning;
            const info = report.summary.conflictsBySeverity.info;

            if (critical > 0) {
              progress(`  严重冲突: ${critical}`, 'error');
            }
            if (warning > 0) {
              progress(`  警告冲突: ${warning}`, 'warning');
            }
            if (info > 0) {
              progress(`  正常/提示: ${info}`, 'success');
            }
          }
        }

        // ========== 阶段 4.5: LLM 字段解释 ==========
        const llmExplainer = new LLMExplainer();

        if (options.llm) {
          console.log(chalk.blue('\n' + '='.repeat(60)));
          console.log(chalk.blue('阶段 4.5: LLM 字段解释'));
          console.log(chalk.blue('='.repeat(60) + '\n'));

          if (!llmExplainer.isConfigured()) {
            console.log(chalk.yellow('⚠ LLM 未配置：未找到 OPENAI_API_KEY 或 ANTHROPIC_API_KEY'));
            console.log(chalk.gray('  提示：在 .env 文件中配置 API key 可启用 LLM 解释'));
            console.log(chalk.gray('  示例：OPENAI_API_KEY=sk-xxx 或 ANTHROPIC_API_KEY=sk-ant-xxx\n'));
          } else {
            console.log(chalk.green(`✓ LLM 已配置（${llmExplainer.getProvider()} - ${llmExplainer.getModel()}）`));
            console.log('正在生成冲突字段解释...\n');

            // 收集需要解释的字段对
            const conflictPairs: { pair: FieldPair; sourceDs: SystemDataset; targetDs: SystemDataset }[] = [];
            for (let i = 0; i < datasets.length; i++) {
              for (let j = i + 1; j < datasets.length; j++) {
                const sourceDs = datasets[i];
                const targetDs = datasets[j];
                const systemPairs = allPairs.filter(
                  p => (p.sourceSystem === sourceDs.systemName && p.targetSystem === targetDs.systemName) ||
                       (p.sourceSystem === targetDs.systemName && p.targetSystem === sourceDs.systemName)
                );
                for (const pair of systemPairs) {
                  if (pair.severity !== 'info' && pair.conflictDetail) {
                    conflictPairs.push({ pair, sourceDs, targetDs });
                  }
                }
              }
            }

            if (conflictPairs.length > 0) {
              // 批量生成解释
              const explanations: { pair: FieldPair; explanation: any }[] = [];
              for (let idx = 0; idx < conflictPairs.length; idx++) {
                const { pair, sourceDs, targetDs } = conflictPairs[idx];
                const sourceFieldInfo = sourceDs.fields.find(f => f.fieldName === pair.sourceField);
                const targetFieldInfo = targetDs.fields.find(f => f.fieldName === pair.targetField);

                if (sourceFieldInfo && targetFieldInfo && pair.conflictDetail) {
                  process.stdout.write(`\r  处理中: ${idx + 1}/${conflictPairs.length} 字段对`);
                  const explanation = await llmExplainer.explainFieldPair(
                    sourceDs.systemName,
                    targetDs.systemName,
                    pair.sourceField,
                    pair.targetField,
                    sourceFieldInfo,
                    targetFieldInfo,
                    pair.conflictDetail
                  );
                  explanations.push({ pair, explanation });
                }
              }
              console.log(chalk.green(`\n✓ 已生成 ${explanations.length} 个字段解释`));

              // 将解释添加到输出
              for (const { pair, explanation } of explanations) {
                if (!pair.conflictDetail) {
                  pair.conflictDetail = {
                    type: 'text',
                    description: 'LLM解释',
                    sourceValue: '-',
                    targetValue: '-',
                  };
                }
                (pair.conflictDetail as any).llmExplanation = explanation.explanation;
                (pair.conflictDetail as any).llmSuggestion = explanation.suggestion;
                (pair.conflictDetail as any).llmConfidence = explanation.confidence;
              }
            } else {
              console.log(chalk.gray('  未发现需要解释的冲突字段'));
            }
            console.log('');
          }
        }

        // ========== 阶段 5: 输出报告 ==========
        console.log(chalk.blue('\n' + '='.repeat(60)));
        console.log(chalk.blue('阶段 5/5: 输出报告'));
        console.log(chalk.blue('='.repeat(60) + '\n'));

        // 获取报告格式参数
        const reportFormat = (options.format as 'json' | 'text' | 'both') || 'both';

        if (!options.dryRun) {
          // 计算聚合摘要（用于多系统场景）
          const totalFieldPairs = allPairs.length;
          const matchedPairs = allPairs.filter(p => p.matchType !== 'whitelist').length;
          const whitelistPairs = allPairs.filter(p => p.matchType === 'whitelist').length;
          const conflictsBySeverity = {
            critical: allPairs.filter(p => p.severity === 'critical').length,
            warning: allPairs.filter(p => p.severity === 'warning').length,
            info: allPairs.filter(p => p.severity === 'info').length,
          };
          const conflictsByType = {
            numeric: allPairs.filter(p => p.conflictDetail?.type === 'numeric').length,
            enum: allPairs.filter(p => p.conflictDetail?.type === 'enum').length,
            date: allPairs.filter(p => p.conflictDetail?.type === 'date').length,
            text: allPairs.filter(p => p.conflictDetail?.type === 'text').length,
          };
          const nonWhitelistPairs = allPairs.filter(p => p.matchType !== 'whitelist');
          const avgDriftScore = nonWhitelistPairs.length > 0
            ? nonWhitelistPairs.reduce((sum, p) => sum + p.driftScore, 0) / nonWhitelistPairs.length
            : 0;

          // 计算未匹配字段数
          const allFieldNames = new Set<string>();
          const pairedFields = new Set<string>();
          datasets.forEach(ds => {
            ds.fields.forEach(f => {
              allFieldNames.add(`${ds.systemName}::${f.fieldName}`);
            });
          });
          allPairs.forEach(p => {
            pairedFields.add(`${p.sourceSystem}::${p.sourceField}`);
            pairedFields.add(`${p.targetSystem}::${p.targetField}`);
          });
          const unmatchedFields = allFieldNames.size - pairedFields.size;

          // 合并所有报告
          const mergedReport = {
            generatedAt: new Date().toISOString(),
            datasets: datasets.map(ds => ({
              systemName: ds.systemName,
              filePath: ds.filePath,
              totalRecords: ds.totalRecords,
              fieldCount: ds.fields.length,
            })),
            summary: {
              totalFieldPairs,
              matchedPairs,
              unmatchedFields,
              whitelistPairs,
              conflictsBySeverity,
              conflictsByType,
              avgDriftScore,
            },
            matchResults,
            lineageGraph,
            reports: reports.map(r => ({
              sourceSystem: r.source,
              targetSystem: r.target,
              summary: r.report.summary,
              suggestions: r.report.suggestions,
            })),
            allFieldPairs: allPairs.map(p => ({
              sourceSystem: p.sourceSystem,
              targetSystem: p.targetSystem,
              sourceField: p.sourceField,
              targetField: p.targetField,
              matchType: p.matchType,
              similarity: p.similarity,
              driftScore: p.driftScore,
              severity: p.severity,
              conflictType: p.conflictDetail?.type,
              conflictDescription: p.conflictDetail?.description,
            })),
          };

          // 输出冲突报告 (JSON)
          if (reportFormat === 'json' || reportFormat === 'both') {
            const conflictsPath = path.join(outputDir, 'conflicts.json');
            fs.writeFileSync(conflictsPath, JSON.stringify(mergedReport, null, 2), 'utf-8');
            progress(`冲突报告已保存: ${conflictsPath}`, 'success');
          }

          // 输出血缘图
          if (reportFormat === 'json' || reportFormat === 'both') {
            const lineagePath = path.join(outputDir, 'lineage.json');
            const lineageData = lineageBuilder.exportForVisualization();
            fs.writeFileSync(lineagePath, JSON.stringify(lineageData, null, 2), 'utf-8');
            progress(`血缘图已保存: ${lineagePath}`, 'success');
          }

          // 输出配对报告 (JSON)
          if (reportFormat === 'json' || reportFormat === 'both') {
            const pairsPath = path.join(outputDir, 'field-pairs.json');
            fs.writeFileSync(pairsPath, JSON.stringify(allPairs, null, 2), 'utf-8');
            progress(`字段配对已保存: ${pairsPath}`, 'success');
          }

          // 生成文本报告
          if (reportFormat === 'text' || reportFormat === 'both') {
            const reportPath = generateTextReport(mergedReport, outputDir);
            progress(`文本报告已保存: ${reportPath}`, 'success');
          }

          // 终端表格报告
          if (reportFormat === 'text' || reportFormat === 'both') {
            generateTerminalTable(mergedReport);
          }
        }

        // ========== 摘要输出 ==========
        console.log(chalk.blue('\n' + '='.repeat(60)));
        console.log(chalk.blue('分析摘要'));
        console.log(chalk.blue('='.repeat(60) + '\n'));

        // 汇总统计
        let totalCritical = 0;
        let totalWarning = 0;
        let totalInfo = 0;
        for (const r of reports) {
          totalCritical += r.report.summary.conflictsBySeverity.critical;
          totalWarning += r.report.summary.conflictsBySeverity.warning;
          totalInfo += r.report.summary.conflictsBySeverity.info;
        }

        console.log(`  数据集: ${chalk.yellow(datasets.length.toString())} 个`);
        console.log(`  字段配对: ${chalk.yellow(allPairs.length.toString())} 对`);
        console.log(`  严重冲突: ${chalk.red(totalCritical.toString())}`);
        console.log(`  警告冲突: ${chalk.yellow(totalWarning.toString())}`);
        console.log(`  正常/提示: ${chalk.green(totalInfo.toString())}`);
        console.log('');

        // TOP 5 严重冲突
        const allConflictsSorted = allPairs
          .filter(p => p.severity === 'critical' || p.severity === 'warning')
          .sort((a, b) => b.driftScore - a.driftScore)
          .slice(0, 5);

        if (allConflictsSorted.length > 0) {
          console.log(chalk.yellow('  TOP 冲突字段对:'));
          for (const pair of allConflictsSorted) {
            const sevColor = pair.severity === 'critical' ? chalk.red : chalk.yellow;
            console.log(
              `    ${sevColor(`[${pair.severity.toUpperCase()}]`)} ` +
              `${pair.sourceSystem}.${pair.sourceField} ↔ ${pair.targetSystem}.${pair.targetField} ` +
              `(漂移: ${pair.driftScore.toFixed(3)})`
            );
          }
          console.log('');
        }

        // 整改建议
        if (reports.length > 0) {
          console.log(chalk.cyan('  整改建议:'));
          for (const suggestion of reports[0].report.suggestions.slice(0, 3)) {
            console.log(`    ${chalk.gray('-')} ${suggestion}`);
          }
          console.log('');
        }

        if (options.dryRun) {
          console.log(chalk.yellow('  [干跑模式] 以上为预览结果，未写入文件'));
          console.log('');
        }

        console.log(chalk.green('✓ 分析完成!'));

      } catch (error) {
        console.error(chalk.red(`\n✗ 分析失败: ${(error as Error).message}`));
        console.error(chalk.gray((error as Error).stack || ''));
        process.exit(1);
      }
    });

  return command;
}