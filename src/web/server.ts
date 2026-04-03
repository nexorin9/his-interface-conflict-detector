/**
 * HIS 接口方言冲突检测器 - Web 可视化服务器
 */

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import * as fs from 'fs';
import * as path from 'path';
import { ConflictReport, LineageGraph } from '../types/index';

// 默认端口
const DEFAULT_PORT = 3000;

/**
 * 解析命令行参数
 */
function parseArgs(): { port: number; dataDir: string } {
  const args = process.argv.slice(2);
  let port = DEFAULT_PORT;
  let dataDir = 'output';

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' && i + 1 < args.length) {
      port = parseInt(args[i + 1], 10);
      i++;
    } else if (args[i] === '--data-dir' && i + 1 < args.length) {
      dataDir = args[i + 1];
      i++;
    }
  }

  return { port, dataDir };
}

/**
 * 异步读取文件
 */
function readJsonFile<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) {
      return null;
    }
    const content = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(content) as T;
  } catch (error) {
    console.error(`读取文件失败 ${filePath}:`, error);
    return null;
  }
}

/**
 * 获取目录下的文件列表
 */
function getFileList(dirPath: string): { files: { name: string; type: string }[]; directories: string[] } {
  try {
    if (!fs.existsSync(dirPath)) {
      return { files: [], directories: [] };
    }

    const items = fs.readdirSync(dirPath, { withFileTypes: true });
    const files = items
      .filter(item => item.isFile() && !item.name.startsWith('.'))
      .map(item => ({
        name: item.name,
        type: item.name.endsWith('.json') ? 'json' :
              item.name.endsWith('.csv') ? 'csv' :
              item.name.endsWith('.xlsx') ? 'excel' : 'other'
      }));

    const directories = items
      .filter(item => item.isDirectory())
      .map(item => item.name);

    return { files, directories };
  } catch (error) {
    console.error('读取目录失败:', error);
    return { files: [], directories: [] };
  }
}

/**
 * 创建 Express 应用
 */
