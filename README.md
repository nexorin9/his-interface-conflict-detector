# HIS接口方言冲突检测器

对比 HIS 与其他系统（EMR、LIS、PACS）接口数据字段的取值分布，自动发现同名不同义的语义漂移点，生成字段血缘地图，帮助信息科做接口治理。

## 项目背景

在医院信息系统中，HIS 与 EMR、LIS、PACS 等子系统之间的数据接口是数据互通的关键。然而，由于各系统建设时期不同开发商不同，相同字段名（如 `patient_id`、`gender`、`diagnosis_code`）在不同系统中的**值域、格式、语义**可能存在差异，导致数据对接时出现"同名不同义"的问题。

本工具通过对比分析各系统接口数据的字段分布，自动检测语义冲突点，生成直观的血缘地图和冲突报告，帮助信息科快速定位和解决接口数据不一致问题。

## 核心功能

- **多格式数据解析**：支持 CSV、JSON、Excel 格式的接口数据文件
- **字段智能配对**：基于字符串相似度算法自动匹配不同系统间的字段对
- **多类型冲突检测**：
  - 数值字段：KS 检验、均值/标准差差异、值域重叠度
  - 枚举字段：枚举值重叠度（IoU）、偏移方向检测
  - 日期字段：格式差异、范围差异检测
  - 文本字段：长度分布、特殊格式检测
- **血缘地图构建**：可视化展示系统间数据流向和字段关系
- **CLI + Web 双界面**：命令行批量分析 + Web 可视化交互
- **LLM 增强（可选）**：接入大模型生成冲突解释和整改建议

## 技术栈

- **运行时**：Node.js 18+
- **语言**：TypeScript（strict mode）
- **CLI**：commander.js + chalk
- **数据解析**：papaparse（CSV）、xlsx（Excel）
- **可视化**：ECharts 5
- **Web 服务**：Express
- **测试**：Jest

## 快速开始

### 安装

```bash
# 克隆项目
git clone <repository-url>
cd his-interface-conflict-detector

# 安装依赖
npm install

# 编译 TypeScript（如需构建生产版本）
npm run build
```

> **注意**：Node.js 版本需要 18 以上。运行 `node --version` 确认版本。

### 完整命令流示例

以下示例展示从零开始使用工具的完整流程：

**Step 1：准备数据文件**

在项目根目录创建 `data/` 目录，放入 CSV/JSON/Excel 格式的接口数据文件。

**Step 2：编写配置文件**

在项目根目录创建 `config.json`：

```json
{
  "dataSources": [
    { "systemName": "HIS", "filePaths": ["data/his_patient.csv"] },
    { "systemName": "EMR", "filePaths": ["data/emr_patient.csv"] }
  ],
  "systemRelations": [
    { "source": "HIS", "target": "EMR", "description": "患者数据同步" }
  ],
  "severityThreshold": { "critical": 0.6, "warning": 0.3 },
  "matchThreshold": 0.8,
  "outputDir": "./output"
}
```

**Step 3：运行分析**

```bash
# 开发模式直接运行（无需编译）
npm run dev -- analyze --config config.json --output output/

# 编译后运行
npm run build
npm start -- analyze --config config.json --output output/

# 干跑模式（不写文件，只预览）
npm run dev -- analyze --config config.json --dry-run

# 启用 LLM 解释（需在项目根目录创建 .env 并写入 OPENAI_API_KEY=sk-xxx）
npm run dev -- analyze --config config.json --llm

# Web 可视化服务器
npm run web
# 访问 http://localhost:3000
```

**Step 4 & 5 合一：查看报告**

分析完成后报告输出到 `output/` 目录（见下方"输出文件说明"）。

以下是一个完整 bash 脚本示例，从克隆项目到查看报告一气呵成：

```bash
# 1. 克隆项目
git clone <repository-url>
cd his-interface-conflict-detector

# 2. 安装依赖
npm install

# 3. 准备数据（将 CSV/JSON/Excel 文件放入 data/ 目录）

# 4. 编写配置文件
cat > config.json << 'EOF'
{
  "dataSources": [
    { "systemName": "HIS", "filePaths": ["data/his_patient.csv"] },
    { "systemName": "EMR", "filePaths": ["data/emr_patient.csv"] }
  ],
  "systemRelations": [
    { "source": "HIS", "target": "EMR", "description": "患者数据同步" }
  ]
}
EOF

# 5. 运行分析
npm run dev -- analyze --config config.json --output output/

# 6. 查看报告
cat output/report.txt
```

### 示例输出

