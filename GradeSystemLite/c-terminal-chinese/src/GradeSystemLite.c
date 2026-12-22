#define _CRT_SECURE_NO_WARNINGS

#include <stdio.h>
#include <string.h>
#include <math.h>

/* ---------------------------- 容量上限 ---------------------------- */
#define MAX_STUDENTS  500          /* 最多 500 名学生 */
#define MAX_COURSES    32          /* 最多 32 门课 */
#define MAX_EXAMS       3          /* 固定三次考试 */
#define MAX_SCORES  48000          /* 500 * 32 * 3 = 48000 条成绩的上限 */
#define MAX_LINE      512          /* 一行 CSV 的最大字节数 */
#define MAX_FIELD      64          /* 一个字段的最大字节数 */

#define ROLE_NONE      0           /* 还没有选择身份 */
#define ROLE_STUDENT   1           /* 学生：仅查询功能 */
#define ROLE_TEACHER   2           /* 老师：全部功能 */

/* 成绩状态：未录入 / 有分数 / 缺考；SCORE_INVALID 仅用于表示输入文本非法 */
#define SCORE_NONE     0
#define SCORE_VALUE    1
#define SCORE_ABSENT   2
#define SCORE_INVALID  3

#define DATA_DIR  "data-lite"      /* 数据目录：GBK 编码的 CSV */

#define GRIDW  38                  /* 趋势字符图总列宽：9 留白 + 4 列 * 7 */

/* ---------------------------- 数据结构 ---------------------------- */
struct student {
    char id[16];                   /* 学号 */
    char name[32];                 /* 姓名 */
    char sex[8];                   /* 性别 */
    char major[32];                /* 专业 */
    char cls[16];                  /* 班级 */
    int  year;                     /* 入学年份 */
};

struct course {
    char   id[8];                  /* 课号，如 C01 */
    char   name[32];               /* 课名，可以改 */
    double credit;                 /* 学分，可能带 0.5 */
    char   teacher[16];            /* 任课教师 */
};

/* 一条成绩：用"学号 + 课号 + 第几场"三元组定位
 * 注意存的是课号而不是课名 —— 所以改课名不会影响任何一条成绩 */
struct score {
    char   sid[16];                /* 学号 */
    char   cid[8];                 /* 课号 */
    int    exam;                   /* 0=开学考 1=期中考 2=期末考 */
    double sc;                     /* 分数；-1 表示缺考 */
};

struct score_parse_result {
    int state;                     /* SCORE_NONE / VALUE / ABSENT / INVALID */
    double value;                  /* 合法时为 0~100 或 -1 */
};

/* 一次统计的全部结果（结构体可以整体 return，不用指针） */
struct stat {
    int    cnt;                    /* 参评人数 */
    double avg;                    /* 平均分 */
    double max;                    /* 最高分 */
    double min;                    /* 最低分 */
    double median;                 /* 中位数 */
    double stddev;                 /* 标准差 */
    double passrate;               /* 及格率（百分数） */
    double excellentrate;          /* 优秀率（百分数） */
    int    fail;                   /* 不及格人数 */
    int    excellent;              /* 优秀人数 */
};

/* 一次直线拟合的结果： y = a + b * x ，x = 1/2/3 对应三次考试 */
struct fit {
    double a;
    double b;
    double r2;                     /* 判定系数，越接近 1 越像一条直线 */
    double rmse;                   /* 残差标准差 */
    int    n;                      /* 参与拟合的场次 */
    double y[MAX_EXAMS];           /* 各场实际值 */
    int    has[MAX_EXAMS];         /* 该场有没有成绩 */
};

/* ---------------------------- 全局数据 ---------------------------- */
struct student stu[MAX_STUDENTS];
int nstu = 0;

struct course crs[MAX_COURSES];
int ncrs = 0;

struct score sc[MAX_SCORES];
int nsc = 0;

char examname[MAX_EXAMS][16] = { "开学考", "期中考", "期末考" };
char examdate[MAX_EXAMS][16] = { "2026-09-05", "2026-10-24", "2026-11-28" };
char exammd[MAX_EXAMS][8]    = { "09-05", "10-24", "11-28" };

int curexam = 1;                   /* 当前查看的考试 0/1/2，默认期中考（同原项目） */
int dirty   = 0;                   /* 数据改过没有 */
int inputeof = 0;                  /* 输入是否已经结束（重定向/管道跑完时用） */
int inputlong = 0;                 /* 最近一次 read_line 是否丢弃了超长部分 */
int role = ROLE_NONE;              /* 当前身份：启动时在菜单最前面选择 */
int self_idx = -1;                 /* 学生身份绑定的本人下标；未绑定为 -1 */

/* 统计用的两块工作区，放全局而不是放栈上：
 * 一场考试的全校成绩最多 MAX_SCORES 条，一个 double 数组就是 384 KB。
 * 放在函数里，[2] 总览页和 [10] 导出页叠起来能吃掉 700 多 KB 栈，
 * Windows 默认栈只有 1 MB，很容易莫名其妙地崩。放全局就一点事没有。 */
double g_vals[MAX_SCORES];         /* 收集待统计的分数 */
double g_sort[MAX_SCORES];         /* calc_stat 里排序用的副本 */

/* ==========================================================================
 *  第一部分：小工具函数
 * ========================================================================== */

/* 半截的 GBK 汉字：缓冲只剩首字节、后续字节被截断时，把这个首字节也去掉，
 * 不让半个汉字留在字符串里。完整的双字节不动。 */
void fix_partial_gbk(char s[])
{
    int i = 0;
    unsigned char ch;
    while (s[i] != '\0') {
        ch = (unsigned char)s[i];
        if (ch >= 0x81 && ch <= 0xFE) {
            if (s[i + 1] == '\0') {
                s[i] = '\0';
                return;
            }
            i += 2;
        } else {
            i++;
        }
    }
}

/* 去掉文本首尾的空格和 Tab；中间的空格保留。只认 ASCII 空白，不会碰坏汉字 */
void trim_text(char s[])
{
    int i = 0, j = 0;
    while (s[i] == ' ' || s[i] == '\t') i++;
    while (s[i] != '\0') {
        s[j] = s[i];
        j++;
        i++;
    }
    s[j] = '\0';
    while (j > 0 && (s[j - 1] == ' ' || s[j - 1] == '\t')) {
        s[j - 1] = '\0';
        j--;
    }
}

/* 文本字段统一校验：拒绝空串、英文逗号、竖线、控制字符、半汉字和非法字节。
 * 中文全角标点（例如“，”）是合法的 GBK 双字节，仍然允许。
 * 逗号和竖线会被 CSV/导出表当成字段分隔符，所以普通文本里不能出现。 */
int text_is_valid(char s[])
{
    int i = 0;
    unsigned char ch, next;
    if (s[0] == '\0') return 0;
    while (s[i] != '\0') {
        ch = (unsigned char)s[i];
        if (ch < 32 || ch == 127 || ch == ',' || ch == '|') return 0;
        if (ch >= 0x80) {
            next = (unsigned char)s[i + 1];
            if (ch < 0x81 || ch > 0xFE) return 0;
            if (next < 0x40 || next == 0x7F || next > 0xFE) return 0;
            i += 2;
        } else {
            i++;
        }
    }
    return 1;
}

/* 日期必须是 YYYY-MM-DD，并且年月日真的存在（包括闰年二月 29 日） */
int date_is_valid(char s[])
{
    int i, year, month, day, maxday;
    int days[12] = { 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 };
    if ((int)strlen(s) != 10) return 0;
    if (s[4] != '-' || s[7] != '-') return 0;
    for (i = 0; i < 10; i++) {
        if (i == 4 || i == 7) continue;
        if (s[i] < '0' || s[i] > '9') return 0;
    }
    year  = (s[0] - '0') * 1000 + (s[1] - '0') * 100 + (s[2] - '0') * 10 + (s[3] - '0');
    month = (s[5] - '0') * 10 + (s[6] - '0');
    day   = (s[8] - '0') * 10 + (s[9] - '0');
    if (year < 1900 || year > 2999) return 0;
    if (month < 1 || month > 12) return 0;
    maxday = days[month - 1];
    if (month == 2 && ((year % 4 == 0 && year % 100 != 0) || year % 400 == 0))
        maxday = 29;
    if (day < 1 || day > maxday) return 0;
    return 1;
}

/* 读一行：去掉末尾的 \r \n，去掉首尾空格/Tab，记录是否超长并修掉截断的半汉字。
 * fgets 会把换行也读进来，这是最常见的坑。 */
void read_line(char s[], int size)
{
    int n, ch, extra;
    inputlong = 0;
    if (fgets(s, size, stdin) == NULL) {
        /* 输入已经结束（键盘 Ctrl+Z、或批处理/管道喂完数据）。
         * 打个标记让主循环知道：这不是"用户按了空回车" */
        s[0] = '\0';
        inputeof = 1;
        return;
    }
    n = (int)strlen(s);
    /* 关键：如果读到的最后一个字符不是换行，说明这一行可能比缓冲区还长。
     * 把剩余字符读掉，避免它们错位成下一项的输入。若多出来的只有换行或
     * 回车，则只是正好装满缓冲，不算超长；真有额外字符才标记 inputlong。 */
    if (n > 0 && s[n - 1] != '\n') {
        extra = 0;
        ch = getchar();
        while (ch != '\n' && ch != EOF) {
            if (ch != '\r') extra = 1;
            ch = getchar();
        }
        if (extra == 1) inputlong = 1;
    }
    while (n > 0 && (s[n - 1] == '\n' || s[n - 1] == '\r')) {
        s[n - 1] = '\0';
        n--;
    }
    fix_partial_gbk(s);
    trim_text(s);
}

/* 所有会写回 CSV 的文本字段统一走这里：EOF 返回 0；空值和非法文本重输。
 * allow_empty 为 1 表示该字段可留空（性别/专业/班级/任课教师/课号等）。 */
int input_text(char prompt[], char s[], int size, int allow_empty)
{
    while (1) {
        printf("%s", prompt);
        read_line(s, size);
        if (inputeof == 1) return 0;
        if (inputlong == 1) {
            printf("  × 输入过长，请重新输入。\n");
            continue;
        }
        if (s[0] == '\0') {
            if (allow_empty == 1) return 1;
            printf("  × 内容不能为空，请重新输入。\n");
            continue;
        }
        if (text_is_valid(s) == 0) {
            printf("  × 内容不能包含英文逗号、竖线或控制字符，且必须是完整的 GBK 文本，请重新输入。\n");
            continue;
        }
        return 1;
    }
}

/* 字符串转整数：不用 atoi，自己按位累加，顺便理解"字符 '7' 减 '0' 得 7" */
int to_int(char s[])
{
    int i = 0, n = 0, sign = 1;
    while (s[i] == ' ' || s[i] == '\t') i++;
    if (s[i] == '-') { sign = -1; i++; }
    while (s[i] >= '0' && s[i] <= '9') {
        n = n * 10 + (s[i] - '0');
        i++;
    }
    return sign * n;
}

/* 字符串转小数：整数部分累加，小数部分逐位除以 10、100、1000… */
double to_double(char s[])
{
    int i = 0, sign = 1;
    double zheng = 0, xiao = 0, wei = 1;
    while (s[i] == ' ' || s[i] == '\t') i++;
    if (s[i] == '-') { sign = -1; i++; }
    while (s[i] >= '0' && s[i] <= '9') {
        zheng = zheng * 10 + (s[i] - '0');
        i++;
    }
    if (s[i] == '.') {
        i++;
        while (s[i] >= '0' && s[i] <= '9') {
            xiao = xiao * 10 + (s[i] - '0');
            wei = wei * 10;
            i++;
        }
    }
    return sign * (zheng + xiao / wei);
}

/* 判断一个字符串是不是合法数字：允许正负号、小数点，其他字符一律不算
 * 录入分数前必须先过这一关。少了它，手误打一个字母进去，
 * "xyz" 会被 to_double 算成 0 分，安安静静地存进成绩表 —— 比不录入还糟 */
int is_number(char s[])
{
    int i = 0, dot = 0, digit = 0;
    while (s[i] == ' ' || s[i] == '\t') i++;
    if (s[i] == '-' || s[i] == '+') i++;
    while (s[i] != '\0') {
        if (s[i] >= '0' && s[i] <= '9') {
            digit = 1;
            i++;
        } else if (s[i] == '.' && dot == 0) {
            dot = 1;
            i++;
        } else {
            return 0;
        }
    }
    return digit;
}

/* 菜单/身份编号的严格整数解析：只接受纯十进制数字，且必须在 [lo, hi] 内。
 * 空串、正负号、小数点、字母、超出范围和会溢出的长数字都返回 -1。 */
int parse_choice_int(char s[], int lo, int hi)
{
    int i = 0, n = 0;
    if (s[0] == '\0') return -1;
    while (s[i] != '\0') {
        if (s[i] < '0' || s[i] > '9') return -1;
        n = n * 10 + (s[i] - '0');
        if (n > hi) return -1;            /* hi 不超过 500，先判上限不会溢出 */
        i++;
    }
    if (n < lo) return -1;
    return n;
}

/* 入学年份：只接受 0（未填）或 1900-2100 的四位十进制数字；空串由调用处决定 */
int parse_year(char s[])
{
    int i = 0, n = 0;
    if (s[0] == '\0') return -1;
    while (s[i] != '\0') {
        if (s[i] < '0' || s[i] > '9') return -1;
        n = n * 10 + (s[i] - '0');
        i++;
        if (i > 4) return -1;
    }
    if (n != 0 && (n < 1900 || n > 2100)) return -1;
    return n;
}

/* 读取入学年份：空回车保留 *year，输入 0 表示未填；EOF 返回 0。 */
int input_student_year(int *year)
{
    char buf[32];
    int y;

    while (1) {
        printf("  入学年份 [当前：%d；直接回车保留，0 表示未填] > ", *year);
        read_line(buf, sizeof(buf));
        if (inputeof) return 0;
        if (inputlong) {
            printf("  × 输入过长，请重新输入。\n");
            continue;
        }
        if (buf[0] == '\0') return 1;
        y = parse_year(buf);
        if (y < 0) {
            printf("  × 入学年份应为 1900-2100 的四位数字，或输入 0 表示未填，请重新输入。\n");
            continue;
        }
        *year = y;
        return 1;
    }
}

/* 成绩文本的唯一解析入口：只接受 0~100 的十进制数或 -1（缺考），最多保留一位小数。
 * 空串是 SCORE_NONE（未录入）；负号只允许 -1，不能把 -5 或 101 悄悄夹成合法值。
 * 返回值连同数值一起给出，录入、批量录入和 CSV 加载都走这一套规则。 */
struct score_parse_result parse_score(char s[])
{
    struct score_parse_result r;
    int i = 0, neg = 0, intdigits = 0, intpart = 0;
    int fracn = 0, frac1 = 0, frac2 = 0, fracnonzero = 0;
    int tenths;

    r.state = SCORE_INVALID;
    r.value = 0;
    while (s[i] == ' ' || s[i] == '\t') i++;
    if (s[i] == '\0') {
        r.state = SCORE_NONE;
        return r;
    }
    if (s[i] == '-') { neg = 1; i++; }
    while (s[i] >= '0' && s[i] <= '9') {
        intdigits++;
        intpart = intpart * 10 + (s[i] - '0');
        if (intpart > 100) return r;
        i++;
    }
    if (s[i] == '.') {
        i++;
        while (s[i] >= '0' && s[i] <= '9') {
            fracn++;
            if (fracn == 1) frac1 = s[i] - '0';
            if (fracn == 2) frac2 = s[i] - '0';
            if (s[i] != '0') fracnonzero = 1;
            i++;
        }
    }
    if (intdigits == 0 && fracn == 0) return r;
    while (s[i] == ' ' || s[i] == '\t') i++;
    if (s[i] != '\0') return r;
    if (neg == 1) {
        if (intpart == 1 && fracnonzero == 0) {
            r.state = SCORE_ABSENT;
            r.value = -1;
            return r;
        }
        return r;
    }
    /* 100.001 之类的原始值已经超过 100，先拒绝，不能靠四舍五入蒙混过关 */
    if (intpart == 100 && fracnonzero == 1) return r;
    tenths = intpart * 10 + frac1;
    if (frac2 >= 5) tenths++;
    r.state = SCORE_VALUE;
    r.value = tenths / 10.0;
    return r;
}

