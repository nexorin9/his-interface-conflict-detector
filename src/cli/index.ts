/**
 * CLI 主入口
 */

import { Command } from 'commander';
import { createLoadCommand } from './load';
import { createWhitelistCommand } from './whitelist';
import { createAnalyzeCommand } from './analyze';
import { createReportCommand } from './report';
import { createWebCommand } from './web';

const program = new Command();

program
  .name('his-interface-conflict-detector')
  .description('HIS 接口方言冲突检测器 - 对比 HIS 与其他系统接口数据字段的取值分布，自动发现同名不同义的语义漂移点')
  .version('1.0.0');

// 注册子命令
program.addCommand(createLoadCommand());
program.addCommand(createWhitelistCommand());
program.addCommand(createAnalyzeCommand());
program.addCommand(createReportCommand());
program.addCommand(createWebCommand());

// 默认命令显示帮助
if (process.argv.length === 2) {
  program.help();
}

program.parse(process.argv);