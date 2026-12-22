# 学生成绩管理系统 · 大一上学期版（中文原版）

> **版本：0.0.1**
> 单文件 C 程序，只用大一上学期学到的知识写成：顺序、分支、循环、数组、函数、结构体、文件读写。
> 本目录是**中文原版**，源码与数据均为 **GBK 编码**，面向 Windows 中文控制台。
> 仓库内的 [`c-terminal-english`](../c-terminal-english/) 是功能完全相同的**英文版**（纯 ASCII、跨平台）；
> [`web`](../web/) 是同一套数据与规则的**零依赖网页版**（v0.0.2）。

## 功能一览

双角色、14 个功能页，数字全部由 C 现场计算：

| 编号 | 功能 | 学生 | 老师 |
|---|---|:---:|:---:|
| 1 | 成绩查询（学号/姓名，三次考试加权均分、成绩单、掌握情况条） | ✓ | ✓ |
| 2 | 数据总览（均分/及格率/标准差/走势/课程统计/班级对比） | | ✓ |
| 3 | 学生名单 | | ✓ |
| 4 | 学生档案 | ✓ | ✓ |
| 5 | 成绩排名（GPA、班内/年级排名） | ✓ | ✓ |
| 6 | 课程分析 | ✓ | ✓ |
| 7 | 不及格预警 | | ✓ |
| 8 | 成绩录入 | | ✓ |
| 9 | 学生管理（增删改） | | ✓ |
| 10 | 报表导出（成绩总表 / 三次考试对比 / 成绩分析报告） | | ✓ |
| 11 | AI 助手（本地规则版，见下文） | ✓ | ✓ |
| 12 | 切换考试 | ✓ | ✓ |
| 13 | 趋势预测（最小二乘拟合 + 趋势图） | ✓ | ✓ |
| 14 | 课程管理 | | ✓ |

- **学生角色**：绑定本人后只显示本人数据，写操作一律拦截。
- **AI 助手**：离线规则版——用 `strstr` 认出问句里的学生名/考试名，按关键词分路（趋势预测、排名、成绩分析、不及格名单、及格率/均分、最难课程），回答里的每个数字都是当场算的；句子由固定模板拼成，不调用任何大模型或网络。

## 快速开始（Windows）

