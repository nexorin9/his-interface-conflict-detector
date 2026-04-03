/**
 * whitelist 命令 - 管理字段配对白名单
 */

import { Command } from 'commander';
import chalk from 'chalk';
import * as path from 'path';
import * as fs from 'fs';
import { WhitelistManager, WhitelistEntry } from '../core/matcher';

// 获取白名单文件路径（当前工作目录下）
function getWhitelistPath(): string {
  return path.join(process.cwd(), 'whitelist.json');
}

// 创建白名单命令
export function createWhitelistCommand(): Command {
  const command = new Command('whitelist');
  const whitelistPath = getWhitelistPath();
  const manager = new WhitelistManager(whitelistPath);

  command
    .description('管理字段配对白名单（添加/删除/列出固定配对）');

  // list 子命令 - 列出当前白名单
  command
    .command('list')
    .description('列出当前白名单中的所有配对')
    .action(() => {
      const entries = manager.list();

      if (entries.length === 0) {
        console.log(chalk.yellow('白名单为空'));
        return;
      }

      console.log(chalk.blue('\n=== 白名单配对 ===\n'));
      console.log(`${chalk.green('源字段').padEnd(20)} ${chalk.green('目标字段').padEnd(20)} ${chalk.green('源系统').padEnd(12)} ${chalk.green('目标系统')}`);
      console.log('-'.repeat(70));

      for (const entry of entries) {
        console.log(
          `${entry.sourceField.padEnd(20)} ${entry.targetField.padEnd(20)} ${entry.sourceSystem.padEnd(12)} ${entry.targetSystem}`
        );
      }

      console.log(chalk.gray(`\n共 ${entries.length} 条配对`));
    });

  // add 子命令 - 添加配对
  command
    .command('add <srcField> <tgtField> [srcSystem] [tgtSystem]')
    .description('添加字段配对到白名单 (格式: add 源字段 目标字段 [源系统] [目标系统])')
    .action((srcField: string, tgtField: string, srcSystem: string = 'SOURCE', tgtSystem: string = 'TARGET') => {
      const added = manager.add(srcField, tgtField, srcSystem, tgtSystem);

      if (added) {
        console.log(chalk.green(`\n✓ 已添加白名单配对:`));
        console.log(`  ${chalk.cyan(srcField)} → ${chalk.cyan(tgtField)} (${srcSystem} → ${tgtSystem})`);
      } else {
        console.log(chalk.yellow(`\n配对已存在: ${srcField} → ${tgtField}`));
      }
    });

  // remove 子命令 - 删除配对
  command
    .command('remove <srcField> <tgtField> [srcSystem] [tgtSystem]')
    .description('从白名单删除字段配对 (格式: remove 源字段 目标字段 [源系统] [目标系统])')
    .action((srcField: string, tgtField: string, srcSystem: string = 'SOURCE', tgtSystem: string = 'TARGET') => {
      const removed = manager.remove(srcField, tgtField, srcSystem, tgtSystem);

      if (removed) {
        console.log(chalk.green(`\n✓ 已删除白名单配对:`));
        console.log(`  ${chalk.cyan(srcField)} → ${chalk.cyan(tgtField)} (${srcSystem} → ${tgtSystem})`);
      } else {
        console.log(chalk.yellow(`\n白名单中未找到配对: ${srcField} → ${tgtField}`));
      }
    });

  // clear 子命令 - 清空白名单
  command
    .command('clear')
    .description('清空所有白名单配对')
    .action(() => {
      const entries = manager.list();

      if (entries.length === 0) {
        console.log(chalk.yellow('白名单已经是空的'));
        return;
      }

      // 清空文件
      const emptyPath = getWhitelistPath();
      fs.writeFileSync(emptyPath, JSON.stringify([], null, 2), 'utf-8');

      console.log(chalk.green(`\n✓ 已清空白名单 (${entries.length} 条配对)`));
    });

  return command;
}