```
============================================================
分析摘要
============================================================

  数据集: 2 个
  字段配对: 15 对
  严重冲突: 2
  警告冲突: 5
  正常/提示: 8

  TOP 冲突字段对:
    [CRITICAL] HIS.gender ↔ EMR.gender (漂移: 0.871)
    [CRITICAL] HIS.birth_date ↔ EMR.birth_date (漂移: 0.756)
    [WARNING]  HIS.diagnosis_code ↔ EMR.diagnosis_code (漂移: 0.412)

  整改建议:
    - 建议统一 HIS 和 EMR 的 gender 字段值域（M/F → 男/女）
    - 建议统一日期格式，推荐 YYYY-MM-DD
    - 建议确认 diagnosis_code 的编码体系是否一致

✓ 分析完成!
```

## 项目结构

```
his-interface-conflict-detector/
├── src/
│   ├── cli/           # CLI 命令行入口
│   ├── core/          # 核心分析引擎
│   │   ├── detectors/ # 各类冲突检测器
│   │   ├── lineage.ts # 血缘构建器
│   │   ├── matcher.ts # 字段配对器
│   │   └── engine.ts  # 统一检测引擎
│   ├── parsers/       # 数据解析器
│   ├── types/         # TypeScript 类型定义
│   ├── utils/         # 工具函数
│   └── web/           # Web 服务器
├── public/            # Web 静态页面
├── data/              # 数据目录
├── tests/             # 单元测试
├── README.md
├── package.json
└── tsconfig.json
```

## 示例数据

项目内置了示例数据集，位于 `data/examples/` 目录，包含三个系统的模拟接口数据：

| 文件 | 系统 | 说明 | 预设冲突点 |
|------|------|------|-----------|
| `his_patient.csv` | HIS | 患者主数据 | gender 使用 M/F，日期格式 YYYY/MM/DD |
| `emr_patient.csv` | EMR | 电子病历患者数据 | gender 使用 男/女，日期格式 YYYY-MM-DD |
| `lab_results.csv` | LIS | 检验结果数据 | 检验项目枚举值分布 |

**配置示例**（`data/examples/config.json`）：

```json
{
  "dataSources": [
    { "systemName": "HIS", "filePaths": ["his_patient.csv"] },
    { "systemName": "EMR", "filePaths": ["emr_patient.csv"] },
    { "systemName": "LIS", "filePaths": ["lab_results.csv"] }
  ],
  "systemRelations": [
    { "source": "HIS", "target": "EMR", "description": "患者数据同步" },
    { "source": "HIS", "target": "LIS", "description": "检验申请与结果回传" }
  ],
  "severityThreshold": { "critical": 0.6, "warning": 0.3 },
  "matchThreshold": 0.8,
  "outputDir": "./output",
  "llmEnabled": false
}
```

**快速体验**：

```bash
cd data/examples
# 使用开发模式运行分析
npm run dev -- analyze --config config.json --output ../output
```

可用示例数据验证 CLI 和 Web 可视化功能。

## 配置文件格式说明

配置文件为 **JSON 格式**（`.json`），支持以下字段：

### 顶级字段

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|------|------|------|--------|------|
| `dataSources` | `DataSourceConfig[]` | **是** | - | 数据源列表，至少需要 2 个 |
| `systemRelations` | `SystemRelation[]` | 否 | `[]` | 系统间关系定义，用于血缘构建 |
| `severityThreshold` | `SeverityThreshold` | 否 | `{critical:0.6, warning:0.3}` | 冲突严重程度阈值 |
| `matchThreshold` | `number` | 否 | `0.8` | 字段配对阈值（0-1），低于此值的配对不建立 |
| `outputDir` | `string` | 否 | `"./output"` | 输出目录路径 |
| `llmEnabled` | `boolean` | 否 | `false` | 是否启用 LLM 字段解释 |

### DataSourceConfig（数据源）

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `systemName` | `string` | **是** | 系统名称（如 "HIS"、"EMR"），唯一不可重复 |
| `filePaths` | `string[]` | **是** | 该系统的数据文件路径列表，支持 CSV/JSON/Excel |

### SystemRelation（系统关系）

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `source` | `string` | **是** | 源系统名称（须在 dataSources 中存在） |
| `target` | `string` | **是** | 目标系统名称 |
| `description` | `string` | 否 | 关系描述（如"患者数据同步"） |

### SeverityThreshold（阈值配置）

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|------|------|------|--------|------|
| `critical` | `number` | 否 | `0.6` | 严重冲突阈值（漂移分数 ≥ 此值标记为严重） |
| `warning` | `number` | 否 | `0.3` | 警告冲突阈值（漂移分数 ≥ 此值标记为警告） |

