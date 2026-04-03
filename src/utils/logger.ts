/**
 * 日志记录系统
 * 支持 log/info/warn/error 四个级别
 * 支持 --verbose 参数输出详细日志
 * 日志写入 logs/ 目录，按日期分割
 */

import * as fs from 'fs';
import * as path from 'path';

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
}

export interface LoggerConfig {
  level: LogLevel;
  verbose: boolean;
  logDir: string;
  enableConsole: boolean;
  enableFile: boolean;
}

const DEFAULT_CONFIG: LoggerConfig = {
  level: LogLevel.INFO,
  verbose: false,
  logDir: 'logs',
  enableConsole: true,
  enableFile: true,
};

// 使用闭包管理的全局配置
let _globalConfig: LoggerConfig = { ...DEFAULT_CONFIG };
let _logStreams: Map<string, fs.WriteStream> = new Map();

function getGlobalConfig(): LoggerConfig {
  return { ..._globalConfig };
}

function setGlobalConfig(config: Partial<LoggerConfig>): void {
  _globalConfig = { ..._globalConfig, ...config };
}

function setLogLevel(level: LogLevel): void {
  _globalConfig.level = level;
}

function setVerbose(verbose: boolean): void {
  _globalConfig.verbose = verbose;
  if (verbose) {
    _globalConfig.level = LogLevel.DEBUG;
  }
}

function setLogDir(dir: string): void {
  _globalConfig.logDir = dir;
}

function closeAllStreams(): void {
  for (const [key, stream] of _logStreams) {
    stream.end();
    _logStreams.delete(key);
  }
}

export class Logger {
  private config: LoggerConfig;
  private moduleName: string;

  constructor(moduleName: string, config?: Partial<LoggerConfig>) {
    this.moduleName = moduleName;
    this.config = { ...getGlobalConfig(), ...config };
  }

  /**
   * 获取当前日期字符串（用于日志文件名）
   */
  private getDateString(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  /**
   * 获取带毫秒的完整时间戳
   */
  private getTimestamp(): string {
    const now = new Date();
    const datePart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const timePart = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}.${String(now.getMilliseconds()).padStart(3, '0')}`;
    return `${datePart} ${timePart}`;
  }

  /**
   * 获取或创建当天的日志文件流
   */
  private getLogStream(): fs.WriteStream | null {
    if (!this.config.enableFile) return null;

    const dateStr = this.getDateString();
    const logFileName = `app-${dateStr}.log`;
    const streamKey = `${this.config.logDir}/${logFileName}`;

    if (!_logStreams.has(streamKey)) {
      // 确保日志目录存在
      const logDir = path.resolve(this.config.logDir);
      if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
      }

      const logFilePath = path.join(logDir, logFileName);
      const stream = fs.createWriteStream(logFilePath, { flags: 'a', encoding: 'utf-8' });

      stream.on('error', (err) => {
        console.error(`[Logger] Failed to write to log file: ${err.message}`);
      });

      _logStreams.set(streamKey, stream);
    }

    return _logStreams.get(streamKey) || null;
  }

  /**
   * 格式化日志消息
   */
  private formatMessage(level: string, message: string, data?: unknown): string {
    const timestamp = this.getTimestamp();
    let formatted = `[${timestamp}] [${level.padEnd(5)}] [${this.moduleName}] ${message}`;

    if (data !== undefined) {
      if (data instanceof Error) {
        formatted += `\n  Error: ${data.message}\n  Stack: ${data.stack}`;
      } else if (typeof data === 'object') {
        formatted += `\n  Data: ${JSON.stringify(data, null, 2)}`;
      } else {
        formatted += ` ${String(data)}`;
      }
    }

    return formatted;
  }

  /**
   * 获取日志级别标签
   */
  private getLevelLabel(level: LogLevel): string {
    switch (level) {
      case LogLevel.DEBUG: return 'DEBUG';
      case LogLevel.INFO: return 'INFO';
      case LogLevel.WARN: return 'WARN';
      case LogLevel.ERROR: return 'ERROR';
      default: return 'UNKNOWN';
    }
  }

  /**
   * 内部日志写入方法
   */
  private write(level: LogLevel, message: string, data?: unknown): void {
    if (level < this.config.level) return;
    if (level === LogLevel.DEBUG && !this.config.verbose) return;

    const levelLabel = this.getLevelLabel(level);
    const formattedMessage = this.formatMessage(levelLabel, message, data);

    // 输出到控制台
    if (this.config.enableConsole) {
      switch (level) {
        case LogLevel.DEBUG:
          console.debug(formattedMessage);
          break;
        case LogLevel.INFO:
          console.log(formattedMessage);
          break;
        case LogLevel.WARN:
          console.warn(formattedMessage);
          break;
        case LogLevel.ERROR:
          console.error(formattedMessage);
          break;
      }
    }

    // 写入文件
    const stream = this.getLogStream();
    if (stream) {
      stream.write(formattedMessage + '\n');
    }
  }

  /**
   * Debug 级别日志
   */
  debug(message: string, data?: unknown): void {
    this.write(LogLevel.DEBUG, message, data);
  }

  /**
   * Info 级别日志
   */
  info(message: string, data?: unknown): void {
    this.write(LogLevel.INFO, message, data);
  }

  /**
   * Warn 级别日志
   */
  warn(message: string, data?: unknown): void {
    this.write(LogLevel.WARN, message, data);
  }

  /**
   * Error 级别日志
   */
  error(message: string, data?: unknown): void {
    this.write(LogLevel.ERROR, message, data);
  }

  /**
   * Log 级别日志（与 info 相同）
   */
  log(message: string, data?: unknown): void {
    this.write(LogLevel.INFO, message, data);
  }

  // 静态方法暴露给外部模块使用
  static setGlobalConfig = setGlobalConfig;
  static getGlobalConfig = getGlobalConfig;
  static setLogLevel = setLogLevel;
  static setVerbose = setVerbose;
  static setLogDir = setLogDir;
  static closeAll = closeAllStreams;
}

/**
 * 创建模块日志实例的工厂函数
 */
export function createLogger(moduleName: string): Logger {
  return new Logger(moduleName);
}