/* 安全地拷一个字段：最多写 size-1 个字节，末位一定补 '\0'
 * CSV 是老师用 Excel 也能改的文件，某一格敲长了很常见，
 * 直接 strcpy 到 id[16] 就会把后面的字段冲掉 */
void copy_field(char dst[], int size, char src[])
{
    int i = 0;
    while (src[i] != '\0' && i < size - 1) {
        dst[i] = src[i];
        i++;
    }
    dst[i] = '\0';
}

/* 修改资料用：直接回车保留原值；可清空字段输入 - 清空；EOF 返回 0。 */
int edit_student_text(char label[], char dst[], int size, int allow_clear)
{
    char prompt[192], buf[64];

    if (allow_clear)
        sprintf(prompt, "  %s [当前：%s；直接回车保留，输入 - 清空] > ",
                label, dst[0] ? dst : "（空）");
    else
        sprintf(prompt, "  %s [当前：%s；直接回车保留] > ", label, dst);
    if (input_text(prompt, buf, size, 1) == 0) return 0;
    if (buf[0] == '\0') return 1;
    if (allow_clear && strcmp(buf, "-") == 0) buf[0] = '\0';
    copy_field(dst, size, buf);
    return 1;
}

/* 左对齐输出到固定宽度（按字节补空格；GBK 下字节数就是列宽） */
void print_left(char s[], int w)
{
    int len = (int)strlen(s), i;
    printf("%s", s);
    for (i = len; i < w; i++) printf(" ");
}

/* 右对齐输出到固定宽度（数字用这个） */
void print_right(char s[], int w)
{
    int len = (int)strlen(s), i;
    for (i = len; i < w; i++) printf(" ");
    printf("%s", s);
}

/* 把一段字摆到 line 的第 start 列上（line 要先填满空格）
 * 只给趋势图那种"按坐标画"的地方用：GBK 下 strlen 就是列数，
 * 所以 start + strlen(文字) 正好是它占到的最后一列 */
void put_at(char line[], int start, char text[])
{
    int i;
    for (i = 0; text[i] != '\0'; i++) line[start + i] = text[i];
}

/* 画表格横线：w 是每列宽度，l/mid/r 是左角、交叉点、右角 */
void border(int w[], int n, char l[], char mid[], char r[])
{
    int i, k;
    printf("  %s", l);
    for (i = 0; i < n; i++) {
        for (k = 0; k < w[i] + 2; k++) printf("-");
        if (i < n - 1) printf("%s", mid);
    }
    printf("%s\n", r);
}

/* 画一行：cells 是每格文字，align 里 1 表示右对齐 */
void row(char *cells[], int w[], int align[], int n)
{
    int i;
    printf("  |");
    for (i = 0; i < n; i++) {
        printf(" ");
        if (align[i] == 1) print_right(cells[i], w[i]);
        else               print_left(cells[i], w[i]);
        printf(" |");
    }
    printf("\n");
}

/* 等一行回车，别让信息一闪而过 */
void wait_enter(void)
{
    char s[8];
    printf("\n  按回车继续…");
    read_line(s, sizeof(s));
}

/* 页头：每个页面顶上那几行，统一风格 */
void header(char title[])
{
    printf("\n");
    printf("  ==============================================================\n");
    printf("   %s        当前考试：%s（%s）\n", title, examname[curexam], examdate[curexam]);
    printf("   学生 %d 人 · 课程 %d 门 · 成绩 %d 条\n", nstu, ncrs, nsc);
    printf("  ==============================================================\n");
}

/* 分数 -> 等级文字 */
void grade_text(double s, char out[])
{
    if (s >= 90)      strcpy(out, "优秀");
    else if (s >= 80) strcpy(out, "良好");
    else if (s >= 70) strcpy(out, "中等");
    else if (s >= 60) strcpy(out, "及格");
    else              strcpy(out, "不及格");
}

/* 分数 -> 绩点（4.0 制，和原项目一套换算表） */
double score_to_gp(double s)
{
    if (s >= 90) return 4.0;
    if (s >= 85) return 3.7;
    if (s >= 82) return 3.3;
    if (s >= 78) return 3.0;
    if (s >= 75) return 2.7;
    if (s >= 72) return 2.3;
    if (s >= 68) return 2.0;
    if (s >= 64) return 1.5;
    if (s >= 60) return 1.0;
    return 0.0;
}

/* ==========================================================================
 *  第二部分：CSV 读写
 * ========================================================================== */

/* 把一行 "a,b,c" 切成 f[0]=a f[1]=b f[2]=c，返回字段个数
 * 手写分割：遇到逗号就把当前位置改成字符串结束符 '\0' */
int split_line(char line[], char f[][MAX_FIELD], int maxf)
{
    int i = 0, k = 0, j = 0;
    f[0][0] = '\0';
    while (line[i] != '\0' && line[i] != '\r' && line[i] != '\n') {
        if (line[i] == ',') {
            f[k][j] = '\0';
            k++;
            j = 0;
            if (k >= maxf) return maxf;
        } else {
            if (j < MAX_FIELD - 1) {
                f[k][j] = line[i];
                j++;
            }
        }
        i++;
    }
    f[k][j] = '\0';
    return k + 1;
}

/* 读学生表：id,name,sex,major,class,year */
void load_students(char dir[])
{
    char path[128], line[MAX_LINE], f[8][MAX_FIELD];
    FILE *fp;

    sprintf(path, "%s/students.csv", dir);
    fp = fopen(path, "r");
    if (fp == NULL) return;

    fgets(line, MAX_LINE, fp);          /* 第一行是表头，读过就丢 */
    nstu = 0;
    while (fgets(line, MAX_LINE, fp) != NULL && nstu < MAX_STUDENTS) {
        if (split_line(line, f, 8) < 6) continue;
        /* 学号或姓名为空的行整行丢掉：
         * 空姓名尤其危险 —— [11] AI 页用 strstr(问句, 姓名) 认人，
         * strstr(x, "") 恒成立，一个空姓名的学生会把每个问题都抢走 */
        if (f[0][0] == '\0' || f[1][0] == '\0') continue;
        copy_field(stu[nstu].id, sizeof(stu[nstu].id), f[0]);
        copy_field(stu[nstu].name, sizeof(stu[nstu].name), f[1]);
        copy_field(stu[nstu].sex, sizeof(stu[nstu].sex), f[2]);
        copy_field(stu[nstu].major, sizeof(stu[nstu].major), f[3]);
        copy_field(stu[nstu].cls, sizeof(stu[nstu].cls), f[4]);
        if (is_number(f[5]) == 0) stu[nstu].year = 0;
        else                      stu[nstu].year = to_int(f[5]);
        nstu++;
    }
    fclose(fp);
}

/* 读课程表：id,name,credit,teacher */
void load_courses(char dir[])
{
    char path[128], line[MAX_LINE], f[8][MAX_FIELD];
    FILE *fp;

    sprintf(path, "%s/courses.csv", dir);
    fp = fopen(path, "r");
    if (fp == NULL) return;

    fgets(line, MAX_LINE, fp);
    ncrs = 0;
    while (fgets(line, MAX_LINE, fp) != NULL && ncrs < MAX_COURSES) {
        if (split_line(line, f, 8) < 4) continue;
        if (f[0][0] == '\0' || f[1][0] == '\0') continue;
        copy_field(crs[ncrs].id, sizeof(crs[ncrs].id), f[0]);
        copy_field(crs[ncrs].name, sizeof(crs[ncrs].name), f[1]);
        if (is_number(f[2]) == 0) crs[ncrs].credit = 0;
        else                      crs[ncrs].credit = to_double(f[2]);
        copy_field(crs[ncrs].teacher, sizeof(crs[ncrs].teacher), f[3]);
        ncrs++;
    }
    fclose(fp);
}

/* 读成绩表：student_id,course_id,exam,score */
void load_scores(char dir[])
{
    char path[128], line[MAX_LINE], f[8][MAX_FIELD];
    FILE *fp;
    int e, lineno = 1;
    struct score_parse_result pr;

    sprintf(path, "%s/scores.csv", dir);
    fp = fopen(path, "r");
    if (fp == NULL) return;

    fgets(line, MAX_LINE, fp);
    nsc = 0;
    while (fgets(line, MAX_LINE, fp) != NULL && nsc < MAX_SCORES) {
        lineno++;
        if (split_line(line, f, 8) < 4) continue;
        if (f[0][0] == '\0' || f[1][0] == '\0') continue;
        /* 场次必须落在 0/1/2。以前不校验，一行 exam=7 的记录会让
         * [14] 课程管理的 cnt[exam]++ 直接写到数组外面去 */
        if (is_number(f[2]) == 0) continue;
        e = to_int(f[2]);
        if (e < 0 || e >= MAX_EXAMS) continue;
        /* 分数留空 = 未录入（没有成绩记录）；-1 = 缺考；0~100 = 有分数。
         * 非法文本明确警告并跳过，不能把 101 或 -5 之类悄悄夹成其他分数 */
        pr = parse_score(f[3]);
        if (pr.state == SCORE_NONE) continue;
        if (pr.state == SCORE_INVALID) {
            printf("  × scores.csv 第 %d 行分数非法，已跳过：%s\n", lineno, f[3]);
            continue;
        }
        copy_field(sc[nsc].sid, sizeof(sc[nsc].sid), f[0]);
        copy_field(sc[nsc].cid, sizeof(sc[nsc].cid), f[1]);
        sc[nsc].exam = e;
        sc[nsc].sc   = pr.value;
        nsc++;
    }
    fclose(fp);
}

/* 读考试表：exam_id,name,exam_date —— 老师可以直接用 Excel 改考期 */
void load_exams(char dir[])
{
    char path[128], line[MAX_LINE], f[8][MAX_FIELD];
    FILE *fp;
    int e;

    sprintf(path, "%s/exams.csv", dir);
    fp = fopen(path, "r");
    if (fp == NULL) return;

    fgets(line, MAX_LINE, fp);
    while (fgets(line, MAX_LINE, fp) != NULL) {
        if (split_line(line, f, 8) < 3) continue;
        if (is_number(f[0]) == 0) continue;
        e = to_int(f[0]);
        if (e < 0 || e >= MAX_EXAMS) continue;
        /* 名字或日期空了就别覆盖：一旦 examname[e] 变成空串，
         * exam_in_question 里的 strstr(问句, "") 会恒成立，全部认成第一场 */
        if (f[1][0] == '\0' || f[2][0] == '\0') continue;
        if (date_is_valid(f[2]) == 0) continue;
        copy_field(examname[e], sizeof(examname[e]), f[1]);
        copy_field(examdate[e], sizeof(examdate[e]), f[2]);
        /* 顺手把 "2026-10-24" 里的 "10-24" 抠出来，表格列太窄放不下年份 */
        if (strlen(f[2]) >= 10) {
            exammd[e][0] = f[2][5];
            exammd[e][1] = f[2][6];
            exammd[e][2] = f[2][7];
            exammd[e][3] = f[2][8];
            exammd[e][4] = f[2][9];
            exammd[e][5] = '\0';
        }
    }
    fclose(fp);
}

void save_students(char dir[])
{
    char path[128];
    FILE *fp;
    int i;

    sprintf(path, "%s/students.csv", dir);
    fp = fopen(path, "w");
    if (fp == NULL) {
        printf("  × 无法写入 %s\n", path);
        return;
    }
    fprintf(fp, "id,name,sex,major,class,year\n");
    for (i = 0; i < nstu; i++)
        fprintf(fp, "%s,%s,%s,%s,%s,%d\n",
                stu[i].id, stu[i].name, stu[i].sex,
                stu[i].major, stu[i].cls, stu[i].year);
    fclose(fp);
}

void save_courses(char dir[])
{
    char path[128];
    FILE *fp;
    int i;

    sprintf(path, "%s/courses.csv", dir);
    fp = fopen(path, "w");
    if (fp == NULL) return;
    fprintf(fp, "id,name,credit,teacher\n");
    for (i = 0; i < ncrs; i++)
        fprintf(fp, "%s,%s,%.1f,%s\n", crs[i].id, crs[i].name,
                crs[i].credit, crs[i].teacher);
    fclose(fp);
}

void save_scores(char dir[])
{
    char path[128];
    FILE *fp;
    int i;

    sprintf(path, "%s/scores.csv", dir);
    fp = fopen(path, "w");
    if (fp == NULL) return;
    fprintf(fp, "student_id,course_id,exam,score\n");
    for (i = 0; i < nsc; i++)
        fprintf(fp, "%s,%s,%d,%.1f\n", sc[i].sid, sc[i].cid,
                sc[i].exam, sc[i].sc);
    fclose(fp);
}

void save_all(char dir[])
{
    save_students(dir);
    save_courses(dir);
    save_scores(dir);
}

/* ==========================================================================
 *  第三部分：查找与取分
 * ========================================================================== */

/* 找学生：先按学号精确，再按姓名精确，最后按姓名包含（只打一个字也能找） */
int find_student(char key[])
{
    int i;
    if (key[0] == '\0') return -1;
    for (i = 0; i < nstu; i++)
        if (strcmp(stu[i].id, key) == 0) return i;
    for (i = 0; i < nstu; i++)
        if (strcmp(stu[i].name, key) == 0) return i;
    for (i = 0; i < nstu; i++)
        if (strstr(stu[i].name, key) != NULL) return i;
    return -1;
}

/* 只按学号精确查重：学号是唯一标识，不能用姓名或姓名片段代替 */
int find_student_by_id(char key[])
{
    int i;
    if (key[0] == '\0') return -1;
    for (i = 0; i < nstu; i++)
        if (strcmp(stu[i].id, key) == 0) return i;
    return -1;
}

/* 找课程：课号 -> 课名 -> 课名包含 */
int find_course(char key[])
{
    int i;
    if (key[0] == '\0') return -1;
    for (i = 0; i < ncrs; i++)
        if (strcmp(crs[i].id, key) == 0) return i;
    for (i = 0; i < ncrs; i++)
        if (strcmp(crs[i].name, key) == 0) return i;
    for (i = 0; i < ncrs; i++)
        if (strstr(crs[i].name, key) != NULL) return i;
    return -1;
}

/* 取分：找到返回分数，找不到返回 -1 */
double get_score(char sid[], char cid[], int exam)
{
    int i;
    for (i = 0; i < nsc; i++)
        if (sc[i].exam == exam &&
            strcmp(sc[i].sid, sid) == 0 &&
            strcmp(sc[i].cid, cid) == 0)
            return sc[i].sc;
    return -1;
}

/* 统一成绩状态：有有效分数 / 缺考 / 无记录（未录入）。
 * get_score 对缺考和未录入都返回 -1，展示时不能只靠它判断。 */
int score_state(char sid[], char cid[], int exam)
{
    int i;
    for (i = 0; i < nsc; i++)
        if (sc[i].exam == exam &&
            strcmp(sc[i].sid, sid) == 0 &&
            strcmp(sc[i].cid, cid) == 0)
            return sc[i].sc >= 0 ? SCORE_VALUE : SCORE_ABSENT;
    return SCORE_NONE;
}

/* 给表格和报告用的文本：分数保留一位小数，缺考/未录入用中文，不再都写 "-" */
void score_state_text(char sid[], char cid[], int exam, char out[])
{
    int st = score_state(sid, cid, exam);
    if (st == SCORE_ABSENT)      strcpy(out, "缺考");
    else if (st == SCORE_NONE)   strcpy(out, "未录入");
    else                         sprintf(out, "%.1f", get_score(sid, cid, exam));
}

/* 展示用的三类计数：某个学生、某门课、某整场里处于指定状态的格子数 */
int count_student_state(int sidx, int exam, int state)
{
    int i, n = 0;
    for (i = 0; i < ncrs; i++)
        if (score_state(stu[sidx].id, crs[i].id, exam) == state) n++;
    return n;
}