> 漂移分数 0-1，越接近 1 表示冲突越严重。低于 warning 阈值为 info（正常/提示）。

### 完整配置示例

```json
{
  "dataSources": [
    { "systemName": "HIS", "filePaths": ["data/his_patient.csv", "data/his_order.csv"] },
    { "systemName": "EMR", "filePaths": ["data/emr_patient.csv"] },
    { "systemName": "LIS", "filePaths": ["data/lab_results.csv"] }
  ],
  "systemRelations": [
    { "source": "HIS", "target": "EMR", "description": "患者数据同步" },
    { "source": "HIS", "target": "LIS", "description": "检验申请与结果回传" },
    { "source": "EMR", "target": "LIS", "description": "检验结果写入病历" }
  ],
  "severityThreshold": { "critical": 0.6, "warning": 0.3 },
  "matchThreshold": 0.8,
  "outputDir": "./output",
  "llmEnabled": false
}
```

## 输出文件说明

分析完成后，`output/` 目录中会生成以下文件：

| 文件 | 格式 | 说明 |
|------|------|------|
| `conflicts.json` | JSON | 完整冲突报告，包含所有字段对的漂移分数、严重程度、冲突类型、差异描述 |
| `lineage.json` | JSON | 血缘图可视化数据，包含节点（系统/字段）和边（数据流向） |
| `field-pairs.json` | JSON | 所有字段配对结果，含配对类型（exact/fuzzy）、相似度、漂移分数 |
| `report.txt` | 文本 | 人类可读的摘要报告，按严重程度分组显示冲突字段对及整改建议 |

### conflicts.json 结构

```json
{
  "generatedAt": "2026-04-03T12:00:00.000Z",
  "datasets": [
    { "systemName": "HIS", "filePath": "data/his_patient.csv", "totalRecords": 1000, "fieldCount": 15 }
  ],
  "matchResults": [
    { "source": "HIS", "target": "EMR", "paired": 12, "unmatchedSrc": 3, "unmatchedTgt": 2 }
  ],
  "lineageGraph": { "nodes": [...], "edges": [...] },
  "reports": [
    {
      "sourceSystem": "HIS",
      "targetSystem": "EMR",
      "summary": { "totalPairs": 12, "conflictsBySeverity": { "critical": 1, "warning": 3, "info": 8 } },
      "suggestions": ["建议统一 gender 字段值域"]
    }
  ],
  "allFieldPairs": [
    {
      "sourceSystem": "HIS",
      "targetSystem": "EMR",
      "sourceField": "gender",
      "targetField": "gender",
      "matchType": "exact",
      "similarity": 1.0,
      "driftScore": 0.871,
      "severity": "critical",
      "conflictType": "enum",
      "conflictDescription": "枚举值集合差异：HIS 使用 {M,F}，EMR 使用 {男,女}"
    }
  ]
}
```

### CLI 参数说明

| 参数 | 说明 |
|------|------|
| `-c, --config <path>` | 配置文件路径（JSON） |
| `-d, --data-dir <path>` | 数据目录路径（与 --config 二选一，自动扫描所有 CSV/JSON/Excel） |
| `-o, --output <dir>` | 输出目录（默认：output） |
| `-t, --threshold <num>` | 匹配阈值 0-1（默认：0.8） |
| `--severity-warning <num>` | 警告阈值 0-1（默认：0.3） |
| `--severity-critical <num>` | 严重阈值 0-1（默认：0.6） |
| `--dry-run` | 干跑模式，不写文件，只显示预览 |
| `--llm` | 启用 LLM 字段解释（需配置 .env 中的 API key） |
| `--format <type>` | 报告格式：json/text/both（默认：both） |

## 使用场景

- **信息科接口治理**：定期检测 HIS 与 EMR/LIS/PACS 接口数据一致性
- **系统集成项目**：新系统上线前做数据接口体检
- **数据质量审计**：发现数据孤岛和语义漂移问题

## 适用人群

- 医院信息科工程师
- HIS/EMR/LIS 集成项目负责人
- 医院数据治理人员

## 限制与注意事项

- 本工具仅做**辅助检测**，最终数据一致性判断需人工确认
- LLM 解释功能需要有效的 API key，默认关闭
- 仅支持结构化数据文件（CSV/JSON/Excel）

## 许可证

MIT

---

## 支持作者

如果您觉得这个项目对您有帮助，欢迎打赏支持！
Wechat:gdgdmp
![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| 币种 | 地址 |
|------|------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
