/**
 * LLM 字段描述生成器
 * 使用 LLM API 为冲突字段对生成自然语言解释和整改建议
 */

import * as https from 'https';
import { FieldPair, FieldInfo, ConflictDetail } from '../types';

// API 配置接口
export interface LLMConfig {
  provider: 'openai' | 'anthropic';
  apiKey: string;
  model?: string;
}

// LLM 解释结果
export interface LLMExplanation {
  explanation: string;        // 自然语言解释
  suggestion: string;          // 整改建议
  confidence: number;          // 置信度 0-1
  rawResponse?: string;        // 原始响应（调试用）
}

export class LLMExplainer {
  private apiKey: string = '';
  private provider: 'openai' | 'anthropic' = 'openai';
  private model: string = 'gpt-3.5-turbo';

  constructor() {
    this.loadConfig();
  }

  /**
   * 从环境变量加载配置
   */
  private loadConfig(): void {
    // 优先使用 OpenAI
    if (process.env.OPENAI_API_KEY) {
      this.apiKey = process.env.OPENAI_API_KEY;
      this.provider = 'openai';
      this.model = process.env.OPENAI_MODEL || 'gpt-3.5-turbo';
    } else if (process.env.ANTHROPIC_API_KEY) {
      this.apiKey = process.env.ANTHROPIC_API_KEY;
      this.provider = 'anthropic';
      this.model = process.env.ANTHROPIC_MODEL || 'claude-3-sonnet-20240229';
    }
  }

  /**
   * 检查是否已配置 LLM
   */
  isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  /**
   * 获取当前 provider
   */
  getProvider(): string {
    return this.provider;
  }

  /**
   * 获取当前模型
   */
  getModel(): string {
    return this.model;
  }

  /**
   * 构建 prompt
   */
  private buildPrompt(
    sourceSystem: string,
    targetSystem: string,
    sourceField: string,
    targetField: string,
    sourceFieldInfo: FieldInfo,
    targetFieldInfo: FieldInfo,
    conflictDetail: ConflictDetail
  ): string {
    const fieldType = conflictDetail.type;
    const description = conflictDetail.description;
    const metrics = conflictDetail.metrics || {};

    let prompt = `你是一位医院信息系统数据接口专家。请分析以下字段冲突：

**源系统**: ${sourceSystem}
**目标系统**: ${targetSystem}
**源字段**: ${sourceField}
**目标字段**: ${targetField}
**字段类型**: ${fieldType}
**冲突描述**: ${description}

**源字段统计信息**:
- 数据类型: ${sourceFieldInfo.dataType}
- 总记录数: ${sourceFieldInfo.totalCount}
- 空值率: ${(sourceFieldInfo.nullRate * 100).toFixed(2)}%`;

    // 根据类型添加特定指标
    if (fieldType === 'enum' && metrics.iou !== undefined) {
      prompt += `\n- 枚举值重叠度(IoU): ${metrics.iou.toFixed(3)}`;
    }

    if (fieldType === 'numeric') {
      prompt += `\n- KS 统计量: ${metrics.ksStatistic?.toFixed(3) || 'N/A'}`;
      prompt += `\n- 均值差异: ${metrics.meanDiff?.toFixed(3) || 'N/A'}`;
      prompt += `\n- 标准差差异: ${metrics.stdDiff?.toFixed(3) || 'N/A'}`;
      prompt += `\n- 值域重叠度: ${metrics.rangeOverlap?.toFixed(3) || 'N/A'}`;
    }

    if (fieldType === 'date') {
      prompt += `\n- 日期格式: ${sourceFieldInfo.dateFormat || '未识别'}`;
      prompt += `\n- 格式不一致度: ${metrics.formatInconsistency?.toFixed(3) || 'N/A'}`;
    }

    if (fieldType === 'text') {
      prompt += `\n- 平均长度: ${sourceFieldInfo.avgLength?.toFixed(1) || 'N/A'}`;
      prompt += `\n- 最大长度: ${sourceFieldInfo.maxLength || 'N/A'}`;
      prompt += `\n- 平均长度差异: ${metrics.avgLengthDiff?.toFixed(3) || 'N/A'}`;
    }

    prompt += `\n\n**目标字段统计信息**:
- 数据类型: ${targetFieldInfo.dataType}
- 总记录数: ${targetFieldInfo.totalCount}
- 空值率: ${(targetFieldInfo.nullRate * 100).toFixed(2)}%`;

    if (fieldType === 'enum' && metrics.iou !== undefined) {
      prompt += `\n- 枚举值重叠度(IoU): ${metrics.iou.toFixed(3)}`;
    }

    if (fieldType === 'numeric') {
      prompt += `\n- KS 统计量: ${metrics.ksStatistic?.toFixed(3) || 'N/A'}`;
    }

    if (fieldType === 'date') {
      prompt += `\n- 日期格式: ${targetFieldInfo.dateFormat || '未识别'}`;
    }

    if (fieldType === 'text') {
      prompt += `\n- 平均长度: ${targetFieldInfo.avgLength?.toFixed(1) || 'N/A'}`;
      prompt += `\n- 最大长度: ${targetFieldInfo.maxLength || 'N/A'}`;
    }

    prompt += `

请给出：
1. 造成这种差异的可能原因（简要说明）
2. 对数据对接的影响（简要说明）
3. 整改建议（如有）
`;

    return prompt;
  }

