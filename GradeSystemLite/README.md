# GradeSystemLite · 学生成绩管理系统（大一上学期版）

> 课程项目 · 同一套系统的三种形态：**C 终端中文版 / C 终端英文版 / 本地网页版**。
> 三者共用同一套数据、同一套算法、同一套业务规则；网页版核心逻辑从 C 源码逐条移植，
> 并与 C 程序的实际输出逐项对照（274 项回归测试）。

| 目录 | 形态 | 说明 |
|---|---|---|
| [`c-terminal-chinese/`](c-terminal-chinese/) | C 终端 · 中文版 | 单文件 C 源码（**GBK**），面向 Windows 中文控制台；14 项功能 + 离线规则 AI |
| [`c-terminal-english/`](c-terminal-english/) | C 终端 · 英文版 | 纯 ASCII 源码，跨平台 Windows / Linux / macOS；功能与中文版完全相同 |
| [`web/`](web/) | 网页版 v0.0.2 | 纯静态、零依赖、完全离线；双击 `index.html` 即用；14 页 + 多轮追问 AI + 深浅主题 + 撤销重做/备份 |

仓库只包含**源码、数据、构建脚本与测试**；预编译 exe 与一键下载包放在 **Releases**，
不进入 git 历史（`.gitignore` 已排除 `*.exe` / `bin/` / 运行时导出报表）。

---

## 快速开始

### C 终端版

- **中文版**（Windows 中文控制台）：进入 `c-terminal-chinese/`，双击 `build.bat`（自动选 MSVC 或 gcc），
  或 `make`（gcc 必须带 `-finput-charset=GBK -fexec-charset=GBK`，Makefile 已内置）。
  详见 [`c-terminal-chinese/README.md`](c-terminal-chinese/README.md)。
- **英文版**（任意平台）：进入 `c-terminal-english/`，`make run`，或直接
  `cc -std=c17 -O2 -o bin/GradeSystemLite src/GradeSystemLite.c -lm`。
  详见 [`c-terminal-english/README.md`](c-terminal-english/README.md)。
- 不想编译：到 **Releases** 下载 zip，解压后双击 exe（`data-lite/` 已并排带好）。

### 网页版

双击 `web/index.html`（或 `web/启动网站.bat`）。无需安装、无需联网、无需服务器；
数据保存在浏览器 localStorage，老师身份可保存/导出/备份。详见 [`web/README.md`](web/README.md)。

---

## 数据基准（三形态一致）

- **40 名学生 / 3 个班 / 6 门课 / 3 场考试 / 720 条成绩（含 9 条缺考）**
- 均分走势：开学考 **66.84**（及格率 71.6%）→ 期中 **71.74**（86.6%）→ 期末 **76.67**（89.0%）
- 不及格人次：67 → 32 → 26；参评记录 236 / 239 / 236

## 业务规则（三形态一致）

- 成绩三态：有分数（0–100，0 分有效）/ 缺考（-1）/ 未录入（无记录）；
- 排名资格：当前考试所有课程都有有效成绩才参与排名；同分同名次、下一名跳号；
- 统计：均分/中位数/总体标准差/及格率(≥60)/优秀率(≥90)/学分加权/4.0 制 GPA；
- 趋势：三场最小二乘直线拟合 + ±1.96×RMSE 参考区间（三点不拟合二次曲线，避免过拟合）；
- AI 为**离线规则版**：关键词路由 + 实体抽取，每个数字现场计算，不调用大模型、不联网。

## 测试（网页版携带）

```bat
node web/tests/core.test.js   :: 274 项：与 C 程序 14 组参考输出逐项对照
node web/tests/v002.test.js   :: 192 项：v0.0.2 新增核心功能与 AI 增强
node web/tests/ui.test.js     :: 228 项：界面冒烟（可选，需 jsdom，未安装自动跳过）
```

## 编码说明

- 中文版源码与 CSV 为 **GBK**：`.gitattributes` 已禁止 Git 对其转码/换行规范化，字节原样保留；
  GitHub 网页预览中文源码显示乱码属正常，克隆后用记事本 / VS Code（选 GBK）打开即可。
- 英文版与网页版为纯 ASCII / UTF-8，任意平台可读。
- 中文 exe 需在代码页 936 的控制台运行（默认中文 Windows 开箱即用；若改过 `chcp 65001` 先改回 `chcp 936`）。

## 语法范围（答辩用）

C 版只用大一上学期语法：顺序/分支/循环/数组/函数/结构体/文件读写；
刻意不用指针变量、`malloc`、函数指针、WinAPI、socket。详见各终端版 README 的章节对照表。

---

## English summary

**GradeSystemLite** is a freshman-semester student grade management system in three forms:
a Chinese C console edition (GBK, Windows), an English C console edition (pure ASCII,
cross-platform), and a zero-dependency offline web edition (14 pages, rule-based AI with
multi-turn follow-ups, light/dark themes, undo/redo, CSV/JSON import-export).
All three share the same dataset (40 students, 6 courses, 3 exams, 720 records) and the same
business rules; the web core is ported line-by-line from the C source and regression-tested
against 14 captured C outputs (274 checks) plus 192 core and 228 UI checks.
Prebuilt binaries are published in **Releases**; this repository holds source, data and build scripts only.