int count_course_state(int cidx, int exam, int state)
{
    int i, n = 0;
    for (i = 0; i < nstu; i++)
        if (score_state(stu[i].id, crs[cidx].id, exam) == state) n++;
    return n;
}

int count_exam_state(int exam, int state)
{
    int i, j, n = 0;
    for (i = 0; i < nstu; i++)
        for (j = 0; j < ncrs; j++)
            if (score_state(stu[i].id, crs[j].id, exam) == state) n++;
    return n;
}

/* 兼容旧调用：只要不是"无记录"就算有记录（缺考也算有记录） */
int score_recorded(char sid[], char cid[], int exam)
{
    return score_state(sid, cid, exam) != SCORE_NONE;
}

/* 该生在某一场的有效成绩条数，用来判断"参没参加这一场" */
int count_valid(char sid[], int exam)
{
    int i, n = 0;
    for (i = 0; i < nsc; i++)
        if (sc[i].exam == exam && strcmp(sc[i].sid, sid) == 0 && sc[i].sc >= 0)
            n++;
    return n;
}

/* 是否具备排名资格：当前考试的所有课程都要有有效分数（0 分也是有效分数）。
 * 只要有一门缺考或未录入，就不是完整成绩，不参加排名；和 count_valid==0 的“无有效成绩”分开。 */
int rank_ready(char sid[], int exam)
{
    int i;
    if (ncrs <= 0) return 0;
    for (i = 0; i < ncrs; i++)
        if (score_state(sid, crs[i].id, exam) != SCORE_VALUE) return 0;
    return 1;
}

/* 写成绩：有记录就改，没记录就追加。分数 -1 表示缺考。
 * 成功返回 1；成绩表已满、没有旧记录可改时返回 0（不再悄悄假装写成功） */
int set_score(char sid[], char cid[], int exam, double value)
{
    int i;
    for (i = 0; i < nsc; i++) {
        if (sc[i].exam == exam &&
            strcmp(sc[i].sid, sid) == 0 &&
            strcmp(sc[i].cid, cid) == 0) {
            sc[i].sc = value;
            dirty = 1;
            return 1;
        }
    }
    if (nsc >= MAX_SCORES) return 0;
    strcpy(sc[nsc].sid, sid);
    strcpy(sc[nsc].cid, cid);
    sc[nsc].exam = exam;
    sc[nsc].sc   = value;
    nsc++;
    dirty = 1;
    return 1;
}

/* ==========================================================================
 *  第四部分：统计、加权、排名、拟合
 * ========================================================================== */

/* 统计一组分数的全部指标。中位数要排序 —— 手写冒泡，不用 qsort
 * （qsort 要传函数指针，那是指针进阶的内容） */
struct stat calc_stat(double v[], int n)
{
    struct stat st;
    double sum = 0, sq = 0, tmp;
    int i, j;

    st.cnt = 0;
    st.avg = 0; st.max = 0; st.min = 0; st.median = 0;
    st.stddev = 0; st.passrate = 0; st.excellentrate = 0;
    st.fail = 0; st.excellent = 0;
    if (n <= 0) return st;
    /* 原来这里写的是 double t[MAX_STUDENTS]，只有 500 个格子；
     * 而统计"一整场全校成绩"时 n 可以到几千条，一越界就踩坏栈。
     * 改用全局工作区，容量和 MAX_SCORES 对齐 */
    if (n > MAX_SCORES) n = MAX_SCORES;

    for (i = 0; i < n; i++) {
        g_sort[i] = v[i];
        sum = sum + v[i];
    }
    for (i = 0; i < n - 1; i++)
        for (j = i + 1; j < n; j++)
            if (g_sort[j] < g_sort[i]) {
                tmp = g_sort[i];
                g_sort[i] = g_sort[j];
                g_sort[j] = tmp;
            }

    st.cnt = n;
    st.avg = sum / n;
    st.min = g_sort[0];
    st.max = g_sort[n - 1];
    if (n % 2 == 1) st.median = g_sort[n / 2];
    else            st.median = (g_sort[n / 2 - 1] + g_sort[n / 2]) / 2.0;

    for (i = 0; i < n; i++) {
        sq = sq + (v[i] - st.avg) * (v[i] - st.avg);
        if (v[i] < 60)  st.fail++;
        if (v[i] >= 90) st.excellent++;
    }
    st.stddev = sqrt(sq / n);
    st.passrate = (n - st.fail) * 100.0 / n;
    st.excellentrate = st.excellent * 100.0 / n;
    return st;
}

/* 某门课在某一场的统计 */
struct stat stat_course(int cidx, int exam)
{
    double v[MAX_STUDENTS];
    int i, n = 0;
    for (i = 0; i < nsc; i++)
        if (sc[i].exam == exam &&
            strcmp(sc[i].cid, crs[cidx].id) == 0 &&
            sc[i].sc >= 0) {
            /* 万一 CSV 里同一人同一科重复录了两行，别把 v[] 写出去 */
            if (n < MAX_STUDENTS) v[n++] = sc[i].sc;
        }
    return calc_stat(v, n);
}

/* 某一场考试全体学生的统计 */
struct stat stat_exam(int exam)
{
    int i, n = 0;
    for (i = 0; i < nsc; i++)
        if (sc[i].exam == exam && sc[i].sc >= 0)
            g_vals[n++] = sc[i].sc;
    return calc_stat(g_vals, n);
}

/* 学分加权均分：Σ(分数 × 学分) / Σ学分，缺考科目不计入 */
double weighted(char sid[], int exam)
{
    double sum = 0, cr = 0, s;
    int i;
    for (i = 0; i < ncrs; i++) {
        s = get_score(sid, crs[i].id, exam);
        if (s < 0) continue;
        sum = sum + s * crs[i].credit;
        cr = cr + crs[i].credit;
    }
    if (cr <= 0) return 0;
    return sum / cr;
}

/* GPA：按指定考试，用学分加权 */
double gpa(char sid[], int exam)
{
    double sum = 0, cr = 0, s;
    int i;
    for (i = 0; i < ncrs; i++) {
        s = get_score(sid, crs[i].id, exam);
        if (s < 0) continue;
        sum = sum + score_to_gp(s) * crs[i].credit;
        cr = cr + crs[i].credit;
    }
    if (cr <= 0) return 0;
    return sum / cr;
}

/* 已获学分：及格才拿到学分 */
double credit_earned(char sid[], int exam)
{
    double cr = 0, s;
    int i;
    for (i = 0; i < ncrs; i++) {
        s = get_score(sid, crs[i].id, exam);
        if (s >= 60) cr = cr + crs[i].credit;
    }
    return cr;
}

/* 总学分 */
double credit_total(void)
{
    double cr = 0;
    int i;
    for (i = 0; i < ncrs; i++) cr = cr + crs[i].credit;
    return cr;
}

/* 排名：只有当前考试所有课程都有有效成绩的学生才参与排名。
 * order[] 先放有排名资格的学生（加权均分从高到低），再放未排名学生；
 * rankv[] 对参与排名者为名次（同分同名次、下一名跳号），未排名者记 0。
 * 返回参与排名的人数。 */
int build_rank(int order[], int rankv[], int exam)
{
    double key[MAX_STUDENTS];
    int i, j, t, nok = 0;

    for (i = 0; i < nstu; i++) {
        order[i] = i;
        rankv[i] = 0;
        if (rank_ready(stu[i].id, exam)) {
            key[i] = weighted(stu[i].id, exam);
            nok++;
        } else {
            key[i] = -1.0;
        }
    }
    for (i = 0; i < nstu - 1; i++)
        for (j = i + 1; j < nstu; j++)
            if (key[order[j]] > key[order[i]]) {
                t = order[i];
                order[i] = order[j];
                order[j] = t;
            }
    for (i = 0; i < nok; i++) {
        if (i > 0 && fabs(key[order[i]] - key[order[i - 1]]) < 0.000001)
            rankv[order[i]] = rankv[order[i - 1]];
        else
            rankv[order[i]] = i + 1;
    }
    return nok;
}

/* 班内排名：不能复用年级名次，要在同班同学里重新数一遍。
 * 分母仍是同班总人数；但只有具备排名资格的同班同学才参与比较，未排名者排在最后（r=total=0）。 */
void rank_in_class(int sidx, int exam, int r[], int total[])
{
    double my;
    int i, cnt = 0, better = 1;
    r[0] = 0; total[0] = 0;
    if (!rank_ready(stu[sidx].id, exam)) return;
    my = weighted(stu[sidx].id, exam);
    for (i = 0; i < nstu; i++) {
        if (strcmp(stu[i].cls, stu[sidx].cls) != 0) continue;
        cnt++;
        if (rank_ready(stu[i].id, exam) &&
            weighted(stu[i].id, exam) > my + 0.000001) better++;
    }
    r[0] = better;
    total[0] = cnt;
}

/* 最小二乘直线拟合 y = a + b*x（x 取 1/2/3）
 * 公式： b = (Σxy - Σx·Σy/n) / (Σxx - Σx·Σx/n)， a = y平均 - b·x平均
 * 用直线而不用曲线的理由：只有 3 个点，二次曲线必然三点全过（R2=1），
 * 看起来完美却没有预测力，那就是过拟合 */
struct fit fit_line(double y[], int has[], int n)
{
    struct fit f;
    double sx = 0, sy = 0, sxx = 0, sxy = 0, sse = 0, sst = 0;
    double mean, den, pred, e;
    int i, cnt = 0;

    f.n = 0; f.a = 0; f.b = 0; f.r2 = 0; f.rmse = 0;
    for (i = 0; i < MAX_EXAMS; i++) {
        f.y[i] = 0;
        f.has[i] = 0;
    }
    for (i = 0; i < n && i < MAX_EXAMS; i++) {
        f.y[i] = y[i];
        f.has[i] = has[i];
        if (has[i] == 0) continue;
        cnt++;
        sx  = sx + (i + 1);
        sy  = sy + y[i];
        sxx = sxx + (double)(i + 1) * (i + 1);
        sxy = sxy + (double)(i + 1) * y[i];
    }
    f.n = cnt;
    if (cnt == 0) return f;

    mean = sy / cnt;
    if (cnt == 1) {
        f.a = mean;
        f.b = 0;
        return f;
    }
    den = sxx - sx * sx / cnt;
    if (den > 0.000000000001) f.b = (sxy - sx * sy / cnt) / den;
    else                      f.b = 0;
    f.a = mean - f.b * (sx / cnt);

    for (i = 0; i < n && i < MAX_EXAMS; i++) {
        if (has[i] == 0) continue;
        pred = f.a + f.b * (i + 1);
        e = y[i] - pred;
        sse = sse + e * e;
        sst = sst + (y[i] - mean) * (y[i] - mean);
    }
    if (sst > 0.000000000001) f.r2 = 1.0 - sse / sst;
    else                      f.r2 = 1.0;
    if (f.r2 < 0) f.r2 = 0;
    if (cnt > 2) f.rmse = sqrt(sse / (cnt - 2));
    else         f.rmse = sqrt(sse / cnt);
    return f;
}

/* 该生三次考试的加权均分趋势 */
struct fit fit_student_trend(int sidx)
{
    double y[MAX_EXAMS];
    int has[MAX_EXAMS], e;
    for (e = 0; e < MAX_EXAMS; e++) {
        has[e] = (count_valid(stu[sidx].id, e) > 0);
        if (has[e] == 1) y[e] = weighted(stu[sidx].id, e);
        else             y[e] = 0;
    }
    return fit_line(y, has, MAX_EXAMS);
}

/* 该生某一门课三次分数的趋势 */
struct fit fit_course_trend(int sidx, int cidx)
{
    double y[MAX_EXAMS], s;
    int has[MAX_EXAMS], e;
    for (e = 0; e < MAX_EXAMS; e++) {
        s = get_score(stu[sidx].id, crs[cidx].id, e);
        if (s >= 0) { y[e] = s; has[e] = 1; }
        else        { y[e] = 0; has[e] = 0; }
    }
    return fit_line(y, has, MAX_EXAMS);
}

/* 趋势用词 */
void trend_word(double b, char out[])
{
    if (b >= 0.5)       strcpy(out, "稳步上升");
    else if (b > -0.5)  strcpy(out, "基本持平");
    else                strcpy(out, "持续下滑");
}

/* 拟合质量说明 */
void fit_quality(double r2, char out[])
{
    if (r2 >= 0.8)      strcpy(out, "拟合度高：三次成绩很接近一条直线，趋势判断可信");
    else if (r2 >= 0.5) strcpy(out, "拟合度中：大方向可信，个别场次有波动");
    else                strcpy(out, "拟合度低：成绩起伏不规则，趋势只作参考");
}

/* 选考试：接受 1/2/3、考试名关键词、考期日期
 * 返回 0/1/2，-1 表示用户放弃 */
int pick_exam(char title[])
{
    char s[64];
    int i;

    printf("\n  %s\n", title);
    printf("    [1] %s  [2] %s  [3] %s\n", examname[0], examname[1], examname[2]);
    printf("    （也可输入考试名或考期，如 %s；q 返回）\n", examdate[0]);
    printf("    > ");
    read_line(s, sizeof(s));
    if (s[0] == 'q' || s[0] == 'Q') return -1;
    if (s[0] == '\0') return curexam;
    i = parse_choice_int(s, 1, MAX_EXAMS);
    if (i >= 0) return i - 1;
    for (i = 0; i < MAX_EXAMS; i++)
        if (strcmp(s, examdate[i]) == 0) return i;
    if (strstr(s, "开学") != NULL) return 0;
    if (strstr(s, "期中") != NULL) return 1;
    if (strstr(s, "期末") != NULL) return 2;
    printf("  × 没认出这个输入，请用 1/2/3 或考试名\n");
    return -2;
}

/* 看问句里有没有点明是哪一场考试：返回 0/1/2，没提就返回 -1
 * 先比考试全名（"期中考"），再比简称（"期中"），所以"期中考试成绩"也认得 */
int exam_in_question(char q[])
{
    int k;
    for (k = 0; k < MAX_EXAMS; k++)
        if (strstr(q, examname[k]) != NULL) return k;
    if (strstr(q, "开学") != NULL) return 0;
    if (strstr(q, "期中") != NULL) return 1;
    if (strstr(q, "期末") != NULL) return 2;
    return -1;
}

/* ==========================================================================
 *  第五部分：十四个功能页
 * ========================================================================== */