**方式一（推荐）**：到 GitHub **Releases** 下载 zip，解压后双击 `terminal-chinese\GradeSystemLite.exe`
（`data-lite\` 已并排带好，开箱即用）。

**方式二**：仓库只含源码，先编译再运行。在仓库根目录执行：

```bat
cd c-terminal-chinese
build.bat
bin\GradeSystemLite.exe
```

数据目录 `data-lite\` 必须与 exe 的工作目录并排。
精简版用 `build.bat slim` 或 `make slim` 产出 `bin\GradeSystemLite-slim.exe`（代码相同，只压了注释，见下文）。

> 运行环境：Windows 中文系统（控制台代码页 936/GBK）。程序按 GBK 输出中文，
> 在默认中文 Windows 上开箱即用；若控制台被改成 UTF-8（`chcp 65001`），先改回 `chcp 936`。

## 目录结构

```
c-terminal-chinese\
├─ src\
│   ├─ GradeSystemLite.c      单文件源码（GBK，带完整注释）
│   └─ GradeSystemLite-slim.c 精简版（只压注释与空行，代码一字未改）
├─ data-lite\                 4 个 CSV（GBK 编码）
│   ├─ students.csv           40 名学生
│   ├─ courses.csv            6 门课程
│   ├─ scores.csv             720 条成绩（三次考试，含 9 条缺考）
│   └─ exams.csv              3 场考试的考期
├─ build.bat                  一键编译（自动选 MSVC 或 gcc）
└─ Makefile                   gcc 编译（内置 GBK 字符集参数）
```

> 预编译 exe 不入 git 仓库，见 **Releases** 下载包；GBK 保护由仓库顶层 `.gitattributes` 统一负责。

## 编译

双击 `build.bat`，或命令行：

```bat
build.bat          :: 产出 bin\GradeSystemLite.exe
build.bat slim     :: 产出 bin\GradeSystemLite-slim.exe
```

gcc / make 亦可：`make`、`make slim`（Makefile 已内置 GBK 字符集参数）。

脚本优先使用 MSVC（Visual Studio 2019+ 或 Build Tools），找不到时自动改用 gcc（MinGW-w64）。

**编码是头等大事——源文件是 GBK：**

1. **MSVC 不要加 `/utf-8`。** 加了会让每个中文字符串在编译期变成乱码。手动编译：

   ```bat
   cl /nologo /W3 /O2 /MT /Fobuild\lite\ src\GradeSystemLite.c /Fe:bin\GradeSystemLite.exe /link /SUBSYSTEM:CONSOLE
   ```

2. **gcc 必须带字符集参数**，否则 GBK 汉字的第二字节可能是 `0x5C`（反斜杠），会破坏字符串字面量：

   ```bat
   gcc -O2 -finput-charset=GBK -fexec-charset=GBK -o bin\GradeSystemLite.exe src\GradeSystemLite.c -lm
   ```

## 数据：为什么是 GBK，怎么换自己的数据

程序全程按 GBK 处理文本。GBK 里一个汉字占 2 字节、屏幕上正好占 2 列，所以**字节数 = 显示宽度**，直接 `strlen()` 就能算宽度补空格，表格用 ASCII 的 `+ - |` 画边框——这是本版中文对齐的全部原理，不需要任何宽字符 API。

- **换成自己的数据**：用记事本打开 CSV，另存为时编码选 **ANSI**（即 GBK），放回 `data-lite\`。
- 成绩存的是**课号**（`C01`），不是课名——改课程名不需要迁移任何成绩记录。
- 加载时的防御：空分数按缺考处理（不是 0 分）、空姓名/非法考试号的整行丢弃、字段按目标长度截断。

关键基准数字（原始数据，可用于核对）：

```
开学考 66.84 分 及格率 71.6%  ·  期中考 71.74 分 86.6%  ·  期末考 76.67 分 89.0%
参评 236 / 239 / 236 条，缺考 9 条，不及格 67 / 32 / 26 人次
```

## 语法范围（答辩用）

| 用到的 | 对应章节 | 在程序里干什么 |
|---|---|---|
| `int` / `double` / `char[]` | 第 2、3 章 | 分数、学分、学号姓名 |
| `if-else` / `switch` / `for` / `while` | 第 4、5 章 | 菜单用 `switch`，遍历用 `for` |
| 一维/二维数组 | 第 6 章 | `stu[]`、`sc[]`、趋势图 `grid[12][4]` |
| 字符串函数 | 第 6 章 | `strcmp` / `strcpy` / `strcat` / `strlen` / `strstr` |
| 函数、数组作参数 | 第 7 章 | `void print_left(char s[], int w)` |
| 结构体、结构体整体返回 | 第 9 章 | `struct stat calc_stat(...)`，不用指针输出参数 |
| 文件读写 | 第 10 章 | `fopen` / `fgets` / `fprintf` / `fclose` |
| `sqrt` / `fabs` | 第 3 章 | 标准差、最小二乘残差 |

刻意没用：指针变量、`malloc`/`free`、函数指针 `qsort`（手写冒泡/选择排序）、变参宏、位运算、WinAPI、socket——全部超纲，用固定全局数组和数组传参替代。

## 精简版 GradeSystemLite-slim.c

同一份代码只压注释与空行（约 2452 → 2272 行），**代码一字未改**。已验证：同一组按键喂两个 exe，屏幕输出逐字节相同。

## 常见问题

**运行起来中文全是乱码？**
依次查三件事：源文件必须存成 GBK（不是 UTF-8）；MSVC 编译不能加 `/utf-8`（gcc 要带 `-finput-charset=GBK -fexec-charset=GBK`）；`data-lite\` 里的 CSV 必须是 ANSI/GBK。另外确认控制台是 `chcp 936`。

**提示读不到 data-lite/students.csv？**
工作目录不对。`cd` 到本目录再运行；Release 包里的 exe 已与 `data-lite\` 并排，解压后双击即可。

**GitHub 网页上看源码是乱码？**
正常——GBK 文件在 GitHub 的 UTF-8 预览里就是乱码。克隆到本地用记事本/VS Code（选 GBK 编码）打开即可。`.gitattributes` 已禁止 Git 对这些文件做换行规范化，字节原样保留。面向国际读者请改用英文版仓库。

**能在 Linux / macOS 上跑吗？**
不建议。程序按 GBK 输出，非中文 Windows 控制台会乱码。跨平台请使用英文版 `GradeSystemLite`（纯 ASCII，Windows/Linux/macOS 通用）。

## 本打包的验证记录

- 源码与数据以小组项目 v1.1 原版源码为底本，**仅版本横幅由 v1.1 改为 v0.0.1**，其余逐字节一致（SHA-256 核对）。
- 预编译 exe 为版本号更新后用 gcc 重新构建（`-finput-charset=GBK -fexec-charset=GBK`）；老师/学生双角色冒烟测试（成绩查询、AI 问答、数据总览、成绩排名、学生绑定与越权拦截）中文输出全部正常，横幅显示 v0.0.1。
- 完整版与精简版输出逐字节相同。