  /**
   * 调用 OpenAI API
   */
  private callOpenAI(prompt: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const data = JSON.stringify({
        model: this.model,
        messages: [
          {
            role: 'system',
            content: '你是一位医院信息系统数据接口专家，擅长分析数据冲突并提供专业建议。'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.3,
        max_tokens: 500
      });

      const url = new URL('https://api.openai.com/v1/chat/completions');
      const options: https.RequestOptions = {
        hostname: url.hostname,
        port: 443,
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          'Authorization': `Bearer ${this.apiKey}`
        }
      };

      const req = https.request(options, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            const response = JSON.parse(body);
            if (response.error) {
              reject(new Error(`OpenAI API Error: ${response.error.message}`));
            } else {
              resolve(response.choices[0]?.message?.content || '');
            }
          } catch (e) {
            reject(new Error(`Failed to parse OpenAI response: ${body}`));
          }
        });
      });

      req.on('error', reject);
      req.write(data);
      req.end();
    });
  }

  /**
   * 调用 Anthropic API
   */
  private callAnthropic(prompt: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const data = JSON.stringify({
        model: this.model,
        messages: [
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.3,
        max_tokens: 500
      });

      const url = new URL('https://api.anthropic.com/v1/messages');
      const options: https.RequestOptions = {
        hostname: url.hostname,
        port: 443,
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01'
        }
      };

      const req = https.request(options, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            const response = JSON.parse(body);
            if (response.error) {
              reject(new Error(`Anthropic API Error: ${response.error.message}`));
            } else {
              resolve(response.content[0]?.text || '');
            }
          } catch (e) {
            reject(new Error(`Failed to parse Anthropic response: ${body}`));
          }
        });
      });

      req.on('error', reject);
      req.write(data);
      req.end();
    });
  }

  /**
   * 调用 LLM API
   */
  private callLLM(prompt: string): Promise<string> {
    if (this.provider === 'anthropic') {
      return this.callAnthropic(prompt);
    }
    return this.callOpenAI(prompt);
  }

  /**
   * 解析 LLM 返回的解释
   */
  private parseExplanation(text: string): { explanation: string; suggestion: string } {
    let explanation = text;
    let suggestion = '';

    // 尝试提取建议部分
    const suggestionMatch = text.match(/(?:建议|整改建议|suggestion):?\s*([\s\S]*?)$/i);
    if (suggestionMatch) {
      explanation = text.substring(0, suggestionMatch.index).trim();
      suggestion = suggestionMatch[1].trim();
    }

    return { explanation, suggestion };
  }

  /**
   * 生成字段对冲突解释
   */
  async explainFieldPair(
    sourceSystem: string,
    targetSystem: string,
    sourceField: string,
    targetField: string,
    sourceFieldInfo: FieldInfo,
    targetFieldInfo: FieldInfo,
    conflictDetail: ConflictDetail
  ): Promise<LLMExplanation> {
    // 未配置时返回默认解释
    if (!this.isConfigured()) {
      return {
        explanation: conflictDetail.description || '未检测到详细冲突信息',
        suggestion: '请配置 LLM API key 以获取详细解释',
        confidence: 0
      };
    }

    const prompt = this.buildPrompt(
      sourceSystem,
      targetSystem,
      sourceField,
      targetField,
      sourceFieldInfo,
      targetFieldInfo,
      conflictDetail
    );

    try {
      const response = await this.callLLM(prompt);
      const { explanation, suggestion } = this.parseExplanation(response);

      return {
        explanation,
        suggestion: suggestion || this.generateDefaultSuggestion(conflictDetail.type),
        confidence: 0.8,
        rawResponse: response
      };
    } catch (error) {
      return {
        explanation: conflictDetail.description || '获取解释失败',
        suggestion: `接口调用出错: ${error instanceof Error ? error.message : String(error)}`,
        confidence: 0
      };
    }
  }

  /**
   * 批量生成字段对冲突解释
   */
  async explainFieldPairs(
    sourceSystem: string,
    targetSystem: string,
    fieldPairs: FieldPair[],
    getFieldInfo: (system: string, field: string) => FieldInfo | undefined
  ): Promise<Map<string, LLMExplanation>> {
    const results = new Map<string, LLMExplanation>();

    for (const pair of fieldPairs) {
      if (pair.severity === 'info' || !pair.conflictDetail) {
        continue; // 跳过正常的字段对
      }

      const key = `${pair.sourceField}_${pair.targetField}`;
      const sourceFieldInfo = getFieldInfo(sourceSystem, pair.sourceField);
      const targetFieldInfo = getFieldInfo(targetSystem, pair.targetField);

      if (!sourceFieldInfo || !targetFieldInfo) {
        continue;
      }

      const explanation = await this.explainFieldPair(
        sourceSystem,
        targetSystem,
        pair.sourceField,
        pair.targetField,
        sourceFieldInfo,
        targetFieldInfo,
        pair.conflictDetail
      );

      results.set(key, explanation);
    }

    return results;
  }

  /**
   * 生成默认建议（根据冲突类型）
   */
  private generateDefaultSuggestion(type: string): string {
    switch (type) {
      case 'numeric':
        return '建议核查数值精度和单位是否一致';
      case 'enum':
        return '建议统一两端的值域定义和代码表';
      case 'date':
        return '建议统一日期格式（如 YYYY-MM-DD）';
      case 'text':
        return '建议检查文本长度限制和格式规范';
      default:
        return '建议核查数据采集口径是否一致';
    }
  }
}