/* ---------------- [1] 成绩查询 ---------------- */
void page_query(void)
{
    char key[64], buf[32], g[16];
    char *h[7] = { "课程", "学分", "成绩", "等级", "课程均分", "相对", "掌握情况" };
    char *cells[7];
    char n1[64], n2[16], n3[16], n4[16], n5[16], n6[16], n7[64];
    int w[7] = { 16, 6, 8, 8, 9, 8, 14 };
    int a[7] = { 0, 1, 1, 0, 1, 1, 0 };
    int idx, e, i, bars, t;
    double s, wt, total, earned;
    int fail, missing, ungraded;
    int r[1], cnt[1];
    int order[MAX_STUDENTS], rankv[MAX_STUDENTS];
    struct stat cs;

    header("成绩查询");
    if (role == ROLE_STUDENT) {
        /* 学生身份只能看已绑定的本人，不再读入姓名/学号 */
        idx = self_idx;
        printf("\n  ◆ 学生身份：仅显示本人成绩\n");
    } else {
        printf("\n  请输入学号或姓名 > ");
        read_line(key, sizeof(key));
        if (key[0] == '\0') return;

        idx = find_student(key);
        if (idx < 0) {
            printf("\n  × 未找到「%s」\n", key);
            if (nstu > 0) {
                printf("    学号示例：%s    姓名示例：%s\n", stu[0].id, stu[0].name);
            }
            wait_enter();
            return;
        }
    }

    /* 先把三场的加权均分摆出来，一眼看出考了几场 */
    printf("\n  %s（%s · %s）\n", stu[idx].name, stu[idx].id, stu[idx].cls);
    for (e = 0; e < MAX_EXAMS; e++) {
        if (count_valid(stu[idx].id, e) == 0) {
            missing = count_student_state(idx, e, SCORE_ABSENT);
            ungraded = count_student_state(idx, e, SCORE_NONE);
            if (missing == 0)
                printf("    %s  %s  无成绩记录（未录入 %d 门）\n", examname[e], examdate[e], ungraded);
            else
                printf("    %s  %s  无有效成绩（缺考 %d 门，未录入 %d 门）\n",
                       examname[e], examdate[e], missing, ungraded);
        } else {
            printf("    %s  %s  加权均分 %6.2f\n",
                   examname[e], examdate[e], weighted(stu[idx].id, e));
        }
    }

    e = pick_exam("请选择要查看哪一场的成绩单：");
    if (e < 0) return;

    while (1) {
        if (count_valid(stu[idx].id, e) == 0) {
            missing = count_student_state(idx, e, SCORE_ABSENT);
            ungraded = count_student_state(idx, e, SCORE_NONE);
            printf("\n  ▲ %s 在「%s」没有有效成绩（缺考 %d 门，未录入 %d 门）\n",
                   stu[idx].name, examname[e], missing, ungraded);
        } else {
            wt = weighted(stu[idx].id, e);
            total = credit_total();
            printf("\n  -- %s · %s · %s 成绩单 --\n",
                   stu[idx].name, stu[idx].id, examname[e]);
            if (rank_ready(stu[idx].id, e)) {
                printf("  总评 %.2f", wt);
                rank_in_class(idx, e, r, cnt);
                build_rank(order, rankv, e);
                printf("    班内 %d/%d    年级 %d/%d\n", r[0], cnt[0], rankv[idx], nstu);
            } else {
                printf("  已录 %d/%d 门有效成绩，加权均分 %.2f（未排名）\n",
                       count_valid(stu[idx].id, e), ncrs, wt);
            }

            printf("\n");
            border(w, 7, "+", "+", "+");
            row(h, w, a, 7);
            border(w, 7, "+", "+", "+");

            fail = 0; missing = 0; ungraded = 0; earned = 0;
            for (i = 0; i < ncrs; i++) {
                s = get_score(stu[idx].id, crs[i].id, e);
                sprintf(n1, "%s", crs[i].name);
                sprintf(n2, "%.1f", crs[i].credit);
                if (s < 0) {
                    if (score_state(stu[idx].id, crs[i].id, e) == SCORE_ABSENT) {
                        strcpy(n3, "缺考");
                        missing++;
                    } else {
                        strcpy(n3, "未录入");
                        ungraded++;
                    }
                    strcpy(n4, "-");
                    strcpy(n5, "-");
                    strcpy(n6, "-");
                    strcpy(n7, "");
                } else {
                    cs = stat_course(i, e);
                    sprintf(n3, "%.1f", s);
                    grade_text(s, g);
                    strcpy(n4, g);
                    sprintf(n5, "%.1f", cs.avg);
                    sprintf(n6, "%+.1f", s - cs.avg);
                    bars = (int)(s / 8.34);
                    if (bars > 12) bars = 12;
                    if (bars < 0)  bars = 0;
                    n7[0] = '\0';
                    for (t = 0; t < bars; t++) strcat(n7, "#");
                    for (t = bars; t < 12; t++) strcat(n7, "-");
                    if (s < 60) fail++;
                    else        earned = earned + crs[i].credit;
                }
                cells[0] = n1; cells[1] = n2; cells[2] = n3; cells[3] = n4;
                cells[4] = n5; cells[5] = n6; cells[6] = n7;
                row(cells, w, a, 7);
            }
            border(w, 7, "+", "+", "+");

            printf("\n");
            if (fail > 0) {
                printf("  ▲ 本场有 %d 门不及格", fail);
                if (missing > 0)  printf("  · 缺考 %d 门", missing);
                if (ungraded > 0) printf("  · 未录入 %d 门", ungraded);
                printf("\n");
            } else if (missing > 0 || ungraded > 0) {
                printf("  ▲ 无不及格，但");
                if (missing > 0)  printf(" 缺考 %d 门", missing);
                if (ungraded > 0) printf(" 未录入 %d 门", ungraded);
                printf("\n");
            } else {
                printf("  √ 全部课程及格，已获学分 %.1f / %.1f\n", earned, total);
            }
        }

        printf("\n  继续看其他考试吗？(y/N) > ");
        read_line(buf, sizeof(buf));
        if (buf[0] != 'y' && buf[0] != 'Y') break;
        e = pick_exam("切换到哪一场：");
        if (e < 0) break;
    }
}

/* ---------------- [2] 数据总览 ---------------- */
void page_overview(void)
{
    char b[32], c1[32], c2[16], c3[16], c4[16], c5[16], c6[32];
    char n1[64], n2[16], n3[16], n4[16], n5[16], n6[16], n7[32];
    char *h[7] = { "课程名称", "学分", "均分", "最高", "最低", "及格率", "不及格" };
    char *h2[6] = { "考试", "参评", "均分", "及格率", "不及格", "走势" };
    char *cells[7];
    int w[7] = { 16, 8, 8, 8, 8, 9, 8 };
    int a[7] = { 0, 1, 1, 1, 1, 1, 1 };
    int w2[6] = { 14, 8, 10, 10, 10, 20 };
    int a2[6] = { 0, 1, 1, 1, 1, 0 };
    char *h3[3] = { "班级", "人数", "加权均分" };
    int w3[3] = { 16, 8, 12 };
    int a3[3] = { 0, 1, 1 };
    int i, j, k, m, n, miss, fail, excel, bars, ungraded, absent, un;
    struct stat st, es, open_st, final_st, cs;
    char cls[32][16];
    int ncls = 0, found, ccnt, vcnt;
    double cavg, sum;

    header("数据总览");

    n = 0; miss = 0; fail = 0; excel = 0;
    for (i = 0; i < nsc; i++) {
        if (sc[i].exam != curexam) continue;
        if (sc[i].sc < 0) { miss++; continue; }
        g_vals[n] = sc[i].sc;
        if (sc[i].sc < 60) fail++;
        if (sc[i].sc >= 90) excel++;
        n++;
    }
    st = calc_stat(g_vals, n);

    printf("\n  +------------------+------------------+------------------+------------------+\n");
    printf("  | ");
    sprintf(b, "%d", nstu);           print_left(b, 8); print_left("在校学生", 8);
    printf(" | ");
    sprintf(b, "%d", ncrs);           print_left(b, 8); print_left("开设课程", 8);
    printf(" | ");
    if (n > 0) sprintf(b, "%.2f", st.avg);
    else       strcpy(b, "-");
    print_left(b, 8); print_left("总体均分", 8);
    printf(" | ");
    if (n > 0) sprintf(b, "%.1f%%", st.passrate);
    else       strcpy(b, "-");
    print_left(b, 8); print_left("及格率", 8);
    printf(" |\n");
    printf("  +------------------+------------------+------------------+------------------+\n");
    ungraded = count_exam_state(curexam, SCORE_NONE);
    if (n > 0)
        printf("  本场有效记录 %d 条（缺考 %d 条，未录入 %d 条） · 不及格 %d 人次 · 优秀 %d 人次 · 标准差 %.2f\n",
               n, miss, ungraded, fail, excel, st.stddev);
    else
        printf("  本场有效记录 %d 条（缺考 %d 条，未录入 %d 条） · 不及格 %d 人次 · 优秀 %d 人次 · 标准差 -\n",
               n, miss, ungraded, fail, excel);

    /* 三次考试走势 */
    printf("\n  ◆ 三次考试走势\n");
    border(w2, 6, "+", "+", "+");
    row(h2, w2, a2, 6);
    border(w2, 6, "+", "+", "+");
    for (k = 0; k < MAX_EXAMS; k++) {
        es = stat_exam(k);
        strcpy(c1, examname[k]);
        strcat(c1, " ");
        strcat(c1, exammd[k]);
        if (es.cnt == 0) {
            /* 一场还没有有效成绩时，不能把 0.00 印成"均分 0"；缺考与未录入也要分开 */
            absent = count_exam_state(k, SCORE_ABSENT);
            un = count_exam_state(k, SCORE_NONE);
            strcpy(c2, "0");
            strcpy(c3, "-");
            strcpy(c4, "-");
            strcpy(c5, "-");
            if (absent == 0)       strcpy(c6, "未开考");
            else if (un == 0)      strcpy(c6, "全部缺考");
            else                   sprintf(c6, "缺考%d 未录入%d", absent, un);
        } else {
            sprintf(c2, "%d", es.cnt);
            sprintf(c3, "%.2f", es.avg);
            sprintf(c4, "%.1f%%", es.passrate);
            sprintf(c5, "%d", es.fail);
            bars = (int)((es.avg - 50) / 2.0);
            if (bars < 0)  bars = 0;
            if (bars > 18) bars = 18;
            c6[0] = '\0';
            for (m = 0; m < bars; m++) strcat(c6, "#");
        }
        cells[0] = c1; cells[1] = c2; cells[2] = c3;
        cells[3] = c4; cells[4] = c5; cells[5] = c6;
        row(cells, w2, a2, 6);
    }
    border(w2, 6, "+", "+", "+");
    open_st  = stat_exam(0);
    final_st = stat_exam(MAX_EXAMS - 1);
    if (open_st.cnt > 0 && final_st.cnt > 0) {
        printf("  %s %.2f → %s %.2f，整体 %+.2f 分\n",
               examname[0], open_st.avg, examname[MAX_EXAMS - 1], final_st.avg,
               final_st.avg - open_st.avg);
    } else {
        printf("  （三次考试还没凑齐成绩，暂时算不出整体变化）\n");
    }

    /* 课程统计 */
    printf("\n  ◆ 课程统计（%s）\n", examname[curexam]);
    border(w, 7, "+", "+", "+");
    row(h, w, a, 7);
    border(w, 7, "+", "+", "+");
    for (i = 0; i < ncrs; i++) {
        cs = stat_course(i, curexam);
        sprintf(n1, "%s", crs[i].name);
        sprintf(n2, "%.1f", crs[i].credit);
        if (cs.cnt == 0) {
            /* 这门课这一场还没有成绩（新开的课、或整场没录）——不能显示成 0 分 */
            strcpy(n3, "-"); strcpy(n4, "-"); strcpy(n5, "-");
            strcpy(n6, "-");
            absent = count_course_state(i, curexam, SCORE_ABSENT);
            un = count_course_state(i, curexam, SCORE_NONE);
            if (absent == 0) strcpy(n7, "未录入");
            else sprintf(n7, "缺考%d 未录入%d", absent, un);
        } else {
            sprintf(n3, "%.2f", cs.avg);
            sprintf(n4, "%.1f", cs.max);
            sprintf(n5, "%.1f", cs.min);
            sprintf(n6, "%.1f%%", cs.passrate);
            sprintf(n7, "%d 人", cs.fail);
        }
        cells[0] = n1; cells[1] = n2; cells[2] = n3; cells[3] = n4;
        cells[4] = n5; cells[5] = n6; cells[6] = n7;
        row(cells, w, a, 7);
    }
    border(w, 7, "+", "+", "+");

    /* 班级对比：先收集有哪些班，再逐班统计 */
    for (i = 0; i < nstu && ncls < 32; i++) {
        found = 0;
        for (j = 0; j < ncls; j++)
            if (strcmp(cls[j], stu[i].cls) == 0) { found = 1; break; }
        if (found == 0) {
            strcpy(cls[ncls], stu[i].cls);
            ncls++;
        }
    }
    printf("\n  ◆ 班级对比\n");
    border(w3, 3, "+", "+", "+");
    row(h3, w3, a3, 3);
    border(w3, 3, "+", "+", "+");
    for (i = 0; i < ncls; i++) {
        sum = 0;
        ccnt = 0; vcnt = 0;
        for (j = 0; j < nstu; j++)
            if (strcmp(stu[j].cls, cls[i]) == 0) {
                ccnt++;
                if (count_valid(stu[j].id, curexam) > 0) {
                    sum = sum + weighted(stu[j].id, curexam);
                    vcnt++;
                }
            }
        if (vcnt > 0) cavg = sum / vcnt;
        else          cavg = 0;
        sprintf(b, "%d", ccnt);
        cells[0] = cls[i]; cells[1] = b;
        if (vcnt > 0) sprintf(n1, "%.2f", cavg);
        else          strcpy(n1, "-");
        cells[2] = n1;
        row(cells, w3, a3, 3);
    }
    border(w3, 3, "+", "+", "+");

    printf("\n  ▲ 共有 %d 人次不及格，可查看 [7] 不及格预警\n", fail);
    wait_enter();
}

/* ---------------- [3] 学生名单 ---------------- */
void page_student_list(void)
{
    int order[MAX_STUDENTS], rankv[MAX_STUDENTS];
    char *h[7] = { "学号", "姓名", "性别", "班级", "加权均分", "GPA", "排名" };
    char *cells[7];
    char n1[64], n2[64], n3[16], n4[64], n5[16], n6[16], n7[16];
    int w[7] = { 13, 10, 6, 14, 10, 7, 6 };
    int a[7] = { 0, 0, 1, 0, 1, 1, 1 };
    int i, s;

    header("学生名单");
    s = build_rank(order, rankv, curexam);

    printf("\n  共 %d 名学生，参与排名 %d 人（当前考试：%s）\n",
           nstu, s, examname[curexam]);
    border(w, 7, "+", "+", "+");
    row(h, w, a, 7);
    border(w, 7, "+", "+", "+");

    for (i = 0; i < nstu; i++) {
        s = order[i];
        sprintf(n1, "%s", stu[s].id);
        sprintf(n2, "%s", stu[s].name);
        sprintf(n3, "%s", stu[s].sex);
        sprintf(n4, "%s", stu[s].cls);
        if (count_valid(stu[s].id, curexam) == 0) {
            strcpy(n5, "无有效成绩");
            strcpy(n6, "-");
            strcpy(n7, "-");
        } else {
            sprintf(n5, "%.1f", weighted(stu[s].id, curexam));
            sprintf(n6, "%.2f", gpa(stu[s].id, curexam));
            if (rankv[s] > 0) sprintf(n7, "%d", rankv[s]);
            else strcpy(n7, "未排名");
        }
        cells[0] = n1; cells[1] = n2; cells[2] = n3; cells[3] = n4;
        cells[4] = n5; cells[5] = n6; cells[6] = n7;
        row(cells, w, a, 7);
    }
    border(w, 7, "+", "+", "+");
    wait_enter();
}

