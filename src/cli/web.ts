/**
 * Web 可视化服务器 CLI 命令
 */

import { Command } from 'commander';
import { startServer } from '../web/server';

export function createWebCommand(): Command {
  const command = new Command();

  command
    .name('web')
    .description('启动 Web 可视化服务器')
    .option('-p, --port <number>', '服务器端口', '3000')
    .option('-d, --data-dir <path>', '数据目录（包含 conflicts.json、lineage.json）', 'output')
    .action((options) => {
      const port = parseInt(options.port, 10);
      const dataDir = options.dataDir;

      if (isNaN(port) || port < 1 || port > 65535) {
        console.error('错误: 端口必须是 1-65535 之间的数字');
        process.exit(1);
      }

      startServer(port, dataDir);
    });

  return command;
}