export function createApp(dataDir: string = 'output'): express.Application {
  const app = express();
  const projectRoot = path.resolve(__dirname, '..', '..');

  // 中间件
  app.use(cors());
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // 静态文件服务 - public 目录
  const publicPath = path.join(projectRoot, 'public');
  if (fs.existsSync(publicPath)) {
    app.use(express.static(publicPath));
  }

  // 静态文件服务 - output 目录（用于直接访问生成的报告）
  const outputPath = path.join(projectRoot, dataDir);
  if (fs.existsSync(outputPath)) {
    app.use('/data', express.static(outputPath));
  }

  // 健康检查
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      service: 'his-interface-conflict-detector',
      version: '1.0.0'
    });
  });

  // 获取冲突报告
  app.get('/api/conflicts', (req: Request, res: Response) => {
    const conflictsFile = path.join(outputPath, 'conflicts.json');

    if (!fs.existsSync(conflictsFile)) {
      res.status(404).json({
        error: '冲突报告不存在',
        message: '请先运行 analyze 命令生成冲突报告',
        hint: '运行: npx his-conflict analyze --data-dir <数据目录>'
      });
      return;
    }

    const report = readJsonFile<ConflictReport>(conflictsFile);
    if (report) {
      res.json(report);
    } else {
      res.status(500).json({
        error: '读取冲突报告失败',
        message: '文件格式错误或已损坏'
      });
    }
  });

  // 获取血缘图数据
  app.get('/api/lineage', (req: Request, res: Response) => {
    const lineageFile = path.join(outputPath, 'lineage.json');

    if (!fs.existsSync(lineageFile)) {
      res.status(404).json({
        error: '血缘图数据不存在',
        message: '请先运行 analyze 命令生成血缘图',
        hint: '运行: npx his-conflict analyze --data-dir <数据目录>'
      });
      return;
    }

    const lineage = readJsonFile<LineageGraph>(lineageFile);
    if (lineage) {
      res.json(lineage);
    } else {
      res.status(500).json({
        error: '读取血缘图失败',
        message: '文件格式错误或已损坏'
      });
    }
  });

  // 获取字段配对数据
  app.get('/api/field-pairs', (req: Request, res: Response) => {
    const fieldPairsFile = path.join(outputPath, 'field-pairs.json');

    if (!fs.existsSync(fieldPairsFile)) {
      res.status(404).json({
        error: '字段配对数据不存在',
        message: '请先运行 analyze 命令'
      });
      return;
    }

    const fieldPairs = readJsonFile<unknown>(fieldPairsFile);
    if (fieldPairs) {
      res.json(fieldPairs);
    } else {
      res.status(500).json({
        error: '读取字段配对数据失败',
        message: '文件格式错误或已损坏'
      });
    }
  });

  // 获取分析配置信息
  app.get('/api/config', (req: Request, res: Response) => {
    const configFile = path.join(projectRoot, 'loaded-datasets.json');

    if (!fs.existsSync(configFile)) {
      res.status(404).json({
        error: '配置数据不存在',
        message: '请先运行 load 命令加载数据'
      });
      return;
    }

    const config = readJsonFile<unknown>(configFile);
    if (config) {
      res.json(config);
    } else {
      res.status(500).json({
        error: '读取配置数据失败',
        message: '文件格式错误或已损坏'
      });
    }
  });

  // 文件上传接口（可选集成）
  app.post('/api/upload', (req: Request, res: Response) => {
    try {
      const { fileName, content } = req.body;

      if (!fileName || !content) {
        res.status(400).json({
          error: '参数错误',
          message: '需要提供 fileName 和 content'
        });
        return;
      }

      // 确保上传目录存在
      const uploadDir = path.join(outputPath, 'uploads');
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }

      const filePath = path.join(uploadDir, fileName);
      fs.writeFileSync(filePath, content);

      res.json({
        success: true,
        filePath: `/data/uploads/${fileName}`,
        message: '文件上传成功'
      });
    } catch (error) {
      console.error('文件上传失败:', error);
      res.status(500).json({
        error: '文件上传失败',
        message: error instanceof Error ? error.message : '未知错误'
      });
    }
  });

  // 获取可用的数据文件列表
  app.get('/api/files', (req: Request, res: Response) => {
    const fileList = getFileList(outputPath);
    res.json(fileList);
  });

  // 错误处理中间件
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('服务器错误:', err);
    res.status(500).json({
      error: '服务器内部错误',
      message: err.message
    });
  });

  // 404 处理
  app.use((req: Request, res: Response) => {
    // 如果是 API 请求，返回 404 JSON
    if (req.originalUrl.startsWith('/api/')) {
      res.status(404).json({
        error: 'API 路由不存在',
        message: `无法找到路由: ${req.originalUrl}`
      });
      return;
    }

    // 否则尝试返回 index.html（SPA 模式）
    const indexPath = path.join(publicPath, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.sendFile(indexPath);
    } else {
      res.status(404).send(`
        <h1>404 - 页面未找到</h1>
        <p>请先运行 analyze 命令生成可视化数据</p>
        <p><a href="/api/health">检查服务状态</a></p>
      `);
    }
  });

  return app;
}

/**
 * 启动服务器
 */
export function startServer(port: number = DEFAULT_PORT, dataDir: string = 'output'): void {
  const app = createApp(dataDir);

  app.listen(port, () => {
    console.log(`
╔════════════════════════════════════════════════════════════╗
║     HIS 接口方言冲突检测器 - Web 可视化服务器                ║
╠════════════════════════════════════════════════════════════╣
║  服务器地址: http://localhost:${port}                           ║
║  数据目录: ${dataDir.padEnd(40)}║
╠════════════════════════════════════════════════════════════╣
║  API 路由:                                                 ║
║    GET /api/health       - 健康检查                        ║
║    GET /api/conflicts    - 获取冲突报告                    ║
║    GET /api/lineage      - 获取血缘图数据                 ║
║    GET /api/field-pairs  - 获取字段配对数据               ║
║    GET /api/files        - 获取可用数据文件列表           ║
║    POST /api/upload     - 上传数据文件（可选）           ║
╚════════════════════════════════════════════════════════════╝
    `);
  });
}

// 如果是直接运行此文件，则启动服务器
const currentFile = process.argv[1];
if (currentFile && currentFile.endsWith('server.ts')) {
  const { port, dataDir } = parseArgs();
  startServer(port, dataDir);
}