/* ---------------- [4] 学生档案 ---------------- */
void page_student_detail(void)
{
    char key[64];
    char *h[5] = { "课程", "开学考", "期中考", "期末考", "学分" };
    char *cells[5];
    char n1[64], n2[16], n3[16], n4[16], n5[16];
    int w[5] = { 16, 10, 10, 10, 8 };
    int a[5] = { 0, 1, 1, 1, 1 };
    int idx, i, e, fail, missing, ungraded;
    int r[1], cnt[1];
    double s;

    header("学生档案");
    if (role == ROLE_STUDENT) {
        /* 学生身份只能看已绑定的本人，不再读入姓名/学号 */
        idx = self_idx;
        printf("\n  ◆ 学生身份：仅显示本人档案\n");
    } else {
        printf("\n  请输入学号或姓名 > ");
        read_line(key, sizeof(key));
        if (key[0] == '\0') return;
        idx = find_student(key);
        if (idx < 0) {
            printf("\n  × 未找到「%s」\n", key);
            wait_enter();
            return;
        }
    }

    printf("\n  -- 基本信息 --\n");
    printf("    学号 %s    姓名 %s    性别 %s\n",
           stu[idx].id, stu[idx].name, stu[idx].sex);
    printf("    专业 %s    班级 %s    入学 %d 年\n",
           stu[idx].major, stu[idx].cls, stu[idx].year);

    printf("\n  -- 三次考试总览 --\n");
    for (e = 0; e < MAX_EXAMS; e++) {
        if (count_valid(stu[idx].id, e) == 0) {
            missing = count_student_state(idx, e, SCORE_ABSENT);
            ungraded = count_student_state(idx, e, SCORE_NONE);
            if (missing == 0)
                printf("    %s  无成绩记录（未录入 %d 门）\n", examname[e], ungraded);
            else
                printf("    %s  无有效成绩（缺考 %d 门，未录入 %d 门）\n",
                       examname[e], missing, ungraded);
        } else if (!rank_ready(stu[idx].id, e)) {
            printf("    %s  已录 %d/%d 门有效成绩，未排名\n",
                   examname[e], count_valid(stu[idx].id, e), ncrs);
        } else {
            rank_in_class(idx, e, r, cnt);
            printf("    %s  加权均分 %6.2f  GPA %.2f  已获学分 %.1f  班内 %d/%d\n",
                   examname[e], weighted(stu[idx].id, e), gpa(stu[idx].id, e),
                   credit_earned(stu[idx].id, e), r[0], cnt[0]);
        }
    }

    printf("\n  -- 逐科三场成绩 --\n");
    border(w, 5, "+", "+", "+");
    row(h, w, a, 5);
    border(w, 5, "+", "+", "+");
    for (i = 0; i < ncrs; i++) {
        sprintf(n1, "%s", crs[i].name);
        for (e = 0; e < MAX_EXAMS; e++) {
            if (e == 0)      score_state_text(stu[idx].id, crs[i].id, e, n2);
            else if (e == 1) score_state_text(stu[idx].id, crs[i].id, e, n3);
            else             score_state_text(stu[idx].id, crs[i].id, e, n4);
        }
        sprintf(n5, "%.1f", crs[i].credit);
        cells[0] = n1; cells[1] = n2; cells[2] = n3; cells[3] = n4; cells[4] = n5;
        row(cells, w, a, 5);
    }
    border(w, 5, "+", "+", "+");

    printf("\n  -- 当前考试结论（%s）--\n", examname[curexam]);
    fail = 0; missing = 0; ungraded = 0;
    for (i = 0; i < ncrs; i++) {
        s = get_score(stu[idx].id, crs[i].id, curexam);
        if (s < 0) {
            if (score_state(stu[idx].id, crs[i].id, curexam) == SCORE_ABSENT) missing++;
            else ungraded++;
        } else if (s < 60) {
            fail++;
            printf("    不及格：%s %.1f\n", crs[i].name, s);
        }
    }
    printf("    不及格 %d 门 · 缺考 %d 门 · 未录入 %d 门 · 已获学分 %.1f / %.1f\n",
           fail, missing, ungraded,
           credit_earned(stu[idx].id, curexam), credit_total());
    wait_enter();
}

/* ---------------- [5] 成绩排名 ---------------- */
void page_ranking(void)
{
    int order[MAX_STUDENTS], rankv[MAX_STUDENTS];
    char *h[7] = { "名次", "学号", "姓名", "班级", "均分", "GPA", "评级" };
    char *cells[7];
    char n1[8], n2[16], n3[64], n4[64], n5[12], n6[12], n7[40];
    char buf[32];
    int w[7] = { 6, 13, 10, 14, 10, 8, 26 };
    int a[7] = { 1, 0, 0, 0, 1, 1, 0 };
    int i, s, k, top, stars;
    double wt;

    header("成绩排名");
    build_rank(order, rankv, curexam);

    if (role == ROLE_STUDENT) {
        /* 学生只看自己的名次：不用问前多少名，结果数组里只放本人 */
        printf("\n  ◆ 学生身份：仅显示本人排名，不显示其他同学。\n");
        top = 1;
        order[0] = self_idx;
    } else {
        while (1) {
            printf("\n  显示前多少名？（回车显示全部 %d 人）> ", nstu);
            read_line(buf, sizeof(buf));
            if (inputeof == 1) return;
            if (buf[0] == '\0') {
                top = nstu;
                break;
            }
            top = parse_choice_int(buf, 1, nstu);
            if (top >= 0) break;
            printf("  × 请输入 1-%d 的整数，或直接回车显示全部。\n", nstu);
        }
    }

    border(w, 7, "+", "+", "+");
    row(h, w, a, 7);
    border(w, 7, "+", "+", "+");

    for (i = 0; i < top; i++) {
        s = order[i];
        sprintf(n2, "%s", stu[s].id);
        sprintf(n3, "%s", stu[s].name);
        sprintf(n4, "%s", stu[s].cls);
        if (count_valid(stu[s].id, curexam) == 0) {
            strcpy(n1, "-");
            strcpy(n5, "无有效成绩");
            strcpy(n6, "-");
            strcpy(n7, "不评级");
        } else if (rankv[s] == 0) {
            strcpy(n1, "-");
            sprintf(n5, "%.1f", weighted(stu[s].id, curexam));
            sprintf(n6, "%.2f", gpa(stu[s].id, curexam));
            strcpy(n7, "未排名");
        } else {
            wt = weighted(stu[s].id, curexam);
            sprintf(n1, "%d", rankv[s]);
            sprintf(n5, "%.1f", wt);
            sprintf(n6, "%.2f", gpa(stu[s].id, curexam));
            stars = (int)(wt / 20.0);
            if (stars > 5) stars = 5;
            if (stars < 0) stars = 0;
            n7[0] = '\0';
            for (k = 0; k < stars; k++) strcat(n7, "*");
            for (k = stars; k < 5; k++) strcat(n7, ".");
        }
        cells[0] = n1; cells[1] = n2; cells[2] = n3; cells[3] = n4;
        cells[4] = n5; cells[5] = n6; cells[6] = n7;
        row(cells, w, a, 7);
    }
    border(w, 7, "+", "+", "+");
    wait_enter();
}

/* ---------------- [6] 课程分析 ---------------- */
void page_course_analysis(void)
{
    char key[64];
    char *segname[5] = { "90-100 优秀", "80-89 良好", "70-79 中等",
                         "60-69 及格", "0-59 不及格" };
    int seg[5];
    int c, i, k, e, n, j, t, cnt, total, absent, ungraded;
    struct stat st;
    int ord[MAX_STUDENTS];
    double s;

    header("课程分析");
    printf("\n  可选课程：\n    ");
    for (i = 0; i < ncrs; i++)
        printf("%s(%s)  ", crs[i].name, crs[i].id);
    printf("\n\n  请输入课程名或课号 > ");
    read_line(key, sizeof(key));
    if (key[0] == '\0') return;

    c = find_course(key);
    if (c < 0) {
        printf("\n  × 未找到课程：%s\n", key);
        wait_enter();
        return;
    }

    st = stat_course(c, curexam);
    if (st.cnt == 0) {
        /* 新科目只录了某几场，其余场次没有记录；这和"考了但都不及格"不同，
         * 不能拿 0 分假装是平均分，所以单独给一个空状态 */
        absent = count_course_state(c, curexam, SCORE_ABSENT);
        ungraded = count_course_state(c, curexam, SCORE_NONE);
        if (absent == 0)
            printf("\n  ▲ 《%s》在%s没有成绩记录（未录入 %d 条）\n",
                   crs[c].name, examname[curexam], ungraded);
        else
            printf("\n  ▲ 《%s》在%s没有有效成绩（缺考 %d 条，未录入 %d 条）\n",
                   crs[c].name, examname[curexam], absent, ungraded);
        printf("    该科各场有效成绩条数：");
        total = 0;
        for (e = 0; e < MAX_EXAMS; e++) {
            cnt = 0;
            for (k = 0; k < nsc; k++)
                if (sc[k].exam == e &&
                    strcmp(sc[k].cid, crs[c].id) == 0 &&
                    sc[k].sc >= 0)
                    cnt++;
            total = total + cnt;
            printf("%s %d 条  ", examname[e], cnt);
        }
        if (total == 0) printf("（尚无任何有效成绩）");
        printf("\n    可用 [12] 切换考试查看，或到 [8] 成绩录入 补录\n");
        wait_enter();
        return;
    }

    for (i = 0; i < 5; i++) seg[i] = 0;
    for (i = 0; i < nsc; i++) {
        if (sc[i].exam != curexam) continue;
        if (strcmp(sc[i].cid, crs[c].id) != 0) continue;
        if (sc[i].sc < 0) continue;
        s = sc[i].sc;
        if (s >= 90)      seg[0]++;
        else if (s >= 80) seg[1]++;
        else if (s >= 70) seg[2]++;
        else if (s >= 60) seg[3]++;
        else              seg[4]++;
    }

    printf("\n  %s（%s · %.1f 学分 · %s）\n",
           crs[c].name, crs[c].id, crs[c].credit, crs[c].teacher);
    printf("  ------------------------------------------------------------\n");
    printf("  参评人数 %d    平均分 %.2f    中位数 %.1f\n", st.cnt, st.avg, st.median);
    printf("  最高分 %.1f    最低分 %.1f    标准差 %.2f\n", st.max, st.min, st.stddev);
    printf("  及格率 %.1f%%    优秀率 %.1f%%    不及格 %d 人\n\n",
           st.passrate, st.excellentrate, st.fail);

    absent = count_course_state(c, curexam, SCORE_ABSENT);
    ungraded = count_course_state(c, curexam, SCORE_NONE);
    printf("  状态：有效 %d 条 · 缺考 %d 条 · 未录入 %d 条\n\n", st.cnt, absent, ungraded);
    printf("  ◆ 分数段分布\n\n");
    for (i = 0; i < 5; i++) {
        printf("  ");
        print_left(segname[i], 14);
        for (k = 0; k < seg[i]; k++) printf("#");
        printf(" %d 人 (%.1f%%)\n", seg[i], st.cnt ? seg[i] * 100.0 / st.cnt : 0.0);
    }

    if (role == ROLE_TEACHER) {
        /* 本课程前 5 名：把学生下标按该科分数冒泡排序 */
        n = 0;
        for (i = 0; i < nstu; i++) ord[n++] = i;
        for (i = 0; i < n - 1; i++)
            for (j = i + 1; j < n; j++)
                if (get_score(stu[ord[j]].id, crs[c].id, curexam) >
                    get_score(stu[ord[i]].id, crs[c].id, curexam)) {
                    t = ord[i]; ord[i] = ord[j]; ord[j] = t;
                }
        printf("\n  ◆ 本课程前 5 名：");
        for (i = 0; i < n && i < 5; i++) {
            s = get_score(stu[ord[i]].id, crs[c].id, curexam);
            if (s < 0) continue;
            printf("%s(%.0f)  ", stu[ord[i]].name, s);
        }
        printf("\n");
    } else {
        printf("\n  ◆ 学生身份仅看课程统计，不显示其他同学的个人名单。\n");
    }
    wait_enter();
}

/* ---------------- [7] 不及格预警 ---------------- */
void page_fail_warning(void)
{
    char *h[6] = { "学号", "姓名", "班级", "课程", "成绩", "处置建议" };
    char *cells[6];
    char n1[64], n2[64], n3[64], n4[64], n5[12], n6[32];
    int w[6] = { 13, 10, 14, 16, 8, 18 };
    int a[6] = { 0, 0, 0, 0, 1, 0 };
    int i, j, total = 0, nfail_stu = 0, any;
    double s;

    header("不及格预警");
    printf("\n  ▲ 以下学生存在不及格记录（%s）\n", examname[curexam]);
    border(w, 6, "+", "+", "+");
    row(h, w, a, 6);
    border(w, 6, "+", "+", "+");

    for (i = 0; i < nstu; i++) {
        any = 0;
        for (j = 0; j < ncrs; j++) {
            s = get_score(stu[i].id, crs[j].id, curexam);
            if (s < 0 || s >= 60) continue;
            sprintf(n1, "%s", stu[i].id);
            sprintf(n2, "%s", stu[i].name);
            sprintf(n3, "%s", stu[i].cls);
            sprintf(n4, "%s", crs[j].name);
            sprintf(n5, "%.1f", s);
            if (s < 45) strcpy(n6, "约谈家长 + 补考");
            else        strcpy(n6, "安排补考");
            cells[0] = n1; cells[1] = n2; cells[2] = n3;
            cells[3] = n4; cells[4] = n5; cells[5] = n6;
            row(cells, w, a, 6);
            total++;
            any = 1;
        }
        if (any == 1) nfail_stu++;
    }
    if (total == 0) {
        printf("  |");
        print_left(" 全部课程均无不及格记录", 72);
        printf(" |\n");
    }
    border(w, 6, "+", "+", "+");
    printf("\n  合计 %d 人次不及格，涉及 %d 名学生\n", total, nfail_stu);
    wait_enter();
}

/* ---------------- [8] 成绩录入 ---------------- */
void page_score_edit(void)
{
    char key[64], buf[32], oldtxt[16], g[16];
    int idx, e, i, n = 0, skip = 0, quit = 0;
    double v, old;
    struct score_parse_result pr;

    header("成绩录入");
    printf("\n  学号或姓名 > ");
    read_line(key, sizeof(key));
    if (key[0] == '\0') return;
    idx = find_student(key);
    if (idx < 0) {
        printf("\n  × 未找到该学生\n");
        wait_enter();
        return;
    }

    printf("\n  已选中：%s（%s，%s）\n", stu[idx].name, stu[idx].id, stu[idx].cls);
    if (count_valid(stu[idx].id, curexam) == 0)
        printf("  当前（%s）无有效成绩，暂无加权均分\n", examname[curexam]);
    else
        printf("  当前（%s）加权均分 %.2f\n", examname[curexam],
               weighted(stu[idx].id, curexam));

    e = pick_exam("请选择要录入哪一场的成绩：");
    if (e < 0) return;

    printf("\n  逐科输入分数（回车跳过，输入 -1 记缺考，q 提前结束）：\n");
    for (i = 0; i < ncrs; i++) {
        old = get_score(stu[idx].id, crs[i].id, e);
        if (old < 0) {
            if (score_state(stu[idx].id, crs[i].id, e) == SCORE_ABSENT)
                strcpy(oldtxt, "缺考");
            else
                strcpy(oldtxt, "未录入");
        } else sprintf(oldtxt, "%.1f", old);
        quit = 0;
        while (1) {
            printf("    ");
            print_left(crs[i].name, 16);
            printf("%s  [ 当前 %s ]  新成绩 > ", crs[i].id, oldtxt);
            read_line(buf, sizeof(buf));
            if (inputeof == 1) { quit = 1; break; }
            if (buf[0] == 'q' || buf[0] == 'Q') { quit = 1; break; }
            if (buf[0] == '\0') { skip++; break; }
            if (inputlong == 1) {
                printf("           × 输入过长，请重新输入这一门\n");
                continue;
            }
            pr = parse_score(buf);
            if (pr.state != SCORE_VALUE && pr.state != SCORE_ABSENT) {
                printf("           × 「%s」不是合法分数（只收 0~100 或 -1），请重新输入这一门\n", buf);
                continue;
            }
            if (set_score(stu[idx].id, crs[i].id, e, pr.value) == 0) {
                printf("           × 成绩记录已满，无法写入这一门\n");
                skip++;
                break;
            }
            v = pr.value;
            n++;
            grade_text(v, g);
            printf("           √ 已记录 %.1f（%s）\n", v, pr.state == SCORE_ABSENT ? "缺考" : g);
            break;
        }
        if (quit == 1) break;
    }

    printf("\n");
    if (n > 0) {
        save_all(DATA_DIR);
        printf("  √ 已录入 %d 门，已写入 %s/scores.csv（跳过 %d 门）\n", n, DATA_DIR, skip);
        if (count_valid(stu[idx].id, e) == 0)
            printf("    %s 的%s暂无有效成绩，加权均分为 -\n", stu[idx].name, examname[e]);
        else
            printf("    %s 的%s加权均分：%.2f\n", stu[idx].name, examname[e],
                   weighted(stu[idx].id, e));
    } else {
        printf("  未做任何修改\n");
    }
    wait_enter();
}

/* ---------------- [9] 学生管理：新增 / 删除 / 修改资料 ---------------- */
void page_student_admin(void)
{
    char c[8], buf[64];
    int i, idx, k, j;

    header("学生管理");
    printf("\n  [1] 新增学生   [2] 删除学生   [3] 修改资料   [0] 返回\n");
    printf("  > ");
    read_line(c, sizeof(c));

    if (c[0] == '1') {
        struct student snew;

        if (nstu >= MAX_STUDENTS) {
            printf("\n  × 已达到 %d 人上限\n", MAX_STUDENTS);
            wait_enter();
            return;
        }
        memset(&snew, 0, sizeof(snew));
        while (1) {
            if (input_text("\n  学号（10 位）> ", buf, sizeof(buf), 1) == 0) return;
            if (buf[0] == '\0') return;
            if (strlen(buf) > 15) {
                /* buf 有 64 字节宽，id 只有 16 字节，直接 strcpy 会写穿 */
                printf("  × 学号太长，最多 15 个字节，请重新输入。\n");
                continue;
            }
            break;
        }
        if (find_student_by_id(buf) >= 0) {
            printf("  × 学号 %s 已存在\n", buf);
            wait_enter();
            return;
        }
        copy_field(snew.id, sizeof(snew.id), buf);

        if (input_text("  姓名 > ", snew.name, sizeof(snew.name), 0) == 0) return;
        if (input_text("  性别 > ", snew.sex, sizeof(snew.sex), 1) == 0) return;
        if (input_text("  专业 > ", snew.major, sizeof(snew.major), 1) == 0) return;
        if (input_text("  班级 > ", snew.cls, sizeof(snew.cls), 1) == 0) return;
        if (input_student_year(&snew.year) == 0) return;

        /* 上面的输入和校验全部完成才提交；中途 EOF 不改数组、不写文件 */
        stu[nstu] = snew;
        nstu++;
        dirty = 1;
        save_students(DATA_DIR);
        printf("\n  √ 已新增 %s（%s），成绩请到 [8] 录入\n",
               stu[nstu - 1].name, stu[nstu - 1].id);
        wait_enter();
    } else if (c[0] == '2') {
        printf("\n  学号或姓名 > ");
        read_line(buf, sizeof(buf));
        idx = find_student(buf);
        if (idx < 0) {
            printf("  × 未找到该学生\n");
            wait_enter();
            return;
        }
        printf("  确认删除 %s（%s）及其全部成绩？(输入 yes 确认) > ",
               stu[idx].name, stu[idx].id);
        read_line(buf, sizeof(buf));
        if (strcmp(buf, "yes") != 0) {
            printf("  已取消\n");
            wait_enter();
            return;
        }
        /* 先删成绩：把不匹配的记录往前挪，等于把匹配的"挤掉" */
        k = 0;
        for (j = 0; j < nsc; j++)
            if (strcmp(sc[j].sid, stu[idx].id) != 0) {
                sc[k] = sc[j];
                k++;
            }
        nsc = k;
        /* 再删学生：后面的往前挪一位 */
        for (i = idx; i < nstu - 1; i++) stu[i] = stu[i + 1];
        nstu--;
        dirty = 1;
        save_all(DATA_DIR);
        printf("\n  √ 已删除，剩余 %d 名学生 / %d 条成绩\n", nstu, nsc);
        wait_enter();
    } else if (c[0] == '3') {
        struct student tmp;
        int changed;

        printf("\n  学号或姓名 > ");
        read_line(buf, sizeof(buf));
        if (inputeof) return;
        idx = find_student(buf);
        if (idx < 0) {
            printf("  × 未找到该学生\n");
            wait_enter();
            return;
        }
        tmp = stu[idx];
        printf("\n  正在修改 %s（%s）；学号是成绩关联键，本次不改。\n",
               tmp.name, tmp.id);

        if (edit_student_text("姓名", tmp.name, sizeof(tmp.name), 0) == 0) return;
        if (edit_student_text("性别", tmp.sex, sizeof(tmp.sex), 1) == 0) return;
        if (edit_student_text("专业", tmp.major, sizeof(tmp.major), 1) == 0) return;
        if (edit_student_text("班级", tmp.cls, sizeof(tmp.cls), 1) == 0) return;
        if (input_student_year(&tmp.year) == 0) return;

        changed = strcmp(tmp.name, stu[idx].name) != 0
                  || strcmp(tmp.sex, stu[idx].sex) != 0
                  || strcmp(tmp.major, stu[idx].major) != 0
                  || strcmp(tmp.cls, stu[idx].cls) != 0
                  || tmp.year != stu[idx].year;
        if (changed) {
            stu[idx] = tmp;
            dirty = 1;
            save_students(DATA_DIR);
            printf("\n  √ 已修改 %s（%s）的资料\n", stu[idx].name, stu[idx].id);
        } else {
            printf("\n  未修改任何内容，不写文件\n");
        }
        wait_enter();
    }
}

/* ---------------- [10] 报表导出 ---------------- */
void page_export(void)
{
    FILE *fp;
    char path[256];
    int i, j, k, n, any, absent, ungraded;
    double s;
    struct stat st, cs, es;

    header("报表导出");
    printf("\n  正在生成（当前考试：%s）…\n", examname[curexam]);

    /* 1) 成绩总表：一行一个学生，列是各科成绩 + 加权均分 + GPA */
    sprintf(path, "%s/成绩总表_%s.csv", DATA_DIR, examname[curexam]);
    fp = fopen(path, "w");
    if (fp == NULL) {
        printf("  × 无法创建 %s\n", path);
        wait_enter();
        return;
    }
    fprintf(fp, "学号,姓名,班级");
    for (i = 0; i < ncrs; i++) fprintf(fp, ",%s", crs[i].name);
    fprintf(fp, ",加权均分,GPA\n");
    for (i = 0; i < nstu; i++) {
        fprintf(fp, "%s,%s,%s", stu[i].id, stu[i].name, stu[i].cls);
        for (j = 0; j < ncrs; j++) {
            s = get_score(stu[i].id, crs[j].id, curexam);
            if (s < 0) {
                if (score_state(stu[i].id, crs[j].id, curexam) == SCORE_ABSENT)
                    fprintf(fp, ",缺考");
                else
                    fprintf(fp, ",未录入");
            } else {
                fprintf(fp, ",%.1f", s);
            }
        }
        if (count_valid(stu[i].id, curexam) == 0)
            fprintf(fp, ",无有效成绩,-\n");
        else
            fprintf(fp, ",%.2f,%.2f\n", weighted(stu[i].id, curexam),
                    gpa(stu[i].id, curexam));
    }
    fclose(fp);
    printf("  √ 成绩总表：%s\n", path);

    /* 2) 三次考试对比：三场加权均分 + 期末各科 */
    sprintf(path, "%s/三次考试对比.csv", DATA_DIR);
    fp = fopen(path, "w");
    if (fp != NULL) {
        fprintf(fp, "学号,姓名,班级,%s,%s,%s,期末-开学",
                examname[0], examname[1], examname[2]);
        for (i = 0; i < ncrs; i++) fprintf(fp, ",%s期末", crs[i].name);
        fprintf(fp, "\n");
        for (i = 0; i < nstu; i++) {
            fprintf(fp, "%s,%s,%s,", stu[i].id, stu[i].name, stu[i].cls);
            for (k = 0; k < MAX_EXAMS; k++) {
                if (count_valid(stu[i].id, k) == 0)
                    fprintf(fp, "无有效成绩,");
                else
                    fprintf(fp, "%.2f,", weighted(stu[i].id, k));
            }
            if (count_valid(stu[i].id, 0) > 0 && count_valid(stu[i].id, 2) > 0)
                fprintf(fp, "%+.2f", weighted(stu[i].id, 2) - weighted(stu[i].id, 0));
            else
                fprintf(fp, "-");
            for (k = 0; k < ncrs; k++) {
                s = get_score(stu[i].id, crs[k].id, 2);
                if (s < 0) {
                    if (score_state(stu[i].id, crs[k].id, 2) == SCORE_ABSENT)
                        fprintf(fp, ",缺考");
                    else
                        fprintf(fp, ",未录入");
                } else {
                    fprintf(fp, ",%.1f", s);
                }
            }
            fprintf(fp, "\n");
        }
        fclose(fp);
        printf("  √ 三次对比：%s\n", path);
    }

    /* 3) 分析报告：纯文本，直接可打印 */
    sprintf(path, "%s/成绩分析报告_%s.txt", DATA_DIR, examname[curexam]);
    fp = fopen(path, "w");
    if (fp != NULL) {
        n = 0;
        for (i = 0; i < nsc; i++)
            if (sc[i].exam == curexam && sc[i].sc >= 0) g_vals[n++] = sc[i].sc;
        st = calc_stat(g_vals, n);

        fprintf(fp, "学生成绩管理系统（大一上版）  成绩分析报告\n");
        fprintf(fp, "考试：%s  考期：%s\n", examname[curexam], examdate[curexam]);
        fprintf(fp, "----------------------------------------\n");
        fprintf(fp, "数据规模：%d 名学生 / %d 门课程 / %d 条成绩\n", nstu, ncrs, nsc);
        if (n == 0) {
            absent = count_exam_state(curexam, SCORE_ABSENT);
            ungraded = count_exam_state(curexam, SCORE_NONE);
            fprintf(fp, "总体：无有效成绩（缺考 %d 条，未录入 %d 条）\n\n",
                    absent, ungraded);
        } else {
            fprintf(fp, "总体均分 %.2f  及格率 %.1f%%  优秀率 %.1f%%  标准差 %.2f\n\n",
                    st.avg, st.passrate, st.excellentrate, st.stddev);
        }

        fprintf(fp, "三次考试：\n");
        for (k = 0; k < MAX_EXAMS; k++) {
            es = stat_exam(k);
            absent = count_exam_state(k, SCORE_ABSENT);
            ungraded = count_exam_state(k, SCORE_NONE);
            if (es.cnt == 0) {
                if (absent == 0)
                    fprintf(fp, "  %s  无成绩记录（未录入 %d 条）\n", examname[k], ungraded);
                else
                    fprintf(fp, "  %s  无有效成绩（缺考 %d 条，未录入 %d 条）\n", examname[k], absent, ungraded);
            } else {
                fprintf(fp, "  %s  参评 %d  均分 %.2f  及格率 %.1f%%  不及格 %d 人次  缺考 %d 条  未录入 %d 条\n",
                        examname[k], es.cnt, es.avg, es.passrate, es.fail, absent, ungraded);
            }
        }

        fprintf(fp, "\n各课程（%s）：\n", examname[curexam]);
        for (i = 0; i < ncrs; i++) {
            cs = stat_course(i, curexam);
            absent = count_course_state(i, curexam, SCORE_ABSENT);
            ungraded = count_course_state(i, curexam, SCORE_NONE);
            if (cs.cnt == 0) {
                if (absent == 0)
                    fprintf(fp, "  %s  本场未录入（未录入 %d 条）\n", crs[i].name, ungraded);
                else
                    fprintf(fp, "  %s  本场无有效成绩（缺考 %d 条，未录入 %d 条）\n",
                            crs[i].name, absent, ungraded);
            } else {
                fprintf(fp, "  %s  均分 %.1f  及格率 %.1f%%  不及格 %d 人  缺考 %d 条  未录入 %d 条\n",
                        crs[i].name, cs.avg, cs.passrate, cs.fail, absent, ungraded);
            }
        }

        fprintf(fp, "\n不及格名单：\n");
        any = 0;
        for (i = 0; i < nstu; i++)
            for (j = 0; j < ncrs; j++) {
                s = get_score(stu[i].id, crs[j].id, curexam);
                if (s >= 0 && s < 60) {
                    fprintf(fp, "  %s %s  %s %.1f\n", stu[i].id,
                            stu[i].name, crs[j].name, s);
                    any = 1;
                }
            }
        if (any == 0) fprintf(fp, "  无\n");
        fclose(fp);
        printf("  √ 分析报告：%s\n", path);
    } else {
        printf("  × 无法创建 %s\n", path);
    }
    wait_enter();
}

/* ---------------- [11] AI 助手（规则版） ----------------
 * 原项目这一页会调用大模型：先路由，再用 C 把数据算成事实，最后让模型
 * 把事实说成人话。联网要用 socket / WinHTTP，超出大一上范围，所以这一版
 * 把"说成人话"那一步换成固定的模板句子 —— 数字仍然全部由 C 算出来，
 * 不猜、不编，这一点和原项目一样。 */
void page_ai(void)
{
    char q[128], word[16], g[16];
    int idx, i, j, n, fail, besti, worsti, worstc, e, absent, ungraded;
    int order[MAX_STUDENTS], rankv[MAX_STUDENTS];
    int r[1], cnt[1];
    double s, best, worst, wa, pred, half;
    struct fit f;
    struct stat st, cs;

    header("AI 助手（本地规则版）");
    if (role == ROLE_STUDENT) {
        printf("\n  学生身份可以问本人或班级统计，例如：\n");
        printf("    · 我的期中考考得怎么样       · 我的排名\n");
        printf("    · 我的趋势                   · 全班及格率多少\n");
        printf("    · 哪门课最难\n");
    } else {
        printf("\n  可以这样问：\n");
        printf("    · 田清扬期中考考得怎么样     · 田清扬排第几\n");
        printf("    · 谁不及格                   · 全班及格率多少\n");
        printf("    · 预测田清扬下次考多少分     · 哪门课最难\n");
    }
    printf("\n  你的问题 > ");
    read_line(q, sizeof(q));
    if (q[0] == '\0') return;

    /* 第一步：从问题里找出学生（实体抽取） */
    idx = -1;
    if (role == ROLE_STUDENT) {
        /* 取问题里命中的最长姓名/学号，再判断是不是绑定本人。
         * 例如本人叫“张三”、名单里还有“张三丰”，问“张三丰”时不能误当成本人。 */
        int hit = -1, hit_len = 0, mlen;
        for (i = 0; i < nstu; i++) {
            if (strstr(q, stu[i].name) != NULL) {
                mlen = (int)strlen(stu[i].name);
                if (mlen > hit_len) { hit_len = mlen; hit = i; }
            }
            if (strstr(q, stu[i].id) != NULL) {
                mlen = (int)strlen(stu[i].id);
                if (mlen > hit_len) { hit_len = mlen; hit = i; }
            }
        }
        if (hit >= 0 && hit != self_idx) {
            printf("\n  × 学生身份仅可查看本人信息，不能查询其他同学。\n");
            wait_enter();
            return;
        }
        if (hit == self_idx || strstr(q, "我") != NULL ||
            strstr(q, "本人") != NULL || strstr(q, "自己") != NULL)
            idx = self_idx;
    } else {
        for (i = 0; i < nstu; i++)
            if (strstr(q, stu[i].name) != NULL) { idx = i; break; }
        if (idx < 0)
            for (i = 0; i < nstu; i++)
                if (strstr(q, stu[i].id) != NULL) { idx = i; break; }
    }

    /* 问句里点了考试名（比如"期中考"）就以那一场为准，没点才用当前考试 */
    e = exam_in_question(q);
    if (e < 0) e = curexam;   /* 问句里没提考试，就用当前这一场 */

    printf("\n  -- 回答 --\n");

    /* 第二步：按关键词路由，数字由 C 现算 */
    if (idx >= 0 && (strstr(q, "预测") != NULL ||
                     strstr(q, "下次") != NULL ||
                     strstr(q, "趋势") != NULL)) {
        f = fit_student_trend(idx);
        if (f.n < 2) {
            printf("    %s 只有 %d 场有成绩，至少 2 场才能拟合趋势。\n",
                   stu[idx].name, f.n);
        } else {
            pred = f.a + f.b * (MAX_EXAMS + 1);
            if (pred > 100) pred = 100;
            if (pred < 0)   pred = 0;
            half = 1.96 * f.rmse;
            trend_word(f.b, word);
            printf("    %s 三次加权均分 %.2f / %.2f / %.2f，",
                   stu[idx].name, f.y[0], f.y[1], f.y[2]);
            printf("拟合 y = %.2f %s %.2f*x。\n",
                   f.a, f.b >= 0 ? "+" : "-", fabs(f.b));
            printf("    判定：%s（每场 %+.2f 分），预测第 4 次 %.2f 分", word, f.b, pred);
            if (f.rmse > 0.05)
                printf("，参考区间 %.1f ~ %.1f。\n", pred - half, pred + half);
            else
                printf("，三点共线，残差为 0。\n");
        }
    } else if (idx >= 0 && (strstr(q, "排名") != NULL ||
                        strstr(q, "第几") != NULL ||
                        strstr(q, "名次") != NULL)) {
        if (count_valid(stu[idx].id, e) == 0) {
            printf("    %s 的%s没有有效成绩，暂无排名。\n", stu[idx].name, examname[e]);
        } else if (!rank_ready(stu[idx].id, e)) {
            printf("    %s 的%s已录 %d/%d 门有效成绩，未排名（需所有科目都有有效成绩）。\n",
                   stu[idx].name, examname[e], count_valid(stu[idx].id, e), ncrs);
        } else {
            build_rank(order, rankv, e);
            rank_in_class(idx, e, r, cnt);
            printf("    %s 的%s加权均分 %.2f，年级第 %d（共 %d 人），班内第 %d（共 %d 人）。\n",
                   stu[idx].name, examname[e], weighted(stu[idx].id, e),
                   rankv[idx], nstu, r[0], cnt[0]);
        }
    } else if (idx >= 0) {
        /* 默认当"考得怎么样"处理：档案 + 排名 + 逐科 + 结论 + 三次均分
         * 这一段就是原项目那套本地分析引擎的骨架，只是不接大模型润色 */
        printf("    【学生档案】%s %s，%s，%s %s，%d 级\n",
               stu[idx].name, stu[idx].id, stu[idx].sex, stu[idx].major,
               stu[idx].cls, stu[idx].year);
        printf("    以下数据对应：%s（%s）\n", examname[e], examdate[e]);

        if (count_valid(stu[idx].id, e) == 0) {
            absent = count_student_state(idx, e, SCORE_ABSENT);
            ungraded = count_student_state(idx, e, SCORE_NONE);
            if (absent == 0)
                printf("    ▲ 这一场还没有成绩记录（未录入 %d 门）。\n", ungraded);
            else
                printf("    ▲ 这一场没有有效成绩（缺考 %d 门，未录入 %d 门）。\n", absent, ungraded);
        } else {
            if (!rank_ready(stu[idx].id, e)) {
                printf("    已录 %d/%d 门有效成绩：加权均分 %.2f，GPA %.2f，已获学分 %.1f / %.1f（未排名）。\n",
                       count_valid(stu[idx].id, e), ncrs,
                       weighted(stu[idx].id, e), gpa(stu[idx].id, e),
                       credit_earned(stu[idx].id, e), credit_total());
                printf("    所有科目都有有效成绩后才参与排名。\n");
            } else {
                printf("    学分加权平均分 %.2f，GPA %.2f，已获学分 %.1f / %.1f。\n",
                       weighted(stu[idx].id, e), gpa(stu[idx].id, e),
                       credit_earned(stu[idx].id, e), credit_total());
                build_rank(order, rankv, e);
                rank_in_class(idx, e, r, cnt);
                printf("    全年级排名第 %d / %d，班级排名第 %d / %d。\n",
                       rankv[idx], nstu, r[0], cnt[0]);
            }

            printf("    各科成绩：\n");
            fail = 0;
            besti = -1; worsti = -1;
            best = -1;  worst = 101;
            for (i = 0; i < ncrs; i++) {
                s = get_score(stu[idx].id, crs[i].id, e);
                if (s < 0) {
                    if (score_state(stu[idx].id, crs[i].id, e) == SCORE_ABSENT)
                        printf("    - %s：缺考\n", crs[i].name);
                    else
                        printf("    - %s：未录入\n", crs[i].name);
                    continue;
                }
                cs = stat_course(i, e);
                grade_text(s, g);
                printf("    - %s：%.1f 分（%s），课程均分 %.1f，%+.1f 分\n",
                       crs[i].name, s, g, cs.avg, s - cs.avg);
                if (s < 60) fail++;
                if (s > best)  { best = s;  besti = i; }
                if (s < worst) { worst = s; worsti = i; }
            }

            if (fail > 0)
                printf("    结论：有 %d 门不及格，最薄弱科目是%s（%.1f 分），存在学业预警风险。\n",
                       fail, crs[worsti].name, worst);
            else if (besti >= 0)
                printf("    结论：全部及格，最强科目是%s（%.1f 分）。\n",
                       crs[besti].name, best);

            printf("    三次考试加权均分：");
            for (i = 0; i < MAX_EXAMS; i++) {
                if (count_valid(stu[idx].id, i) == 0) {
                    absent = count_student_state(idx, i, SCORE_ABSENT);
                    ungraded = count_student_state(idx, i, SCORE_NONE);
                    if (absent == 0)
                        printf("%s 未录入", examname[i]);
                    else
                        printf("%s 无有效成绩（缺考 %d 门，未录入 %d 门）",
                               examname[i], absent, ungraded);
                } else {
                    printf("%s %.2f", examname[i], weighted(stu[idx].id, i));
                }
                if (i < MAX_EXAMS - 1) printf("，");
            }
            printf("。\n");
        }
    } else if (strstr(q, "谁") != NULL && strstr(q, "不及格") != NULL) {
        if (role == ROLE_STUDENT) {
            printf("    学生身份仅可查看本人信息，不显示其他同学的不及格名单。\n");
        } else {
            n = 0;
            printf("    %s不及格名单：\n", examname[e]);
            for (i = 0; i < nstu; i++)
                for (j = 0; j < ncrs; j++) {
                    s = get_score(stu[i].id, crs[j].id, e);
                    if (s >= 0 && s < 60) {
                        printf("      %s %s  %s %.1f\n", stu[i].id, stu[i].name,
                               crs[j].name, s);
                        n++;
                    }
                }
            if (n == 0) printf("      无\n");
            printf("    共 %d 人次。\n", n);
        }
    } else if (strstr(q, "及格率") != NULL ||
               strstr(q, "平均") != NULL ||
               strstr(q, "均分") != NULL) {
        st = stat_exam(e);
        absent = count_exam_state(e, SCORE_ABSENT);
        ungraded = count_exam_state(e, SCORE_NONE);
        if (st.cnt == 0) {
            if (absent == 0)
                printf("    %s还没有成绩记录（未录入 %d 条），算不出均分和及格率。\n",
                       examname[e], ungraded);
            else
                printf("    %s没有有效成绩（缺考 %d 条，未录入 %d 条），算不出均分和及格率。\n",
                       examname[e], absent, ungraded);
        } else {
            printf("    %s全班：参评 %d 人，均分 %.2f，及格率 %.1f%%，最高 %.1f，最低 %.1f；缺考 %d 条，未录入 %d 条。\n",
                   examname[e], st.cnt, st.avg, st.passrate, st.max, st.min, absent, ungraded);
        }
    } else if (strstr(q, "哪门") != NULL ||
               strstr(q, "最难") != NULL ||
               strstr(q, "最差") != NULL) {
        worstc = 0;
        wa = 101;
        for (i = 0; i < ncrs; i++) {
            cs = stat_course(i, e);
            if (cs.cnt > 0 && cs.avg < wa) { wa = cs.avg; worstc = i; }
        }
        if (wa < 101) {
            cs = stat_course(worstc, e);
            printf("    %s均分最低的是《%s》，%.2f 分（及格率 %.1f%%）。\n",
                   examname[e], crs[worstc].name, wa, cs.passrate);
        } else {
            printf("    这一场没有有效成绩，算不出来。\n");
        }
    } else {
        printf("    这台机器离线运行，我只会按规则回答上面列出的几类问题。\n");
        printf("    要自由对话得联网调大模型，那部分超出大一上的范围。\n");
    }
    wait_enter();
}

/* ---------------- [12] 切换考试 ---------------- */
void page_exam_switch(void)
{
    int e;
    header("切换考试");
    printf("\n  当前：%s（%s）\n", examname[curexam], examdate[curexam]);
    e = pick_exam("切换到：");
    if (e >= 0) {
        curexam = e;
        printf("  √ 已切换到 %s（%s）\n", examname[curexam], examdate[curexam]);
    }
    wait_enter();
}

/* ---------------- [13] 趋势预测 ---------------- */
void page_trend(void)
{
    char key[64], word[16], quality[64];
    char *h[7] = { "课程", "开学考", "期中考", "期末考", "斜率", "R2", "趋势" };
    char *cells[7];
    char n1[64], n2[16], n3[16], n4[16], n5[16], n6[16], n7[32];
    char grid[12][4];
    char axis[GRIDW + 4];
    int w[7] = { 16, 8, 8, 8, 8, 7, 11 };
    int a[7] = { 0, 1, 1, 1, 1, 1, 0 };
    int idx, i, e, k, row_i, col_i, pred_x, absent, ungraded;
    struct fit ft, cf;
    double pred, half, d, lo, hi, step, v, lo2, hi2;

    header("成绩趋势预测");
    printf("\n  ◆ 对三次考试的加权均分做最小二乘直线拟合，外推到第 4 场\n");
    if (role == ROLE_STUDENT) {
        /* 学生身份只能看已绑定的本人，不再读入姓名/学号 */
        idx = self_idx;
        printf("\n  ◆ 学生身份：仅显示本人趋势\n");
    } else {
        printf("\n  学号或姓名 > ");
        read_line(key, sizeof(key));
        if (key[0] == '\0') return;
        idx = find_student(key);
        if (idx < 0) {
            printf("\n  × 未找到「%s」\n", key);
            wait_enter();
            return;
        }
    }

    ft = fit_student_trend(idx);
    if (ft.n < 2) {
        printf("\n  ▲ %s 只有 %d 场有成绩，至少 2 场才能拟合\n", stu[idx].name, ft.n);
        wait_enter();
        return;
    }

    pred_x = MAX_EXAMS + 1;
    pred = ft.a + ft.b * pred_x;
    if (pred > 100) pred = 100;
    if (pred < 0)   pred = 0;
    half = 1.96 * ft.rmse;

    printf("\n  -- %s %s · %s 三次考试加权均分 --\n",
           stu[idx].name, stu[idx].id, stu[idx].cls);
    for (e = 0; e < MAX_EXAMS; e++) {
        if (ft.has[e] == 0) {
            absent = count_student_state(idx, e, SCORE_ABSENT);
            ungraded = count_student_state(idx, e, SCORE_NONE);
            if (absent == 0)
                printf("    %s  %s   未录入\n", examname[e], examdate[e]);
            else if (ungraded == 0)
                printf("    %s  %s   全部缺考\n", examname[e], examdate[e]);
            else
                printf("    %s  %s   缺考 %d 门，未录入 %d 门\n",
                       examname[e], examdate[e], absent, ungraded);
            continue;
        }
        printf("    ");
        print_left(examname[e], 8);
        printf("%s  %8.2f", examdate[e], ft.y[e]);
        if (e > 0 && ft.has[e - 1] == 1) {
            d = ft.y[e] - ft.y[e - 1];
            printf("    较上次 %+.2f", d);
        }
        printf("\n");
    }

    printf("\n  拟合函数   y = %.2f %s %.2f*x   （x = 1,2,3 对应三次考试）\n",
           ft.a, ft.b >= 0 ? "+" : "-", fabs(ft.b));
    printf("  斜率 b = %+.2f 分/场      R2 = %.3f      残差 %.2f\n",
           ft.b, ft.r2, ft.rmse);
    fit_quality(ft.r2, quality);
    printf("  %s\n", quality);

    trend_word(ft.b, word);
    printf("\n  趋势判定  %s（每场平均 %+.2f 分）\n", word, ft.b);
    printf("\n  预测第 %d 次考试（x = %d）：%6.2f 分\n", pred_x, pred_x, pred);
    if (ft.rmse > 0.05) {
        lo2 = pred - half;
        hi2 = pred + half;
        if (lo2 < 0)   lo2 = 0;
        if (hi2 > 100) hi2 = 100;
        printf("  参考区间  %.1f ~ %.1f（正负 1.96 倍残差）\n", lo2, hi2);
    } else {
        printf("  参考区间  三点完全共线，残差为 0\n");
    }
    printf("  说明：样本仅 %d 场，属小样本外推，仅供教学参考\n", ft.n);

    /* 字符网格图：12 行 4 列，第 4 列是预测点 */
    lo = 101; hi = -1;
    for (e = 0; e < MAX_EXAMS; e++) {
        if (ft.has[e] == 0) continue;
        if (ft.y[e] < lo) lo = ft.y[e];
        if (ft.y[e] > hi) hi = ft.y[e];
    }
    if (pred < lo) lo = pred;
    if (pred > hi) hi = pred;
    step = (hi - lo + 4) / 11.0;
    if (step < 0.5) step = 0.5;

    for (row_i = 0; row_i < 12; row_i++)
        for (col_i = 0; col_i < 4; col_i++)
            grid[row_i][col_i] = ' ';

    for (col_i = 0; col_i < 4; col_i++) {
        if (col_i < 3) {
            if (ft.has[col_i] == 0) continue;
            v = ft.y[col_i];
        } else {
            v = pred;
        }
        row_i = (int)((hi + step - v) / step);
        if (row_i < 0)  row_i = 0;
        if (row_i > 11) row_i = 11;
        if (col_i == 3) grid[row_i][col_i] = 'o';
        else            grid[row_i][col_i] = '*';
    }

    /* 画图：第 0-8 列留白，第 9 列是竖轴，之后 4 列 × 7 = 28 列（到第 37 列）
     * 每列 7 个字符宽，点打在格子正中（第 3 个字符），横轴和标签就都能对齐 */
    printf("\n");
    for (row_i = 0; row_i < 12; row_i++) {
        printf("  %6.1f |", hi + step - row_i * step);
        for (col_i = 0; col_i < 4; col_i++) {
            for (k = 0; k < 7; k++) {
                if (k == 3) printf("%c", grid[row_i][col_i]);
                else        printf(" ");
            }
        }
        printf("\n");
    }

    for (k = 0; k < GRIDW; k++) axis[k] = ' ';
    axis[GRIDW] = '\0';
    axis[9] = '+';
    for (k = 10; k < GRIDW; k++) axis[k] = '-';
    printf("%s\n", axis);

    for (k = 0; k < GRIDW; k++) axis[k] = ' ';
    put_at(axis, 10, examname[0]);
    put_at(axis, 17, examname[1]);
    put_at(axis, 24, examname[2]);
    put_at(axis, 32, "预测");
    printf("%s\n", axis);

    printf("          * 实际分数      o 预测值\n");

    /* 逐科趋势 */
    printf("\n  ◆ 各科趋势（同一套拟合法，逐科拟合）\n");
    border(w, 7, "+", "+", "+");
    row(h, w, a, 7);
    border(w, 7, "+", "+", "+");
    for (i = 0; i < ncrs; i++) {
        sprintf(n1, "%s", crs[i].name);
        for (e = 0; e < MAX_EXAMS; e++) {
            if (e == 0) score_state_text(stu[idx].id, crs[i].id, e, n2);
            if (e == 1) score_state_text(stu[idx].id, crs[i].id, e, n3);
            if (e == 2) score_state_text(stu[idx].id, crs[i].id, e, n4);
        }
        cf = fit_course_trend(idx, i);
        if (cf.n >= 2) {
            sprintf(n5, "%+.1f", cf.b);
            sprintf(n6, "%.2f", cf.r2);
            trend_word(cf.b, word);
            if (cf.r2 < 0.3) sprintf(n7, "%s*", word);
            else             sprintf(n7, "%s", word);
        } else {
            strcpy(n5, "-");
            strcpy(n6, "-");
            strcpy(n7, "数据不足");
        }
        cells[0] = n1; cells[1] = n2; cells[2] = n3; cells[3] = n4;
        cells[4] = n5; cells[5] = n6; cells[6] = n7;
        row(cells, w, a, 7);
    }
    border(w, 7, "+", "+", "+");
    printf("\n  斜率 > 0 表示逐场进步，< 0 表示退步；带 * 的科目 R2 < 0.3，方向仅供参考\n");
    wait_enter();
}

/* ---------------- [14] 课程管理 ---------------- */
void course_table(void)
{
    char *h[7] = { "课号", "课程名", "学分", "教师", "开学考", "期中考", "期末考" };
    char *cells[7];
    char n1[16], n2[64], n3[12], n4[64], n5[12], n6[12], n7[12];
    int w[7] = { 6, 16, 6, 12, 8, 8, 8 };
    int a[7] = { 0, 0, 1, 0, 1, 1, 1 };
    int i, k, e, cnt[MAX_EXAMS];

    border(w, 7, "+", "+", "+");
    row(h, w, a, 7);
    border(w, 7, "+", "+", "+");

    for (i = 0; i < ncrs; i++) {
        for (e = 0; e < MAX_EXAMS; e++) cnt[e] = 0;
        for (k = 0; k < nsc; k++)
            if (sc[k].sc >= 0 &&
                sc[k].exam >= 0 && sc[k].exam < MAX_EXAMS &&
                strcmp(sc[k].cid, crs[i].id) == 0)
                cnt[sc[k].exam]++;
        sprintf(n1, "%s", crs[i].id);
        sprintf(n2, "%s", crs[i].name);
        sprintf(n3, "%.1f", crs[i].credit);
        sprintf(n4, "%s", crs[i].teacher);
        sprintf(n5, "%d", cnt[0]);
        sprintf(n6, "%d", cnt[1]);
        sprintf(n7, "%d", cnt[2]);
        cells[0] = n1; cells[1] = n2; cells[2] = n3; cells[3] = n4;
        cells[4] = n5; cells[5] = n6; cells[6] = n7;
        row(cells, w, a, 7);
    }
    if (ncrs == 0) {
        printf("  |");
        print_left(" 暂无课程", 78);
        printf(" |\n");
    }
    border(w, 7, "+", "+", "+");
    printf("  （后三列是各场有效成绩条数，不含缺考和未录入，不是分数）\n");
}

/* 改课名：成绩表里存的是课号，所以只改一个名字，一条成绩都不用动 */
void course_rename(void)
{
    char key[64], name[32], buf[64];
    int c, i;

    printf("\n  要改哪门课？（课号或现课名）> ");
    read_line(key, sizeof(key));
    if (key[0] == '\0') return;
    c = find_course(key);
    if (c < 0) {
        printf("  × 未找到课程\n");
        wait_enter();
        return;
    }
    printf("  现课名：%s（%s）\n", crs[c].name, crs[c].id);
    if (input_text("  新课程名 > ", name, sizeof(name), 0) == 0) return;
    for (i = 0; i < ncrs; i++) {
        if (i != c && strcmp(crs[i].name, name) == 0) {
            printf("  × 课名「%s」已被 %s 占用\n", name, crs[i].id);
            wait_enter();
            return;
        }
    }
    strcpy(crs[c].name, name);
    dirty = 1;
    save_courses(DATA_DIR);
    printf("\n  √ 已改名为「%s」。成绩表存的是课号 %s，%d 条成绩一条都没动。\n",
           name, crs[c].id, nsc);
    printf("  按回车确认…");
    read_line(buf, sizeof(buf));
}

/* 新增课程 + 给全班补录这一门课的成绩 */
void course_add(void)
{
    char id[8], name[32], buf[32], credit[16], teacher[16], tip[80];
    int i, c, e, n = 0, skip = 0;
    double v;
    struct score_parse_result pr;

    if (ncrs >= MAX_COURSES) {
        printf("  × 已达到 %d 门上限\n", MAX_COURSES);
        wait_enter();
        return;
    }
    sprintf(tip, "\n  新课号（直接回车就用 C%02d）> ", ncrs + 1);
    if (input_text(tip, id, sizeof(id), 1) == 0) return;
    if (id[0] == '\0') sprintf(id, "C%02d", ncrs + 1);   /* 回车顺延下一个课号 */
    for (i = 0; i < ncrs; i++) {
        if (strcmp(crs[i].id, id) == 0) {
            printf("  × 课号 %s 已存在\n", id);
            wait_enter();
            return;
        }
    }
    if (input_text("  课程名 > ", name, sizeof(name), 0) == 0) return;
    for (i = 0; i < ncrs; i++) {
        if (strcmp(crs[i].name, name) == 0) {
            printf("  × 课名已被 %s 占用\n", crs[i].id);
            wait_enter();
            return;
        }
    }
    printf("  学分 > ");
    read_line(credit, sizeof(credit));
    if (is_number(credit) == 0 || to_double(credit) <= 0) {
        printf("  × 学分要填一个大于 0 的数字\n");
        wait_enter();
        return;
    }
    if (input_text("  任课教师 > ", teacher, sizeof(teacher), 1) == 0) return;

    c = ncrs;
    strcpy(crs[c].id, id);
    strcpy(crs[c].name, name);
    crs[c].credit = to_double(credit);
    strcpy(crs[c].teacher, teacher);
    ncrs++;
    dirty = 1;
    save_courses(DATA_DIR);
    printf("\n  √ 已新增《%s》，%.1f 学分\n", name, crs[c].credit);

    e = pick_exam("现在给全班录入这门课哪一场的成绩？");
    if (e < 0) {
        printf("  已跳过录入。这门课其他场次会显示为「未录入」。\n");
        wait_enter();
        return;
    }

    printf("\n  依次输入 %d 名学生的分数（回车跳过，-1 缺考，q 提前结束）：\n", nstu);
    for (i = 0; i < nstu; i++) {
        printf("    %s ", stu[i].id);
        print_left(stu[i].name, 10);
        printf("  > ");
        read_line(buf, sizeof(buf));
        if (inputeof == 1) break;
        if (buf[0] == 'q' || buf[0] == 'Q') break;
        if (buf[0] == '\0') { skip++; continue; }
        if (inputlong == 1) {
            printf("      × 输入过长，本条忽略\n");
            skip++;
            continue;
        }
        pr = parse_score(buf);
        if (pr.state != SCORE_VALUE && pr.state != SCORE_ABSENT) {
            printf("      × 「%s」不是合法分数（只收 0~100 或 -1），本条忽略\n", buf);
            skip++;
            continue;
        }
        v = pr.value;
        if (set_score(stu[i].id, crs[c].id, e, v) == 0) {
            printf("      × 成绩记录已满，本条忽略\n");
            skip++;
            continue;
        }
        n++;
    }
    save_scores(DATA_DIR);
    printf("\n  √ 已录入 %d 人，跳过 %d 人\n", n, skip);
    if (n < nstu) printf("    还有 %d 人未录入，可到 [8] 成绩录入 补\n", nstu - n);
    wait_enter();
}

void page_course_admin(void)
{
    char c[8];

    header("课程管理");
    course_table();
    printf("\n  [1] 修改科目名称   [2] 新增科目 + 批量录入   [0] 返回\n");
    printf("  > ");
    read_line(c, sizeof(c));
    if (c[0] == '1')      course_rename();
    else if (c[0] == '2') course_add();
}

/* ==========================================================================
 *  第六部分：主菜单与 main
 * ========================================================================== */

/* 菜单格：编号 + 名称，固定两段宽度并排四个 */
void menu_cell(char key[], char text[])
{
    printf("%-5s%-11s", key, text);
}

void show_menu(void)
{
    printf("\n");
    printf("  ======================================================================\n");
    printf("   学生成绩管理系统  大一上学期版  v0.0.1\n");
    printf("  ======================================================================\n");
    if (role == ROLE_TEACHER)
        printf("   当前身份：老师（全部功能）\n");
    else if (self_idx >= 0)
        printf("   当前身份：学生（仅查询功能）    本人：%s（%s）\n",
               stu[self_idx].name, stu[self_idx].id);
    else
        printf("   当前身份：学生（仅查询功能）\n");
    printf("   当前考试：%s（%s）   学生 %d 人 / 课程 %d 门 / 成绩 %d 条\n",
           examname[curexam], examdate[curexam], nstu, ncrs, nsc);
    printf("\n");
    if (role == ROLE_TEACHER) {
        /* 老师：完整的十四个功能 */
        printf("   ");
        menu_cell("[1]", "成绩查询");  menu_cell("[2]", "数据总览");
        menu_cell("[3]", "学生名单");  menu_cell("[4]", "学生档案");
        printf("\n   ");
        menu_cell("[5]", "成绩排名");  menu_cell("[6]", "课程分析");
        menu_cell("[7]", "不及格预警"); menu_cell("[8]", "成绩录入");
        printf("\n   ");
        menu_cell("[9]", "学生管理");  menu_cell("[10]", "报表导出");
        menu_cell("[11]", "AI 助手");  menu_cell("[12]", "切换考试");
        printf("\n   ");
        menu_cell("[13]", "趋势预测"); menu_cell("[14]", "课程管理");
        printf("\n\n");
        printf("   [15] 退出当前身份（返回身份选择）\n");
        printf("   [0] 保存并退出系统\n");
    } else {
        /* 学生：只显示对学生开放的查询类功能，[2][3][7] 及老师专属页不显示 */
        printf("   ");
        menu_cell("[1]", "成绩查询");  menu_cell("[4]", "学生档案");
        menu_cell("[5]", "成绩排名");  menu_cell("[6]", "课程分析");
        printf("\n   ");
        menu_cell("[11]", "AI 助手");  menu_cell("[12]", "切换考试");
        menu_cell("[13]", "趋势预测");
        printf("\n\n");
        printf("   [15] 退出当前身份（返回身份选择）\n");
        printf("   [0] 退出系统\n");
    }
    printf("  ----------------------------------------------------------------------\n");
}

/* 学生可用页面：[1] 成绩查询、[4] 学生档案、[5] 成绩排名、[6] 课程分析、
 * [11] AI 助手、[12] 切换考试、[13] 趋势预测，这些都是只读页面。
 * [2] 数据总览、[3] 学生名单、[7] 不及格预警不开放给学生；
 * [8] 成绩录入、[9] 学生管理、[10] 报表导出、[14] 课程管理仍为老师专属。 */
int is_query_page(int c)
{
    return c == 1 || c == 4 || c == 5 || c == 6 || c == 11 || c == 12 || c == 13;
}

/* 需要先确认学生本人学号的页面：[1] 成绩查询、[4] 学生档案、
 * [5] 成绩排名、[11] AI 助手、[13] 趋势预测。 */
int is_personal_page(int c)
{
    return c == 1 || c == 4 || c == 5 || c == 11 || c == 13;
}

/* 学生第一次进入个人相关页面前，先输入学号并记住本人下标。
 * 输入 0 返回菜单；查无此学号可重输；EOF 返回 -1 交给主循环收尾。
 * 这里没有密码：学号是学生自称的只读身份，不是账号级安全认证。 */
int bind_student_self(void)
{
    char buf[16];
    int idx;

    while (1) {
        printf("\n  请输入你的学号（仅查看本人信息，输入 0 返回菜单） > ");
        read_line(buf, sizeof(buf));
        if (inputeof == 1) return -1;
        if (strcmp(buf, "0") == 0) return -1;
        if (buf[0] == '\0') {
            printf("  × 学号不能为空，请重新输入。\n");
            continue;
        }
        idx = find_student_by_id(buf);
        if (idx < 0) {
            printf("  × 未找到学号「%s」，请重新输入。\n", buf);
            continue;
        }
        self_idx = idx;
        printf("  √ 已绑定本人：%s（%s），本次学生会话只显示你的信息。\n",
               stu[idx].name, stu[idx].id);
        return idx;
    }
}

/* 身份认证：进入系统后、主菜单最前面先选身份，不设账号密码。
 * 返回 ROLE_STUDENT 或 ROLE_TEACHER；选择 0 或输入结束返回 ROLE_NONE。 */
int choose_role(void)
{
    char buf[16];
    int r;

    while (1) {
        printf("\n");
        printf("  ======================================================================\n");
        printf("   学生成绩管理系统  大一上学期版  v0.0.1\n");
        printf("  ======================================================================\n");
        printf("   请选择身份：\n");
        printf("     [1] 学生（仅查询功能）\n");
        printf("     [2] 老师（全部功能）\n");
        printf("     [0] 退出\n");
        printf("  ----------------------------------------------------------------------\n");
        printf("\n   请输入身份编号（0-2） > ");
        read_line(buf, sizeof(buf));
        if (inputeof == 1) return ROLE_NONE;
        if (buf[0] == '\0') continue;
        r = parse_choice_int(buf, 0, 2);
        if (r < 0) {
            printf("\n   请输入有效的身份编号（0-2）。\n");
            continue;
        }
        return r;
    }
}

int main(void)
{
    char choice[16];
    int c;

    /* 数据目录固定为程序所在目录下的 data-lite（GBK 编码的 CSV），
     * 先读四张表；读不到就提示，不会崩 */
    load_exams(DATA_DIR);
    load_students(DATA_DIR);
    load_courses(DATA_DIR);
    load_scores(DATA_DIR);

    if (nstu == 0) {
        printf("\n  没有读到 data-lite/students.csv。\n");
        printf("  请把刚才双击的 exe 放回 grade-system 目录下运行，\n");
        printf("  也就是让 data-lite 目录和 bin 目录并排放在一起。\n");
        printf("  按回车退出…");
        read_line(choice, sizeof(choice));
        return 1;
    }

    while (1) {
        /* 选择身份。身份退出会把 role 清回 ROLE_NONE，再回到这里重选 */
        if (role == ROLE_NONE) {
            role = choose_role();
            if (role == ROLE_NONE) {
                if (inputeof == 1) printf("\n  输入已结束，自动退出。\n\n");
                return 0;
            }
        }
        if (inputeof == 1) {
            /* 学生只读，退出时不写文件；老师才保存 */
            if (role == ROLE_TEACHER) {
                save_all(DATA_DIR);
                printf("\n  输入已结束，自动保存退出。\n\n");
            } else {
                printf("\n  输入已结束，自动退出。\n\n");
            }
            return 0;
        }
        show_menu();
        printf("  ");
        read_line(choice, sizeof(choice));
        if (inputeof == 1) continue;              /* 交给循环顶部收尾 */
        if (choice[0] == '\0') continue;          /* 直接回车：重画菜单 */
        /* 只接受 0-15 的纯整数；+1、1.5、4294967297 等不再被当成合法编号 */
        c = parse_choice_int(choice, 0, 15);
        if (c < 0) {
            printf("\n   请输入功能编号（0-15）。\n");
            wait_enter();
            continue;
        }

        /* [15] 身份退出：回到身份选择页面，不结束程序。
         * 学生只读退出；老师离开当前身份前照常保存。 */
        if (c == 15) {
            if (role == ROLE_TEACHER) {
                save_all(DATA_DIR);
                printf("\n  已退出老师身份，数据已保存。\n\n");
            } else {
                printf("\n  已退出学生身份，请重新选择。\n\n");
            }
            role = ROLE_NONE;
            self_idx = -1;
            continue;
        }

        /* 权限兜底：学生即使手输了未开放或老师专属页面的编号，也不会进入对应页面 */
        if (c >= 1 && c <= 14 && role == ROLE_STUDENT && is_query_page(c) == 0) {
            printf("\n   当前身份是学生，只能使用查询功能。\n");
            wait_enter();
            continue;
        }

        /* 学生第一次打开涉及个人数据的页面时，绑定本人学号；退出身份时清空 */
        if (role == ROLE_STUDENT && is_personal_page(c) && self_idx < 0) {
            if (bind_student_self() < 0) continue;
        }

        switch (c) {
        case 1:  page_query();           break;
        case 2:  page_overview();        break;
        case 3:  page_student_list();    break;
        case 4:  page_student_detail();  break;
        case 5:  page_ranking();         break;
        case 6:  page_course_analysis(); break;
        case 7:  page_fail_warning();    break;
        case 8:  page_score_edit();      break;
        case 9:  page_student_admin();   break;
        case 10: page_export();          break;
        case 11: page_ai();              break;
        case 12: page_exam_switch();     break;
        case 13: page_trend();           break;
        case 14: page_course_admin();    break;
        case 0:
            if (role == ROLE_TEACHER) {
                save_all(DATA_DIR);
                printf("\n  已保存到 %s/ 目录，再见。\n\n", DATA_DIR);
            } else {
                printf("\n  已退出，再见。\n\n");
            }
            return 0;
        default:
            printf("\n   没有这个功能编号。\n");
            wait_enter();
        }
    }
}
