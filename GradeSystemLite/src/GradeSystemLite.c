#define _CRT_SECURE_NO_WARNINGS

#include <stdio.h>
#include <string.h>
#include <math.h>
#include <ctype.h>

/* Case-insensitive helpers (ASCII): English keywords and names should match
 * regardless of the letter case the user types. */
static char *ci_strstr(const char *hay, const char *needle)
{
    size_t nlen = strlen(needle), k;
    if (nlen == 0) return (char *)hay;
    for (; *hay; hay++) {
        k = 0;
        while (k < nlen && hay[k] &&
               tolower((unsigned char)hay[k]) == tolower((unsigned char)needle[k]))
            k++;
        if (k == nlen) return (char *)hay;
    }
    return NULL;
}

static int ci_strcmp(const char *a, const char *b)
{
    while (*a && *b) {
        int ca = tolower((unsigned char)*a), cb = tolower((unsigned char)*b);
        if (ca != cb) return ca - cb;
        a++; b++;
    }
    return (unsigned char)*a - (unsigned char)*b;
}

/* ---------------------------- Capacity limits ---------------------------- */
#define MAX_STUDENTS  500          /* at most 500 students */
#define MAX_COURSES    32          /* at most 32 courses */
#define MAX_EXAMS       3          /* exactly three exams */
#define MAX_SCORES  48000          /* upper bound of 500 * 32 * 3 = 48000 score records */
#define MAX_LINE      512          /* max bytes per CSV line */
#define MAX_FIELD      64          /* max bytes per field */

#define ROLE_NONE      0           /* no role selected yet */
#define ROLE_STUDENT   1           /* student: query functions only */
#define ROLE_TEACHER   2           /* teacher: full access */

/* Score states: pending / scored / absent; SCORE_INVALID only marks illegal input text */
#define SCORE_NONE     0
#define SCORE_VALUE    1
#define SCORE_ABSENT   2
#define SCORE_INVALID  3

#define DATA_DIR  "data-lite"      /* data directory: CSV files (plain ASCII) */

#define GRIDW  38                  /* total width of the trend chart: 9 margin columns + 4 columns * 7 */

/* ---------------------------- Data structures ---------------------------- */
struct student {
    char id[16];                   /* student ID */
    char name[32];                 /* name */
    char sex[8];                   /* gender */
    char major[32];                /* major */
    char cls[16];                  /* class */
    int  year;                     /* enrollment year */
};

struct course {
    char   id[8];                  /* course ID, e.g. C01 */
    char   name[32];               /* course name, renameable */
    double credit;                 /* credits, may include 0.5 */
    char   teacher[16];            /* teacher in charge */
};

/* One score record, located by the (student ID + course ID + exam index) triple.
 * Note it stores the course ID, not the name, so renaming a course never touches any score.
 */
struct score {
    char   sid[16];                /* student ID */
    char   cid[8];                 /* course ID */
    int    exam;                   /* 0=Opening 1=Midterm 2=Final */
    double sc;                     /* score; -1 means absent */
};

struct score_parse_result {
    int state;                     /* SCORE_NONE / VALUE / ABSENT / INVALID */
    double value;                  /* 0~100 or -1 when valid */
};

/* All results of one statistics pass (structs can be returned by value, no pointers needed) */
struct stat {
    int    cnt;                    /* number of valid scores */
    double avg;                    /* mean */
    double max;                    /* max */
    double min;                    /* min */
    double median;                 /* median */
    double stddev;                 /* standard deviation */
    double passrate;               /* pass rate (percent) */
    double excellentrate;          /* excellent rate (percent) */
    int    fail;                   /* fail count */
    int    excellent;              /* excellent count */
};

/* Result of one line fit: y = a + b * x, x = 1/2/3 for the three exams */
struct fit {
    double a;
    double b;
    double r2;                     /* coefficient of determination; closer to 1 means more line-like */
    double rmse;                   /* residual standard deviation */
    int    n;                      /* number of exams used in the fit */
    double y[MAX_EXAMS];           /* actual value per exam */
    int    has[MAX_EXAMS];         /* whether that exam has scores */
};

/* ---------------------------- Global data ---------------------------- */
struct student stu[MAX_STUDENTS];
int nstu = 0;

struct course crs[MAX_COURSES];
int ncrs = 0;

struct score sc[MAX_SCORES];
int nsc = 0;

char examname[MAX_EXAMS][16] = { "Opening", "Midterm", "Final" };
char examdate[MAX_EXAMS][16] = { "2026-09-05", "2026-10-24", "2026-11-28" };
char exammd[MAX_EXAMS][8]    = { "09-05", "10-24", "11-28" };

int curexam = 1;                   /* exam currently viewed, 0/1/2; defaults to Midterm (same as the original project) */
int dirty   = 0;                   /* whether data has been modified */
int inputeof = 0;                  /* whether input has ended (for redirected/piped input) */
int inputlong = 0;                 /* whether the last read_line discarded an over-long tail */
int role = ROLE_NONE;              /* current role: chosen at startup before the main menu */
int self_idx = -1;                 /* index of the student bound to this session; -1 when unbound */

/* Two statistics work buffers, kept global instead of on the stack:
 * One exam can hold up to MAX_SCORES school-wide records; one double array is 384 KB.
 * Inside functions, page [2] overview plus page [10] export could eat 700+ KB of stack,
 * and the default Windows stack is only 1 MB, causing mysterious crashes. Global is safe.
 */
double g_vals[MAX_SCORES];         /* collect scores to be analyzed */
double g_sort[MAX_SCORES];         /* sorting copy used inside calc_stat */

/* ==========================================================================
 * Part 1: small utility functions
 * ==========================================================================
 */

/* Half of a double-byte character: if the buffer keeps only the lead byte and the
 * trail byte was cut off, drop that lead byte too so no half character remains.
 * Complete double-byte pairs are left untouched.
 */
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

/* Trim leading/trailing spaces and tabs; inner spaces are kept. ASCII whitespace only. */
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

/* Common validation for text fields: reject empty strings, commas, vertical bars,
 * control characters and invalid bytes. Commas and '|' act as field separators in
 * CSV/exports, so plain text must not contain them.
 */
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

/* Dates must be YYYY-MM-DD and actually exist (including Feb 29 in leap years) */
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

/* Read one line: strip trailing \r \n and leading/trailing spaces/tabs, record whether
 * the line was over-long. fgets keeps the newline too - the most common pitfall.
 */
void read_line(char s[], int size)
{
    int n, ch, extra;
    inputlong = 0;
    if (fgets(s, size, stdin) == NULL) {
        /* Input has ended (Ctrl+Z at the keyboard, or a batch/pipe finished feeding data).
         * Set a flag so the main loop knows this is not 'the user pressed an empty Enter'.
         */
        s[0] = '\0';
        inputeof = 1;
        return;
    }
    n = (int)strlen(s);
    /* Key point: if the last character read is not a newline, the line may be longer than
     * the buffer. Drain the rest so it cannot shift into the next input. If the extra part
     * is only a newline/CR the buffer was exactly full, not over-long; only real extra
     * characters set inputlong.
     */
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

/* All text fields written back to CSV go through here: EOF returns 0; empty or illegal
 * text is re-prompted. allow_empty=1 means the field may stay blank (gender/major/class/
 * teacher/course ID, etc.).
 */
int input_text(char prompt[], char s[], int size, int allow_empty)
{
    while (1) {
        printf("%s", prompt);
        read_line(s, size);
        if (inputeof == 1) return 0;
        if (inputlong == 1) {
            printf("  x Input too long. Please re-enter.\n");
            continue;
        }
        if (s[0] == '\0') {
            if (allow_empty == 1) return 1;
            printf("  x Content cannot be empty. Please re-enter.\n");
            continue;
        }
        if (text_is_valid(s) == 0) {
            printf("  x Content must not contain commas, '|' or control characters. Please re-enter.\n");
            continue;
        }
        return 1;
    }
}

/* String to int: no atoi; accumulate digit by digit to see why '7' - '0' is 7 */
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

/* String to double: accumulate the integer part; divide fraction digits by 10, 100, 1000... */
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

/* Check whether a string is a valid number: sign and decimal point allowed, nothing else.
 * Scores must pass this gate first. Without it a stray letter would make to_double
 * return 0 for 'xyz' and silently store a zero - worse than not entering it at all.
 */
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

/* Strict integer parsing for menu/role numbers: pure decimal digits only, within [lo, hi].
 * Empty strings, signs, decimal points, letters, out-of-range and overflowing inputs return -1.
 */
int parse_choice_int(char s[], int lo, int hi)
{
    int i = 0, n = 0;
    if (s[0] == '\0') return -1;
    while (s[i] != '\0') {
        if (s[i] < '0' || s[i] > '9') return -1;
        n = n * 10 + (s[i] - '0');
        if (n > hi) return -1;            /* hi never exceeds 500, so checking the upper bound first cannot overflow */
        i++;
    }
    if (n < lo) return -1;
    return n;
}

/* Enrollment year: only 0 (unset) or a 4-digit year in 1900-2100; empty input is up to the caller */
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

/* Read enrollment year: empty Enter keeps *year, 0 means unset; EOF returns 0. */
int input_student_year(int *year)
{
    char buf[32];
    int y;

    while (1) {
        printf("  Enrollment year [now: %d; Enter to keep, 0 for unset] > ", *year);
        read_line(buf, sizeof(buf));
        if (inputeof) return 0;
        if (inputlong) {
            printf("  x Input too long. Please re-enter.\n");
            continue;
        }
        if (buf[0] == '\0') return 1;
        y = parse_year(buf);
        if (y < 0) {
            printf("  x Year must be 4 digits in 1900-2100, or 0 for unset. Please re-enter.\n");
            continue;
        }
        *year = y;
        return 1;
    }
}

/* The single entry point for parsing score text: decimal 0~100 or -1 (absent), at most
 * one decimal place. Empty means SCORE_NONE (pending); the only negative allowed is -1,
 * so -5 or 101 can never be clamped into a legal value. Manual entry, batch entry and
 * CSV loading all share these rules.
 */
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
    /* Raw values like 100.001 already exceed 100; reject first, no rounding tricks */
    if (intpart == 100 && fracnonzero == 1) return r;
    tenths = intpart * 10 + frac1;
    if (frac2 >= 5) tenths++;
    r.state = SCORE_VALUE;
    r.value = tenths / 10.0;
    return r;
}

/* Copy a field safely: write at most size-1 bytes and always terminate with '\0'.
 * Teachers may edit the CSV in Excel and overlong cells are common; a plain strcpy
 * into id[16] would smash the following fields.
 */
void copy_field(char dst[], int size, char src[])
{
    int i = 0;
    while (src[i] != '\0' && i < size - 1) {
        dst[i] = src[i];
        i++;
    }
    dst[i] = '\0';
}

/* For profile editing: empty Enter keeps the old value; '-' clears clearable fields; EOF returns 0. */
int edit_student_text(char label[], char dst[], int size, int allow_clear)
{
    char prompt[192], buf[64];

    if (allow_clear)
        sprintf(prompt, "  %s [now: %s; Enter to keep, - to clear] > ",
                label, dst[0] ? dst : "(empty)");
    else
        sprintf(prompt, "  %s [now: %s; Enter to keep] > ", label, dst);
    if (input_text(prompt, buf, size, 1) == 0) return 0;
    if (buf[0] == '\0') return 1;
    if (allow_clear && strcmp(buf, "-") == 0) buf[0] = '\0';
    copy_field(dst, size, buf);
    return 1;
}

/* Print left-aligned to a fixed width (pad with spaces by byte count) */
void print_left(char s[], int w)
{
    int len = (int)strlen(s), i;
    printf("%s", s);
    for (i = len; i < w; i++) printf(" ");
}

/* Print right-aligned to a fixed width (used for numbers) */
void print_right(char s[], int w)
{
    int len = (int)strlen(s), i;
    for (i = len; i < w; i++) printf(" ");
    printf("%s", s);
}

/* Place text at column 'start' of line (line must be pre-filled with spaces).
 * Only for coordinate-style drawing like the trend chart: with single-byte text,
 * start + strlen(text) is exactly the last column it occupies.
 */
void put_at(char line[], int start, char text[])
{
    int i;
    for (i = 0; text[i] != '\0'; i++) line[start + i] = text[i];
}

/* Draw a table border: w is each column width; l/mid/r are left corner, junction, right corner */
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

/* Draw one row: cells holds each cell's text; align[i]==1 means right-aligned */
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

/* Wait for Enter so information does not flash by */
void wait_enter(void)
{
    char s[8];
    printf("\n  Press Enter to continue...");
    read_line(s, sizeof(s));
}

/* Page header: the few lines on top of every page, one shared style */
void header(char title[])
{
    printf("\n");
    printf("  ==============================================================\n");
    printf("   %s        Current exam: %s (%s)\n", title, examname[curexam], examdate[curexam]);
    printf("   Students: %d   Courses: %d   Score records: %d\n", nstu, ncrs, nsc);
    printf("  ==============================================================\n");
}

/* score -> grade label */
void grade_text(double s, char out[])
{
    if (s >= 90)      strcpy(out, "Excellent");
    else if (s >= 80) strcpy(out, "Good");
    else if (s >= 70) strcpy(out, "Average");
    else if (s >= 60) strcpy(out, "Pass");
    else              strcpy(out, "Fail");
}

/* score -> grade point (4.0 scale, same conversion table as the original project) */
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
 * Part 2: CSV reading and writing
 * ==========================================================================
 */

/* Split a line "a,b,c" into f[0]=a f[1]=b f[2]=c and return the field count.
 * Hand-written split: each comma is replaced by the string terminator '\0'.
 */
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

/* Read students: id,name,sex,major,class,year */
void load_students(char dir[])
{
    char path[128], line[MAX_LINE], f[8][MAX_FIELD];
    FILE *fp;

    sprintf(path, "%s/students.csv", dir);
    fp = fopen(path, "r");
    if (fp == NULL) return;

    fgets(line, MAX_LINE, fp);          /* the first line is the header; read and discard */
    nstu = 0;
    while (fgets(line, MAX_LINE, fp) != NULL && nstu < MAX_STUDENTS) {
        if (split_line(line, f, 8) < 6) continue;
        /* Drop any row with an empty ID or name. An empty name is especially dangerous:
         * page [11] AI matches people with strstr(question, name), and strstr(x, "") always
         * matches, so one empty-named student would hijack every question.
         */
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

/* Read courses: id,name,credit,teacher */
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

/* Read scores: student_id,course_id,exam,score */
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
        /* The exam index must be 0/1/2. Without this check a row with exam=7 would make
         * page [14]'s cnt[exam]++ write outside the array.
         */
        if (is_number(f[2]) == 0) continue;
        e = to_int(f[2]);
        if (e < 0 || e >= MAX_EXAMS) continue;
        /* Blank score = pending (no record); -1 = absent; 0~100 = scored.
         * Illegal text is warned about and skipped; never clamp 101 or -5 into some other score.
         */
        pr = parse_score(f[3]);
        if (pr.state == SCORE_NONE) continue;
        if (pr.state == SCORE_INVALID) {
            printf("  x scores.csv line %d: invalid score, skipped: %s\n", lineno, f[3]);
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

/* Read exams: exam_id,name,exam_date - teachers can edit dates directly in Excel */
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
        /* Do not overwrite with an empty name or date: once examname[e] becomes empty,
         * strstr(question, "") in exam_in_question always matches and everything maps to exam 0.
         */
        if (f[1][0] == '\0' || f[2][0] == '\0') continue;
        if (date_is_valid(f[2]) == 0) continue;
        copy_field(examname[e], sizeof(examname[e]), f[1]);
        copy_field(examdate[e], sizeof(examdate[e]), f[2]);
        /* Extract "10-24" from "2026-10-24"; the table columns are too narrow for the year */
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
        printf("  x Cannot write %s\n", path);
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
 * Part 3: lookup and score access
 * ==========================================================================
 */

/* Find a student: exact ID first, then exact name, then name substring (case-insensitive) */
int find_student(char key[])
{
    int i;
    if (key[0] == '\0') return -1;
    for (i = 0; i < nstu; i++)
        if (strcmp(stu[i].id, key) == 0) return i;
    for (i = 0; i < nstu; i++)
        if (ci_strcmp(stu[i].name, key) == 0) return i;
    for (i = 0; i < nstu; i++)
        if (ci_strstr(stu[i].name, key) != NULL) return i;
    return -1;
}

/* Duplicate check by exact ID only: the ID is the unique key, never a name or fragment */
int find_student_by_id(char key[])
{
    int i;
    if (key[0] == '\0') return -1;
    for (i = 0; i < nstu; i++)
        if (strcmp(stu[i].id, key) == 0) return i;
    return -1;
}

/* Find a course: ID -> name -> name substring (case-insensitive) */
int find_course(char key[])
{
    int i;
    if (key[0] == '\0') return -1;
    for (i = 0; i < ncrs; i++)
        if (strcmp(crs[i].id, key) == 0) return i;
    for (i = 0; i < ncrs; i++)
        if (ci_strcmp(crs[i].name, key) == 0) return i;
    for (i = 0; i < ncrs; i++)
        if (ci_strstr(crs[i].name, key) != NULL) return i;
    return -1;
}

/* Get a score: return it if found, otherwise -1 */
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

/* Unified score state: valid score / absent / no record (pending).
 * get_score returns -1 for both absent and pending, so display code cannot rely on it alone.
 */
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

/* Text for tables and reports: scores keep one decimal; absent/pending get words, not just "-" */
void score_state_text(char sid[], char cid[], int exam, char out[])
{
    int st = score_state(sid, cid, exam);
    if (st == SCORE_ABSENT)      strcpy(out, "Absent");
    else if (st == SCORE_NONE)   strcpy(out, "Pending");
    else                         sprintf(out, "%.1f", get_score(sid, cid, exam));
}

/* Three display counters: cells in a given state for one student, one course, or a whole exam */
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

/* Legacy compatibility: anything other than 'no record' counts as a record (absent counts too) */
int score_recorded(char sid[], char cid[], int exam)
{
    return score_state(sid, cid, exam) != SCORE_NONE;
}

/* Number of valid scores this student has in one exam - did they take part at all */
int count_valid(char sid[], int exam)
{
    int i, n = 0;
    for (i = 0; i < nsc; i++)
        if (sc[i].exam == exam && strcmp(sc[i].sid, sid) == 0 && sc[i].sc >= 0)
            n++;
    return n;
}

/* Rank eligibility: every course in the current exam must have a valid score (0 is valid).
 * One absent or pending course means an incomplete record and no ranking; this is
 * distinct from count_valid==0 ('no valid scores').
 */
int rank_ready(char sid[], int exam)
{
    int i;
    if (ncrs <= 0) return 0;
    for (i = 0; i < ncrs; i++)
        if (score_state(sid, crs[i].id, exam) != SCORE_VALUE) return 0;
    return 1;
}

/* Write a score: update an existing record or append a new one. -1 means absent.
 * Returns 1 on success; returns 0 when the table is full and there is no old record to
 * update (no more silently pretending the write succeeded).
 */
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
 * Part 4: statistics, weighting, ranking, fitting
 * ==========================================================================
 */

/* Compute all statistics for a set of scores. The median needs sorting - hand-written
 * bubble sort instead of qsort (qsort needs function pointers, an advanced topic).
 */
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
    /* This used to be double t[MAX_STUDENTS], only 500 slots; a whole-exam school-wide
     * statistic can reach thousands of records and overflow the stack. Now a global work
     * buffer sized to MAX_SCORES.
     */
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

/* Statistics of one course in one exam */
struct stat stat_course(int cidx, int exam)
{
    double v[MAX_STUDENTS];
    int i, n = 0;
    for (i = 0; i < nsc; i++)
        if (sc[i].exam == exam &&
            strcmp(sc[i].cid, crs[cidx].id) == 0 &&
            sc[i].sc >= 0) {
            /* If the CSV duplicated the same student+course row, do not write past v[] */
            if (n < MAX_STUDENTS) v[n++] = sc[i].sc;
        }
    return calc_stat(v, n);
}

/* Statistics of all students in one exam */
struct stat stat_exam(int exam)
{
    int i, n = 0;
    for (i = 0; i < nsc; i++)
        if (sc[i].exam == exam && sc[i].sc >= 0)
            g_vals[n++] = sc[i].sc;
    return calc_stat(g_vals, n);
}

/* Credit-weighted mean: sum(score * credits) / sum(credits); absent courses excluded */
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

/* GPA for the given exam, credit-weighted */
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

/* Credits earned: only passed courses grant credits */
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

/* total credits */
double credit_total(void)
{
    double cr = 0;
    int i;
    for (i = 0; i < ncrs; i++) cr = cr + crs[i].credit;
    return cr;
}

/* Ranking: only students with valid scores in every course of the current exam rank.
 * order[] lists eligible students first (weighted mean descending), then unranked ones;
 * rankv[] holds the rank for eligible students (ties share a rank, next rank skips),
 * 0 for unranked. Returns the number of ranked students.
 */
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

/* In-class rank: cannot reuse the grade rank; recount among classmates.
 * The denominator is still the class size, but only eligible classmates are compared;
 * unranked students come last (r=total=0).
 */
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

/* Least-squares line fit y = a + b*x (x = 1/2/3).
 * Formula: b = (sum(xy) - sum(x)*sum(y)/n) / (sum(xx) - sum(x)*sum(x)/n), a = mean(y) - b*mean(x).
 * Why a line and not a curve: with only 3 points a quadratic passes all three (R2=1),
 * looking perfect but with zero predictive power - that is overfitting.
 */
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

/* Trend of this student's weighted means across the three exams */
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

/* Trend of this student's scores in one course across the three exams */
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

/* trend wording */
void trend_word(double b, char out[])
{
    if (b >= 0.5)       strcpy(out, "Steady rise");
    else if (b > -0.5)  strcpy(out, "Stable");
    else                strcpy(out, "Declining");
}

/* fit quality wording */
void fit_quality(double r2, char out[])
{
    if (r2 >= 0.8)      strcpy(out, "High fit: scores lie close to a line; trend is reliable");
    else if (r2 >= 0.5) strcpy(out, "Medium fit: direction reliable, some fluctuation");
    else                strcpy(out, "Low fit: irregular swings; trend is indicative only");
}

/* Pick an exam: accepts 1/2/3, exam name keywords, or an exam date.
 * Returns 0/1/2; -1 means the user backed out.
 */
int pick_exam(char title[])
{
    char s[64];
    int i;

    printf("\n  %s\n", title);
    printf("    [1] %s  [2] %s  [3] %s\n", examname[0], examname[1], examname[2]);
    printf("    (You can also type an exam name or date, e.g. %s; q to go back)\n", examdate[0]);
    printf("    > ");
    read_line(s, sizeof(s));
    if (s[0] == 'q' || s[0] == 'Q') return -1;
    if (s[0] == '\0') return curexam;
    i = parse_choice_int(s, 1, MAX_EXAMS);
    if (i >= 0) return i - 1;
    for (i = 0; i < MAX_EXAMS; i++)
        if (strcmp(s, examdate[i]) == 0) return i;
    if (ci_strstr(s, "opening") != NULL) return 0;
    if (ci_strstr(s, "midterm") != NULL) return 1;
    if (ci_strstr(s, "final") != NULL) return 2;
    printf("  x Input not recognized; use 1/2/3 or an exam name\n");
    return -2;
}

/* Does the question name a specific exam? Returns 0/1/2, or -1 if none mentioned.
 * Full names are checked first, then short keywords, so 'midterm exam scores' works too.
 */
int exam_in_question(char q[])
{
    int k;
    for (k = 0; k < MAX_EXAMS; k++)
        if (ci_strstr(q, examname[k]) != NULL) return k;
    if (ci_strstr(q, "opening") != NULL) return 0;
    if (ci_strstr(q, "midterm") != NULL) return 1;
    if (ci_strstr(q, "final") != NULL) return 2;
    return -1;
}

/* ==========================================================================
 * Part 5: the fourteen function pages
 * ==========================================================================
 */

/* ---------------- [1] Grade query ---------------- */
void page_query(void)
{
    char key[64], buf[32], g[16];
    char *h[7] = { "Course", "Credit", "Score", "Grade", "Crs avg", "Delta", "Mastery" };
    char *cells[7];
    char n1[64], n2[16], n3[16], n4[16], n5[16], n6[16], n7[64];
    int w[7] = { 16, 6, 8, 10, 9, 8, 14 };
    int a[7] = { 0, 1, 1, 0, 1, 1, 0 };
    int idx, e, i, bars, t;
    double s, wt, total, earned;
    int fail, missing, ungraded;
    int r[1], cnt[1];
    int order[MAX_STUDENTS], rankv[MAX_STUDENTS];
    struct stat cs;

    header("Grades");
    if (role == ROLE_STUDENT) {
        /* student role only sees the bound self; no name/ID prompt */
        idx = self_idx;
        printf("\n  * Student role: showing your own scores only\n");
    } else {
        printf("\n  Enter student ID or name > ");
        read_line(key, sizeof(key));
        if (key[0] == '\0') return;

        idx = find_student(key);
        if (idx < 0) {
            printf("\n  x \"%s\" not found\n", key);
            if (nstu > 0) {
                printf("    ID example: %s    Name example: %s\n", stu[0].id, stu[0].name);
            }
            wait_enter();
            return;
        }
    }

    /* show the three weighted means first, so you can see how many exams were taken */
    printf("\n  %s (%s - %s)\n", stu[idx].name, stu[idx].id, stu[idx].cls);
    for (e = 0; e < MAX_EXAMS; e++) {
        if (count_valid(stu[idx].id, e) == 0) {
            missing = count_student_state(idx, e, SCORE_ABSENT);
            ungraded = count_student_state(idx, e, SCORE_NONE);
            if (missing == 0)
                printf("    %s  %s  no score records (%d pending)\n", examname[e], examdate[e], ungraded);
            else
                printf("    %s  %s  no valid scores (absent %d, pending %d)\n",
                       examname[e], examdate[e], missing, ungraded);
        } else {
            printf("    %s  %s  weighted mean %6.2f\n",
                   examname[e], examdate[e], weighted(stu[idx].id, e));
        }
    }

    e = pick_exam("Select which exam's report to view:");
    if (e < 0) return;

    while (1) {
        if (count_valid(stu[idx].id, e) == 0) {
            missing = count_student_state(idx, e, SCORE_ABSENT);
            ungraded = count_student_state(idx, e, SCORE_NONE);
            printf("\n  ! %s has no valid scores for %s (absent %d, pending %d)\n",
                   stu[idx].name, examname[e], missing, ungraded);
        } else {
            wt = weighted(stu[idx].id, e);
            total = credit_total();
            printf("\n  -- %s - %s - %s report --\n",
                   stu[idx].name, stu[idx].id, examname[e]);
            if (rank_ready(stu[idx].id, e)) {
                printf("  Overall %.2f", wt);
                rank_in_class(idx, e, r, cnt);
                build_rank(order, rankv, e);
                printf("    In class %d/%d    Grade %d/%d\n", r[0], cnt[0], rankv[idx], nstu);
            } else {
                printf("  %d/%d valid scores entered, weighted mean %.2f (unranked)\n",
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
                        strcpy(n3, "Absent");
                        missing++;
                    } else {
                        strcpy(n3, "Pending");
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
                printf("  ! %d failed courses this exam", fail);
                if (missing > 0)  printf("  - absent %d", missing);
                if (ungraded > 0) printf("  - pending %d", ungraded);
                printf("\n");
            } else if (missing > 0 || ungraded > 0) {
                printf("  ! No fails, but");
                if (missing > 0)  printf(" absent %d", missing);
                if (ungraded > 0) printf(" pending %d", ungraded);
                printf("\n");
            } else {
                printf("  OK All courses passed; credits earned %.1f / %.1f\n", earned, total);
            }
        }

        printf("\n  View another exam? (y/N) > ");
        read_line(buf, sizeof(buf));
        if (buf[0] != 'y' && buf[0] != 'Y') break;
        e = pick_exam("Switch to which exam:");
        if (e < 0) break;
    }
}

/* ---------------- [2] Data overview ---------------- */
void page_overview(void)
{
    char b[32], c1[32], c2[16], c3[16], c4[16], c5[16], c6[32];
    char n1[64], n2[16], n3[16], n4[16], n5[16], n6[16], n7[32];
    char *h[7] = { "Course", "Credit", "Mean", "Max", "Min", "Pass%", "Fail" };
    char *h2[6] = { "Exam", "Count", "Mean", "Pass%", "Fail", "Trend" };
    char *cells[7];
    int w[7] = { 16, 8, 8, 8, 8, 9, 12 };
    int a[7] = { 0, 1, 1, 1, 1, 1, 1 };
    int w2[6] = { 14, 8, 10, 10, 10, 20 };
    int a2[6] = { 0, 1, 1, 1, 1, 0 };
    char *h3[3] = { "Class", "Count", "Wtd avg" };
    int w3[3] = { 16, 8, 12 };
    int a3[3] = { 0, 1, 1 };
    int i, j, k, m, n, miss, fail, excel, bars, ungraded, absent, un;
    struct stat st, es, open_st, final_st, cs;
    char cls[32][16];
    int ncls = 0, found, ccnt, vcnt;
    double cavg, sum;

    header("Overview");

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
    sprintf(b, "%d", nstu);           print_left(b, 8); print_left("Students", 8);
    printf(" | ");
    sprintf(b, "%d", ncrs);           print_left(b, 8); print_left("Courses", 8);
    printf(" | ");
    if (n > 0) sprintf(b, "%.2f", st.avg);
    else       strcpy(b, "-");
    print_left(b, 8); print_left("Overall", 8);
    printf(" | ");
    if (n > 0) sprintf(b, "%.1f%%", st.passrate);
    else       strcpy(b, "-");
    print_left(b, 8); print_left("Pass%", 8);
    printf(" |\n");
    printf("  +------------------+------------------+------------------+------------------+\n");
    ungraded = count_exam_state(curexam, SCORE_NONE);
    if (n > 0)
        printf("  Valid records this exam: %d (absent %d, pending %d) - Fail: %d - Excellent: %d - Std dev %.2f\n",
               n, miss, ungraded, fail, excel, st.stddev);
    else
        printf("  Valid records this exam: %d (absent %d, pending %d) - Fail: %d - Excellent: %d - Std dev -\n",
               n, miss, ungraded, fail, excel);

    /* trend across the three exams */
    printf("\n  * Trend across the three exams\n");
    border(w2, 6, "+", "+", "+");
    row(h2, w2, a2, 6);
    border(w2, 6, "+", "+", "+");
    for (k = 0; k < MAX_EXAMS; k++) {
        es = stat_exam(k);
        strcpy(c1, examname[k]);
        strcat(c1, " ");
        strcat(c1, exammd[k]);
        if (es.cnt == 0) {
            /* when an exam has no valid scores, do not print 0.00 as 'mean 0'; keep absent and pending apart */
            absent = count_exam_state(k, SCORE_ABSENT);
            un = count_exam_state(k, SCORE_NONE);
            strcpy(c2, "0");
            strcpy(c3, "-");
            strcpy(c4, "-");
            strcpy(c5, "-");
            if (absent == 0)       strcpy(c6, "Not held");
            else if (un == 0)      strcpy(c6, "All absent");
            else                   sprintf(c6, "Abs%d NA%d", absent, un);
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
        printf("  %s %.2f -> %s %.2f, overall %+.2f pts\n",
               examname[0], open_st.avg, examname[MAX_EXAMS - 1], final_st.avg,
               final_st.avg - open_st.avg);
    } else {
        printf("  (Not all three exams have scores yet; overall change unavailable)\n");
    }

    /* course statistics */
    printf("\n  * Course statistics (%s)\n", examname[curexam]);
    border(w, 7, "+", "+", "+");
    row(h, w, a, 7);
    border(w, 7, "+", "+", "+");
    for (i = 0; i < ncrs; i++) {
        cs = stat_course(i, curexam);
        sprintf(n1, "%s", crs[i].name);
        sprintf(n2, "%.1f", crs[i].credit);
        if (cs.cnt == 0) {
            /* this course has no scores for this exam (new course, or nothing entered) - never show 0 */
            strcpy(n3, "-"); strcpy(n4, "-"); strcpy(n5, "-");
            strcpy(n6, "-");
            absent = count_course_state(i, curexam, SCORE_ABSENT);
            un = count_course_state(i, curexam, SCORE_NONE);
            if (absent == 0) strcpy(n7, "Pending");
            else sprintf(n7, "Abs%d NA%d", absent, un);
        } else {
            sprintf(n3, "%.2f", cs.avg);
            sprintf(n4, "%.1f", cs.max);
            sprintf(n5, "%.1f", cs.min);
            sprintf(n6, "%.1f%%", cs.passrate);
            sprintf(n7, "%d", cs.fail);
        }
        cells[0] = n1; cells[1] = n2; cells[2] = n3; cells[3] = n4;
        cells[4] = n5; cells[5] = n6; cells[6] = n7;
        row(cells, w, a, 7);
    }
    border(w, 7, "+", "+", "+");

    /* class comparison: collect the classes first, then compute per class */
    for (i = 0; i < nstu && ncls < 32; i++) {
        found = 0;
        for (j = 0; j < ncls; j++)
            if (strcmp(cls[j], stu[i].cls) == 0) { found = 1; break; }
        if (found == 0) {
            strcpy(cls[ncls], stu[i].cls);
            ncls++;
        }
    }
    printf("\n  * Class comparison\n");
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

    printf("\n  ! %d fail records in total; see [7] Fail alert\n", fail);
    wait_enter();
}

/* ---------------- [3] Student roster ---------------- */
void page_student_list(void)
{
    int order[MAX_STUDENTS], rankv[MAX_STUDENTS];
    char *h[7] = { "ID", "Name", "Gender", "Class", "Wtd avg", "GPA", "Rank" };
    char *cells[7];
    char n1[64], n2[64], n3[16], n4[64], n5[16], n6[16], n7[16];
    int w[7] = { 13, 10, 6, 14, 10, 7, 6 };
    int a[7] = { 0, 0, 1, 0, 1, 1, 1 };
    int i, s;

    header("Roster");
    s = build_rank(order, rankv, curexam);

    printf("\n  %d students in total, %d ranked (current exam: %s)\n",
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
            strcpy(n5, "No scores");
            strcpy(n6, "-");
            strcpy(n7, "-");
        } else {
            sprintf(n5, "%.1f", weighted(stu[s].id, curexam));
            sprintf(n6, "%.2f", gpa(stu[s].id, curexam));
            if (rankv[s] > 0) sprintf(n7, "%d", rankv[s]);
            else strcpy(n7, "Unranked");
        }
        cells[0] = n1; cells[1] = n2; cells[2] = n3; cells[3] = n4;
        cells[4] = n5; cells[5] = n6; cells[6] = n7;
        row(cells, w, a, 7);
    }
    border(w, 7, "+", "+", "+");
    wait_enter();
}

/* ---------------- [4] Student profile ---------------- */
void page_student_detail(void)
{
    char key[64];
    char *h[5] = { "Course", "Opening", "Midterm", "Final", "Credit" };
    char *cells[5];
    char n1[64], n2[16], n3[16], n4[16], n5[16];
    int w[5] = { 16, 10, 10, 10, 8 };
    int a[5] = { 0, 1, 1, 1, 1 };
    int idx, i, e, fail, missing, ungraded;
    int r[1], cnt[1];
    double s;

    header("Profile");
    if (role == ROLE_STUDENT) {
        /* student role only sees the bound self; no name/ID prompt */
        idx = self_idx;
        printf("\n  * Student role: showing your own profile only\n");
    } else {
        printf("\n  Enter student ID or name > ");
        read_line(key, sizeof(key));
        if (key[0] == '\0') return;
        idx = find_student(key);
        if (idx < 0) {
            printf("\n  x \"%s\" not found\n", key);
            wait_enter();
            return;
        }
    }

    printf("\n  -- Basic info --\n");
    printf("    ID %s    Name %s    Gender %s\n",
           stu[idx].id, stu[idx].name, stu[idx].sex);
    printf("    Major %s    Class %s    Enrolled %d\n",
           stu[idx].major, stu[idx].cls, stu[idx].year);

    printf("\n  -- Overview of three exams --\n");
    for (e = 0; e < MAX_EXAMS; e++) {
        if (count_valid(stu[idx].id, e) == 0) {
            missing = count_student_state(idx, e, SCORE_ABSENT);
            ungraded = count_student_state(idx, e, SCORE_NONE);
            if (missing == 0)
                printf("    %s  no score records (%d pending)\n", examname[e], ungraded);
            else
                printf("    %s  no valid scores (absent %d, pending %d)\n",
                       examname[e], missing, ungraded);
        } else if (!rank_ready(stu[idx].id, e)) {
            printf("    %s  %d/%d valid scores entered, unranked\n",
                   examname[e], count_valid(stu[idx].id, e), ncrs);
        } else {
            rank_in_class(idx, e, r, cnt);
            printf("    %s  Wtd avg %6.2f  GPA %.2f  Credits earned %.1f  In class %d/%d\n",
                   examname[e], weighted(stu[idx].id, e), gpa(stu[idx].id, e),
                   credit_earned(stu[idx].id, e), r[0], cnt[0]);
        }
    }

    printf("\n  -- Scores by course across three exams --\n");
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

    printf("\n  -- Conclusion for current exam (%s) --\n", examname[curexam]);
    fail = 0; missing = 0; ungraded = 0;
    for (i = 0; i < ncrs; i++) {
        s = get_score(stu[idx].id, crs[i].id, curexam);
        if (s < 0) {
            if (score_state(stu[idx].id, crs[i].id, curexam) == SCORE_ABSENT) missing++;
            else ungraded++;
        } else if (s < 60) {
            fail++;
            printf("    Fail: %s %.1f\n", crs[i].name, s);
        }
    }
    printf("    Fail %d - Absent %d - Pending %d - Credits earned %.1f / %.1f\n",
           fail, missing, ungraded,
           credit_earned(stu[idx].id, curexam), credit_total());
    wait_enter();
}

/* ---------------- [5] Ranking ---------------- */
void page_ranking(void)
{
    int order[MAX_STUDENTS], rankv[MAX_STUDENTS];
    char *h[7] = { "Rank", "ID", "Name", "Class", "Mean", "GPA", "Rating" };
    char *cells[7];
    char n1[8], n2[16], n3[64], n4[64], n5[12], n6[12], n7[40];
    char buf[32];
    int w[7] = { 6, 13, 10, 14, 10, 8, 26 };
    int a[7] = { 1, 0, 0, 0, 1, 1, 0 };
    int i, s, k, top, stars;
    double wt;

    header("Ranking");
    build_rank(order, rankv, curexam);

    if (role == ROLE_STUDENT) {
        /* students see only their own rank: no top-N prompt, the result array holds just the self */
        printf("\n  * Student role: showing your own rank only, not other students.\n");
        top = 1;
        order[0] = self_idx;
    } else {
        while (1) {
            printf("\n  Show top how many? (Enter for all %d) > ", nstu);
            read_line(buf, sizeof(buf));
            if (inputeof == 1) return;
            if (buf[0] == '\0') {
                top = nstu;
                break;
            }
            top = parse_choice_int(buf, 1, nstu);
            if (top >= 0) break;
            printf("  x Please enter an integer 1-%d, or press Enter for all.\n", nstu);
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
            strcpy(n5, "No scores");
            strcpy(n6, "-");
            strcpy(n7, "Not rated");
        } else if (rankv[s] == 0) {
            strcpy(n1, "-");
            sprintf(n5, "%.1f", weighted(stu[s].id, curexam));
            sprintf(n6, "%.2f", gpa(stu[s].id, curexam));
            strcpy(n7, "Unranked");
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

/* ---------------- [6] Course analysis ---------------- */
void page_course_analysis(void)
{
    char key[64];
    char *segname[5] = { "90-100 Excellent", "80-89 Good", "70-79 Average",
                         "60-69 Pass", "0-59 Fail" };
    int seg[5];
    int c, i, k, e, n, j, t, cnt, total, absent, ungraded;
    struct stat st;
    int ord[MAX_STUDENTS];
    double s;

    header("Courses");
    printf("\n  Available courses:\n    ");
    for (i = 0; i < ncrs; i++)
        printf("%s(%s)  ", crs[i].name, crs[i].id);
    printf("\n\n  Enter course name or ID > ");
    read_line(key, sizeof(key));
    if (key[0] == '\0') return;

    c = find_course(key);
    if (c < 0) {
        printf("\n  x Course not found: %s\n", key);
        wait_enter();
        return;
    }

    st = stat_course(c, curexam);
    if (st.cnt == 0) {
        /* A new course may have scores for only some exams; that differs from 'took it but all
         * failed'. Never fake a 0 mean, so give it a dedicated empty state.
         */
        absent = count_course_state(c, curexam, SCORE_ABSENT);
        ungraded = count_course_state(c, curexam, SCORE_NONE);
        if (absent == 0)
            printf("\n  ! %s has no score records for %s (%d pending)\n",
                   crs[c].name, examname[curexam], ungraded);
        else
            printf("\n  ! %s has no valid scores for %s (absent %d, pending %d)\n",
                   crs[c].name, examname[curexam], absent, ungraded);
        printf("    Valid score counts per exam: ");
        total = 0;
        for (e = 0; e < MAX_EXAMS; e++) {
            cnt = 0;
            for (k = 0; k < nsc; k++)
                if (sc[k].exam == e &&
                    strcmp(sc[k].cid, crs[c].id) == 0 &&
                    sc[k].sc >= 0)
                    cnt++;
            total = total + cnt;
            printf("%s %d  ", examname[e], cnt);
        }
        if (total == 0) printf("(no valid scores at all yet)");
        printf("\n    Use [12] Switch exam to view, or [8] Score entry to fill in\n");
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

    printf("\n  %s (%s - %.1f credits - %s)\n",
           crs[c].name, crs[c].id, crs[c].credit, crs[c].teacher);
    printf("  ------------------------------------------------------------\n");
    printf("  Count %d    Mean %.2f    Median %.1f\n", st.cnt, st.avg, st.median);
    printf("  Max %.1f    Min %.1f    Std dev %.2f\n", st.max, st.min, st.stddev);
    printf("  Pass rate %.1f%%    Excellent rate %.1f%%    Fail %d\n\n",
           st.passrate, st.excellentrate, st.fail);

    absent = count_course_state(c, curexam, SCORE_ABSENT);
    ungraded = count_course_state(c, curexam, SCORE_NONE);
    printf("  Status: valid %d - absent %d - pending %d\n\n", st.cnt, absent, ungraded);
    printf("  * Score distribution\n\n");
    for (i = 0; i < 5; i++) {
        printf("  ");
        print_left(segname[i], 18);
        for (k = 0; k < seg[i]; k++) printf("#");
        printf(" %d (%.1f%%)\n", seg[i], st.cnt ? seg[i] * 100.0 / st.cnt : 0.0);
    }

    if (role == ROLE_TEACHER) {
        /* top 5 of this course: bubble-sort student indices by this course's score */
        n = 0;
        for (i = 0; i < nstu; i++) ord[n++] = i;
        for (i = 0; i < n - 1; i++)
            for (j = i + 1; j < n; j++)
                if (get_score(stu[ord[j]].id, crs[c].id, curexam) >
                    get_score(stu[ord[i]].id, crs[c].id, curexam)) {
                    t = ord[i]; ord[i] = ord[j]; ord[j] = t;
                }
        printf("\n  * Top 5 in this course: ");
        for (i = 0; i < n && i < 5; i++) {
            s = get_score(stu[ord[i]].id, crs[c].id, curexam);
            if (s < 0) continue;
            printf("%s(%.0f)  ", stu[ord[i]].name, s);
        }
        printf("\n");
    } else {
        printf("\n  * Student role sees course stats only, not other students' names.\n");
    }
    wait_enter();
}

/* ---------------- [7] Fail alert ---------------- */
void page_fail_warning(void)
{
    char *h[6] = { "ID", "Name", "Class", "Course", "Score", "Advice" };
    char *cells[6];
    char n1[64], n2[64], n3[64], n4[64], n5[12], n6[32];
    int w[6] = { 13, 10, 14, 16, 8, 24 };
    int a[6] = { 0, 0, 0, 0, 1, 0 };
    int i, j, total = 0, nfail_stu = 0, any;
    double s;

    header("Fail alert");
    printf("\n  ! The following students have fail records (%s)\n", examname[curexam]);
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
            if (s < 45) strcpy(n6, "Meet parents + retake");
            else        strcpy(n6, "Schedule retake");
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
        print_left(" No fail records in any course", 72);
        printf(" |\n");
    }
    border(w, 6, "+", "+", "+");
    printf("\n  %d fail records in total, involving %d students\n", total, nfail_stu);
    wait_enter();
}

/* ---------------- [8] Score entry ---------------- */
void page_score_edit(void)
{
    char key[64], buf[32], oldtxt[16], g[16];
    int idx, e, i, n = 0, skip = 0, quit = 0;
    double v, old;
    struct score_parse_result pr;

    header("Score entry");
    printf("\n  Student ID or name > ");
    read_line(key, sizeof(key));
    if (key[0] == '\0') return;
    idx = find_student(key);
    if (idx < 0) {
        printf("\n  x Student not found\n");
        wait_enter();
        return;
    }

    printf("\n  Selected: %s (%s, %s)\n", stu[idx].name, stu[idx].id, stu[idx].cls);
    if (count_valid(stu[idx].id, curexam) == 0)
        printf("  No valid scores for current exam (%s); no weighted mean yet\n", examname[curexam]);
    else
        printf("  Current (%s) weighted mean %.2f\n", examname[curexam],
               weighted(stu[idx].id, curexam));

    e = pick_exam("Select which exam to enter scores for:");
    if (e < 0) return;

    printf("\n  Enter scores course by course (Enter to skip, -1 for absent, q to finish early):\n");
    for (i = 0; i < ncrs; i++) {
        old = get_score(stu[idx].id, crs[i].id, e);
        if (old < 0) {
            if (score_state(stu[idx].id, crs[i].id, e) == SCORE_ABSENT)
                strcpy(oldtxt, "Absent");
            else
                strcpy(oldtxt, "Pending");
        } else sprintf(oldtxt, "%.1f", old);
        quit = 0;
        while (1) {
            printf("    ");
            print_left(crs[i].name, 16);
            printf("%s  [ now %s ]  new score > ", crs[i].id, oldtxt);
            read_line(buf, sizeof(buf));
            if (inputeof == 1) { quit = 1; break; }
            if (buf[0] == 'q' || buf[0] == 'Q') { quit = 1; break; }
            if (buf[0] == '\0') { skip++; break; }
            if (inputlong == 1) {
                printf("           x Input too long; re-enter this course\n");
                continue;
            }
            pr = parse_score(buf);
            if (pr.state != SCORE_VALUE && pr.state != SCORE_ABSENT) {
                printf("           x \"%s\" is not a valid score (0~100 or -1 only); re-enter this course\n", buf);
                continue;
            }
            if (set_score(stu[idx].id, crs[i].id, e, pr.value) == 0) {
                printf("           x Score table full; cannot write this course\n");
                skip++;
                break;
            }
            v = pr.value;
            n++;
            grade_text(v, g);
            printf("           OK Recorded %.1f (%s)\n", v, pr.state == SCORE_ABSENT ? "Absent" : g);
            break;
        }
        if (quit == 1) break;
    }

    printf("\n");
    if (n > 0) {
        save_all(DATA_DIR);
        printf("  OK Entered %d courses, saved to %s/scores.csv (skipped %d)\n", n, DATA_DIR, skip);
        if (count_valid(stu[idx].id, e) == 0)
            printf("    %s has no valid scores for %s; weighted mean is -\n", stu[idx].name, examname[e]);
        else
            printf("    %s weighted mean for %s: %.2f\n", stu[idx].name, examname[e],
                   weighted(stu[idx].id, e));
    } else {
        printf("  No changes made\n");
    }
    wait_enter();
}

/* ---------------- [9] Student management: add / delete / edit ---------------- */
void page_student_admin(void)
{
    char c[8], buf[64];
    int i, idx, k, j;

    header("Students");
    printf("\n  [1] Add student   [2] Delete student   [3] Edit profile   [0] Back\n");
    printf("  > ");
    read_line(c, sizeof(c));

    if (c[0] == '1') {
        struct student snew;

        if (nstu >= MAX_STUDENTS) {
            printf("\n  x Student limit of %d reached\n", MAX_STUDENTS);
            wait_enter();
            return;
        }
        memset(&snew, 0, sizeof(snew));
        while (1) {
            if (input_text("\n  Student ID (10 digits) > ", buf, sizeof(buf), 1) == 0) return;
            if (buf[0] == '\0') return;
            if (strlen(buf) > 15) {
                /* buf is 64 bytes wide but id is only 16; a plain strcpy would write through it */
                printf("  x ID too long (max 15 bytes). Please re-enter.\n");
                continue;
            }
            break;
        }
        if (find_student_by_id(buf) >= 0) {
            printf("  x ID %s already exists\n", buf);
            wait_enter();
            return;
        }
        copy_field(snew.id, sizeof(snew.id), buf);

        if (input_text("  Name > ", snew.name, sizeof(snew.name), 0) == 0) return;
        if (input_text("  Gender > ", snew.sex, sizeof(snew.sex), 1) == 0) return;
        if (input_text("  Major > ", snew.major, sizeof(snew.major), 1) == 0) return;
        if (input_text("  Class > ", snew.cls, sizeof(snew.cls), 1) == 0) return;
        if (input_student_year(&snew.year) == 0) return;

        /* commit only after all inputs pass validation; EOF mid-way changes no array and writes no file */
        stu[nstu] = snew;
        nstu++;
        dirty = 1;
        save_students(DATA_DIR);
        printf("\n  OK Added %s (%s); enter scores via [8]\n",
               stu[nstu - 1].name, stu[nstu - 1].id);
        wait_enter();
    } else if (c[0] == '2') {
        printf("\n  Student ID or name > ");
        read_line(buf, sizeof(buf));
        idx = find_student(buf);
        if (idx < 0) {
            printf("  x Student not found\n");
            wait_enter();
            return;
        }
        printf("  Delete %s (%s) and all their scores? (type yes to confirm) > ",
               stu[idx].name, stu[idx].id);
        read_line(buf, sizeof(buf));
        if (strcmp(buf, "yes") != 0) {
            printf("  Cancelled\n");
            wait_enter();
            return;
        }
        /* delete scores first: shift non-matching records forward, squeezing the matching ones out */
        k = 0;
        for (j = 0; j < nsc; j++)
            if (strcmp(sc[j].sid, stu[idx].id) != 0) {
                sc[k] = sc[j];
                k++;
            }
        nsc = k;
        /* then delete the student: shift the rest one slot forward */
        for (i = idx; i < nstu - 1; i++) stu[i] = stu[i + 1];
        nstu--;
        dirty = 1;
        save_all(DATA_DIR);
        printf("\n  OK Deleted; %d students / %d score records remain\n", nstu, nsc);
        wait_enter();
    } else if (c[0] == '3') {
        struct student tmp;
        int changed;

        printf("\n  Student ID or name > ");
        read_line(buf, sizeof(buf));
        if (inputeof) return;
        idx = find_student(buf);
        if (idx < 0) {
            printf("  x Student not found\n");
            wait_enter();
            return;
        }
        tmp = stu[idx];
        printf("\n  Editing %s (%s); the ID links all scores and cannot be changed here.\n",
               tmp.name, tmp.id);

        if (edit_student_text("Name", tmp.name, sizeof(tmp.name), 0) == 0) return;
        if (edit_student_text("Gender", tmp.sex, sizeof(tmp.sex), 1) == 0) return;
        if (edit_student_text("Major", tmp.major, sizeof(tmp.major), 1) == 0) return;
        if (edit_student_text("Class", tmp.cls, sizeof(tmp.cls), 1) == 0) return;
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
            printf("\n  OK Updated profile of %s (%s)\n", stu[idx].name, stu[idx].id);
        } else {
            printf("\n  Nothing changed; no files written\n");
        }
        wait_enter();
    }
}

/* ---------------- [10] Report export ---------------- */
void page_export(void)
{
    FILE *fp;
    char path[256];
    int i, j, k, n, any, absent, ungraded;
    double s;
    struct stat st, cs, es;

    header("Export");
    printf("\n  Generating (current exam: %s)...\n", examname[curexam]);

    /* 1) grade summary: one row per student, columns are course scores + weighted mean + GPA */
    sprintf(path, "%s/grade_summary_%s.csv", DATA_DIR, examname[curexam]);
    fp = fopen(path, "w");
    if (fp == NULL) {
        printf("  x Cannot create %s\n", path);
        wait_enter();
        return;
    }
    fprintf(fp, "ID,Name,Class");
    for (i = 0; i < ncrs; i++) fprintf(fp, ",%s", crs[i].name);
    fprintf(fp, ",Wtd avg,GPA\n");
    for (i = 0; i < nstu; i++) {
        fprintf(fp, "%s,%s,%s", stu[i].id, stu[i].name, stu[i].cls);
        for (j = 0; j < ncrs; j++) {
            s = get_score(stu[i].id, crs[j].id, curexam);
            if (s < 0) {
                if (score_state(stu[i].id, crs[j].id, curexam) == SCORE_ABSENT)
                    fprintf(fp, ",Absent");
                else
                    fprintf(fp, ",Pending");
            } else {
                fprintf(fp, ",%.1f", s);
            }
        }
        if (count_valid(stu[i].id, curexam) == 0)
            fprintf(fp, ",No scores,-\n");
        else
            fprintf(fp, ",%.2f,%.2f\n", weighted(stu[i].id, curexam),
                    gpa(stu[i].id, curexam));
    }
    fclose(fp);
    printf("  OK Grade summary: %s\n", path);

    /* 2) three-exam comparison: three weighted means + final-exam course scores */
    sprintf(path, "%s/exam_comparison.csv", DATA_DIR);
    fp = fopen(path, "w");
    if (fp != NULL) {
        fprintf(fp, "ID,Name,Class,%s,%s,%s,Final-Opening",
                examname[0], examname[1], examname[2]);
        for (i = 0; i < ncrs; i++) fprintf(fp, ",%s Final", crs[i].name);
        fprintf(fp, "\n");
        for (i = 0; i < nstu; i++) {
            fprintf(fp, "%s,%s,%s,", stu[i].id, stu[i].name, stu[i].cls);
            for (k = 0; k < MAX_EXAMS; k++) {
                if (count_valid(stu[i].id, k) == 0)
                    fprintf(fp, "No scores,");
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
                        fprintf(fp, ",Absent");
                    else
                        fprintf(fp, ",Pending");
                } else {
                    fprintf(fp, ",%.1f", s);
                }
            }
            fprintf(fp, "\n");
        }
        fclose(fp);
        printf("  OK Exam comparison: %s\n", path);
    }

    /* 3) analysis report: plain text, ready to print */
    sprintf(path, "%s/analysis_report_%s.txt", DATA_DIR, examname[curexam]);
    fp = fopen(path, "w");
    if (fp != NULL) {
        n = 0;
        for (i = 0; i < nsc; i++)
            if (sc[i].exam == curexam && sc[i].sc >= 0) g_vals[n++] = sc[i].sc;
        st = calc_stat(g_vals, n);

        fprintf(fp, "GradeSystemLite (Freshman Edition)  Grade Analysis Report\n");
        fprintf(fp, "Exam: %s  Date: %s\n", examname[curexam], examdate[curexam]);
        fprintf(fp, "----------------------------------------\n");
        fprintf(fp, "Data size: %d students / %d courses / %d score records\n", nstu, ncrs, nsc);
        if (n == 0) {
            absent = count_exam_state(curexam, SCORE_ABSENT);
            ungraded = count_exam_state(curexam, SCORE_NONE);
            fprintf(fp, "Overall: no valid scores (absent %d, pending %d)\n\n",
                    absent, ungraded);
        } else {
            fprintf(fp, "Overall mean %.2f  Pass rate %.1f%%  Excellent rate %.1f%%  Std dev %.2f\n\n",
                    st.avg, st.passrate, st.excellentrate, st.stddev);
        }

        fprintf(fp, "Three exams:\n");
        for (k = 0; k < MAX_EXAMS; k++) {
            es = stat_exam(k);
            absent = count_exam_state(k, SCORE_ABSENT);
            ungraded = count_exam_state(k, SCORE_NONE);
            if (es.cnt == 0) {
                if (absent == 0)
                    fprintf(fp, "  %s  no score records (%d pending)\n", examname[k], ungraded);
                else
                    fprintf(fp, "  %s  no valid scores (absent %d, pending %d)\n", examname[k], absent, ungraded);
            } else {
                fprintf(fp, "  %s  count %d  mean %.2f  pass rate %.1f%%  fail %d  absent %d  pending %d\n",
                        examname[k], es.cnt, es.avg, es.passrate, es.fail, absent, ungraded);
            }
        }

        fprintf(fp, "\nCourses (%s):\n", examname[curexam]);
        for (i = 0; i < ncrs; i++) {
            cs = stat_course(i, curexam);
            absent = count_course_state(i, curexam, SCORE_ABSENT);
            ungraded = count_course_state(i, curexam, SCORE_NONE);
            if (cs.cnt == 0) {
                if (absent == 0)
                    fprintf(fp, "  %s  not entered this exam (%d pending)\n", crs[i].name, ungraded);
                else
                    fprintf(fp, "  %s  no valid scores this exam (absent %d, pending %d)\n",
                            crs[i].name, absent, ungraded);
            } else {
                fprintf(fp, "  %s  mean %.1f  pass rate %.1f%%  fail %d  absent %d  pending %d\n",
                        crs[i].name, cs.avg, cs.passrate, cs.fail, absent, ungraded);
            }
        }

        fprintf(fp, "\nFail list:\n");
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
        if (any == 0) fprintf(fp, "  none\n");
        fclose(fp);
        printf("  OK Analysis report: %s\n", path);
    } else {
        printf("  x Cannot create %s\n", path);
    }
    wait_enter();
}

/* ---------------- [11] AI assistant (rule-based) ----------------
 * The original project calls an LLM here: route first, compute facts in C, then let the
 * model phrase them. Networking needs socket/WinHTTP, beyond the freshman scope, so
 * this version replaces the phrasing step with fixed template sentences - every number
 * is still computed by C, never guessed or invented, just like the original.
 */
void page_ai(void)
{
    char q[128], word[16], g[16];
    int idx, i, j, n, fail, besti, worsti, worstc, e, absent, ungraded;
    int order[MAX_STUDENTS], rankv[MAX_STUDENTS];
    int r[1], cnt[1];
    double s, best, worst, wa, pred, half;
    struct fit f;
    struct stat st, cs;

    header("AI Assistant (local rule-based)");
    if (role == ROLE_STUDENT) {
        printf("\n  Students can ask about themselves or class stats, e.g.:\n");
        printf("    - How did I do in the midterm    - My rank\n");
        printf("    - My trend                       - Class average\n");
        printf("    - Which course is hardest\n");
    } else {
        printf("\n  Try questions like:\n");
        printf("    - How did Bob Li do in the midterm   - Bob Li rank\n");
        printf("    - Who failed                         - Class average\n");
        printf("    - Predict Bob Li next score          - Which course is hardest\n");
    }
    printf("\n  Your question > ");
    read_line(q, sizeof(q));
    if (q[0] == '\0') return;

    /* step 1: find the student in the question (entity extraction) */
    idx = -1;
    if (role == ROLE_STUDENT) {
        /* Take the longest name/ID hit in the question, then check whether it is the bound self.
         * E.g. if the self is 'Ann' and the roster also has 'Anna', asking about 'Anna' must
         * not be mistaken for the self.
         */
        int hit = -1, hit_len = 0, mlen;
        for (i = 0; i < nstu; i++) {
            if (ci_strstr(q, stu[i].name) != NULL) {
                mlen = (int)strlen(stu[i].name);
                if (mlen > hit_len) { hit_len = mlen; hit = i; }
            }
            if (ci_strstr(q, stu[i].id) != NULL) {
                mlen = (int)strlen(stu[i].id);
                if (mlen > hit_len) { hit_len = mlen; hit = i; }
            }
        }
        if (hit >= 0 && hit != self_idx) {
            printf("\n  x Students may only view their own info, not other students.\n");
            wait_enter();
            return;
        }
        if (hit == self_idx || ci_strstr(q, "my") != NULL ||
            ci_strstr(q, "myself") != NULL || ci_strstr(q, "i ") != NULL)
            idx = self_idx;
    } else {
        for (i = 0; i < nstu; i++)
            if (ci_strstr(q, stu[i].name) != NULL) { idx = i; break; }
        if (idx < 0)
            for (i = 0; i < nstu; i++)
                if (ci_strstr(q, stu[i].id) != NULL) { idx = i; break; }
    }

    /* if the question names an exam (e.g. 'midterm'), use that one; otherwise the current exam */
    e = exam_in_question(q);
    if (e < 0) e = curexam;   /* no exam mentioned in the question: use the current one */

    printf("\n  -- Answer --\n");

    /* step 2: route by keywords; every number is computed live in C */
    if (idx >= 0 && (ci_strstr(q, "Predict") != NULL ||
                     ci_strstr(q, "next") != NULL ||
                     ci_strstr(q, "Trend") != NULL)) {
        f = fit_student_trend(idx);
        if (f.n < 2) {
            printf("    %s has scores for only %d exams; at least 2 are needed to fit a trend.\n",
                   stu[idx].name, f.n);
        } else {
            pred = f.a + f.b * (MAX_EXAMS + 1);
            if (pred > 100) pred = 100;
            if (pred < 0)   pred = 0;
            half = 1.96 * f.rmse;
            trend_word(f.b, word);
            printf("    %s weighted means over three exams: %.2f / %.2f / %.2f, ",
                   stu[idx].name, f.y[0], f.y[1], f.y[2]);
            printf("fit y = %.2f %s %.2f*x.\n",
                   f.a, f.b >= 0 ? "+" : "-", fabs(f.b));
            printf("    Verdict: %s (%+.2f pts per exam), predicted exam 4: %.2f pts", word, f.b, pred);
            if (f.rmse > 0.05)
                printf(", reference range %.1f ~ %.1f.\n", pred - half, pred + half);
            else
                printf(", three points collinear, residual 0.\n");
        }
    } else if (idx >= 0 && (ci_strstr(q, "Rank") != NULL ||
                        ci_strstr(q, "place") != NULL ||
                        ci_strstr(q, "Rank") != NULL)) {
        if (count_valid(stu[idx].id, e) == 0) {
            printf("    %s has no valid scores for %s; no rank yet.\n", stu[idx].name, examname[e]);
        } else if (!rank_ready(stu[idx].id, e)) {
            printf("    %s (%s) has %d/%d valid scores; unranked (all courses need valid scores).\n",
                   stu[idx].name, examname[e], count_valid(stu[idx].id, e), ncrs);
        } else {
            build_rank(order, rankv, e);
            rank_in_class(idx, e, r, cnt);
            printf("    %s weighted mean for %s: %.2f, grade rank %d (of %d), class rank %d (of %d).\n",
                   stu[idx].name, examname[e], weighted(stu[idx].id, e),
                   rankv[idx], nstu, r[0], cnt[0]);
        }
    } else if (idx >= 0) {
        /* default: treat it as 'how did they do' - profile + rank + per-course + conclusion + three means.
         * This is the skeleton of the original local analysis engine, minus the LLM polishing.
         */
        printf("    [Profile] %s %s, %s, %s %s, class of %d\n",
               stu[idx].name, stu[idx].id, stu[idx].sex, stu[idx].major,
               stu[idx].cls, stu[idx].year);
        printf("    Data below is for: %s (%s)\n", examname[e], examdate[e]);

        if (count_valid(stu[idx].id, e) == 0) {
            absent = count_student_state(idx, e, SCORE_ABSENT);
            ungraded = count_student_state(idx, e, SCORE_NONE);
            if (absent == 0)
                printf("    ! No score records for this exam yet (%d pending).\n", ungraded);
            else
                printf("    ! No valid scores for this exam (absent %d, pending %d).\n", absent, ungraded);
        } else {
            if (!rank_ready(stu[idx].id, e)) {
                printf("    %d/%d valid scores: weighted mean %.2f, GPA %.2f, credits %.1f / %.1f (unranked).\n",
                       count_valid(stu[idx].id, e), ncrs,
                       weighted(stu[idx].id, e), gpa(stu[idx].id, e),
                       credit_earned(stu[idx].id, e), credit_total());
                printf("    Ranking requires valid scores in all courses.\n");
            } else {
                printf("    Credit-weighted mean %.2f, GPA %.2f, credits earned %.1f / %.1f.\n",
                       weighted(stu[idx].id, e), gpa(stu[idx].id, e),
                       credit_earned(stu[idx].id, e), credit_total());
                build_rank(order, rankv, e);
                rank_in_class(idx, e, r, cnt);
                printf("    Grade rank %d / %d, class rank %d / %d.\n",
                       rankv[idx], nstu, r[0], cnt[0]);
            }

            printf("    Scores by course:\n");
            fail = 0;
            besti = -1; worsti = -1;
            best = -1;  worst = 101;
            for (i = 0; i < ncrs; i++) {
                s = get_score(stu[idx].id, crs[i].id, e);
                if (s < 0) {
                    if (score_state(stu[idx].id, crs[i].id, e) == SCORE_ABSENT)
                        printf("    - %s: absent\n", crs[i].name);
                    else
                        printf("    - %s: pending\n", crs[i].name);
                    continue;
                }
                cs = stat_course(i, e);
                grade_text(s, g);
                printf("    - %s: %.1f pts (%s), course mean %.1f, %+.1f pts\n",
                       crs[i].name, s, g, cs.avg, s - cs.avg);
                if (s < 60) fail++;
                if (s > best)  { best = s;  besti = i; }
                if (s < worst) { worst = s; worsti = i; }
            }

            if (fail > 0)
                printf("    Conclusion: %d failed courses; weakest is %s (%.1f pts) - academic warning risk.\n",
                       fail, crs[worsti].name, worst);
            else if (besti >= 0)
                printf("    Conclusion: all passed; strongest is %s (%.1f pts).\n",
                       crs[besti].name, best);

            printf("    Weighted means across three exams: ");
            for (i = 0; i < MAX_EXAMS; i++) {
                if (count_valid(stu[idx].id, i) == 0) {
                    absent = count_student_state(idx, i, SCORE_ABSENT);
                    ungraded = count_student_state(idx, i, SCORE_NONE);
                    if (absent == 0)
                        printf("%s pending", examname[i]);
                    else
                        printf("%s no valid scores (absent %d, pending %d)",
                               examname[i], absent, ungraded);
                } else {
                    printf("%s %.2f", examname[i], weighted(stu[idx].id, i));
                }
                if (i < MAX_EXAMS - 1) printf(", ");
            }
            printf(".\n");
        }
    } else if (ci_strstr(q, "who") != NULL && ci_strstr(q, "Fail") != NULL) {
        if (role == ROLE_STUDENT) {
            printf("    Students may only view their own info, not other students' fail lists.\n");
        } else {
            n = 0;
            printf("    Fail list for %s:\n", examname[e]);
            for (i = 0; i < nstu; i++)
                for (j = 0; j < ncrs; j++) {
                    s = get_score(stu[i].id, crs[j].id, e);
                    if (s >= 0 && s < 60) {
                        printf("      %s %s  %s %.1f\n", stu[i].id, stu[i].name,
                               crs[j].name, s);
                        n++;
                    }
                }
            if (n == 0) printf("      none\n");
            printf("    %d records in total.\n", n);
        }
    } else if (ci_strstr(q, "Pass%") != NULL ||
               ci_strstr(q, "average") != NULL ||
               ci_strstr(q, "Mean") != NULL) {
        st = stat_exam(e);
        absent = count_exam_state(e, SCORE_ABSENT);
        ungraded = count_exam_state(e, SCORE_NONE);
        if (st.cnt == 0) {
            if (absent == 0)
                printf("    %s has no score records yet (%d pending); mean and pass rate unavailable.\n",
                       examname[e], ungraded);
            else
                printf("    %s has no valid scores (absent %d, pending %d); mean and pass rate unavailable.\n",
                       examname[e], absent, ungraded);
        } else {
            printf("    %s whole class: count %d, mean %.2f, pass rate %.1f%%, max %.1f, min %.1f; absent %d, pending %d.\n",
                   examname[e], st.cnt, st.avg, st.passrate, st.max, st.min, absent, ungraded);
        }
    } else if (ci_strstr(q, "which") != NULL ||
               ci_strstr(q, "hardest") != NULL ||
               ci_strstr(q, "worst") != NULL) {
        worstc = 0;
        wa = 101;
        for (i = 0; i < ncrs; i++) {
            cs = stat_course(i, e);
            if (cs.cnt > 0 && cs.avg < wa) { wa = cs.avg; worstc = i; }
        }
        if (wa < 101) {
            cs = stat_course(worstc, e);
            printf("    Lowest mean in %s is %s, %.2f pts (pass rate %.1f%%).\n",
                   examname[e], crs[worstc].name, wa, cs.passrate);
        } else {
            printf("    No valid scores for this exam; cannot compute.\n");
        }
    } else {
        printf("    This machine runs offline; I only answer the question types listed above by rules.\n");
        printf("    Free-form chat would need an online LLM, which is beyond the freshman scope.\n");
    }
    wait_enter();
}

/* ---------------- [12] Switch exam ---------------- */
void page_exam_switch(void)
{
    int e;
    header("Switch exam");
    printf("\n  Current: %s (%s)\n", examname[curexam], examdate[curexam]);
    e = pick_exam("Switch to:");
    if (e >= 0) {
        curexam = e;
        printf("  OK Switched to %s (%s)\n", examname[curexam], examdate[curexam]);
    }
    wait_enter();
}

/* ---------------- [13] Trend forecast ---------------- */
void page_trend(void)
{
    char key[64], word[16], quality[64];
    char *h[7] = { "Course", "Opening", "Midterm", "Final", "Slope", "R2", "Trend" };
    char *cells[7];
    char n1[64], n2[16], n3[16], n4[16], n5[16], n6[16], n7[32];
    char grid[12][4];
    char axis[GRIDW + 4];
    int w[7] = { 16, 8, 8, 8, 8, 7, 12 };
    int a[7] = { 0, 1, 1, 1, 1, 1, 0 };
    int idx, i, e, k, row_i, col_i, pred_x, absent, ungraded;
    struct fit ft, cf;
    double pred, half, d, lo, hi, step, v, lo2, hi2;

    header("Grade Trend Forecast");
    printf("\n  * Least-squares line fit of weighted means over three exams, extrapolated to exam 4\n");
    if (role == ROLE_STUDENT) {
        /* student role only sees the bound self; no name/ID prompt */
        idx = self_idx;
        printf("\n  * Student role: showing your own trend only\n");
    } else {
        printf("\n  Student ID or name > ");
        read_line(key, sizeof(key));
        if (key[0] == '\0') return;
        idx = find_student(key);
        if (idx < 0) {
            printf("\n  x \"%s\" not found\n", key);
            wait_enter();
            return;
        }
    }

    ft = fit_student_trend(idx);
    if (ft.n < 2) {
        printf("\n  ! %s has scores for only %d exams; at least 2 are needed to fit\n", stu[idx].name, ft.n);
        wait_enter();
        return;
    }

    pred_x = MAX_EXAMS + 1;
    pred = ft.a + ft.b * pred_x;
    if (pred > 100) pred = 100;
    if (pred < 0)   pred = 0;
    half = 1.96 * ft.rmse;

    printf("\n  -- %s %s - %s weighted means over three exams --\n",
           stu[idx].name, stu[idx].id, stu[idx].cls);
    for (e = 0; e < MAX_EXAMS; e++) {
        if (ft.has[e] == 0) {
            absent = count_student_state(idx, e, SCORE_ABSENT);
            ungraded = count_student_state(idx, e, SCORE_NONE);
            if (absent == 0)
                printf("    %s  %s   pending\n", examname[e], examdate[e]);
            else if (ungraded == 0)
                printf("    %s  %s   all absent\n", examname[e], examdate[e]);
            else
                printf("    %s  %s   absent %d, pending %d\n",
                       examname[e], examdate[e], absent, ungraded);
            continue;
        }
        printf("    ");
        print_left(examname[e], 8);
        printf("%s  %8.2f", examdate[e], ft.y[e]);
        if (e > 0 && ft.has[e - 1] == 1) {
            d = ft.y[e] - ft.y[e - 1];
            printf("    vs last %+.2f", d);
        }
        printf("\n");
    }

    printf("\n  Fit line   y = %.2f %s %.2f*x   (x = 1,2,3 for the three exams)\n",
           ft.a, ft.b >= 0 ? "+" : "-", fabs(ft.b));
    printf("  Slope b = %+.2f pts/exam      R2 = %.3f      Residual %.2f\n",
           ft.b, ft.r2, ft.rmse);
    fit_quality(ft.r2, quality);
    printf("  %s\n", quality);

    trend_word(ft.b, word);
    printf("\n  Trend verdict  %s (avg %+.2f pts per exam)\n", word, ft.b);
    printf("\n  Predicted exam %d (x = %d): %6.2f pts\n", pred_x, pred_x, pred);
    if (ft.rmse > 0.05) {
        lo2 = pred - half;
        hi2 = pred + half;
        if (lo2 < 0)   lo2 = 0;
        if (hi2 > 100) hi2 = 100;
        printf("  Reference range  %.1f ~ %.1f (plus/minus 1.96 x residual)\n", lo2, hi2);
    } else {
        printf("  Reference range  three points exactly collinear, residual 0\n");
    }
    printf("  Note: only %d exams sampled; small-sample extrapolation, for teaching reference\n", ft.n);

    /* character grid chart: 12 rows x 4 columns; the 4th column is the predicted point */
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

    /* Drawing: columns 0-8 are margin, column 9 is the vertical axis, then 4 columns x 7 = 28
     * (up to column 37). Each column is 7 characters wide with the point in the middle (3rd
     * character), so the horizontal axis and labels all line up.
     */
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
    put_at(axis, 32, "Next");
    printf("%s\n", axis);

    printf("          * actual score      o predicted\n");

    /* per-course trends */
    printf("\n  * Per-course trends (same fitting method, course by course)\n");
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
            strcpy(n7, "No data");
        }
        cells[0] = n1; cells[1] = n2; cells[2] = n3; cells[3] = n4;
        cells[4] = n5; cells[5] = n6; cells[6] = n7;
        row(cells, w, a, 7);
    }
    border(w, 7, "+", "+", "+");
    printf("\n  Slope > 0 means improving exam by exam, < 0 means declining; * marks R2 < 0.3, direction only indicative\n");
    wait_enter();
}

/* ---------------- [14] Course management ---------------- */
void course_table(void)
{
    char *h[7] = { "ID", "Course", "Credit", "Teacher", "Opening", "Midterm", "Final" };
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
        print_left(" No courses yet", 78);
        printf(" |\n");
    }
    border(w, 7, "+", "+", "+");
    printf("  (Last three columns count valid scores per exam, excluding absent/pending; not scores)\n");
}

/* renaming a course: scores store the course ID, so only the name changes, no score is touched */
void course_rename(void)
{
    char key[64], name[32], buf[64];
    int c, i;

    printf("\n  Which course to rename? (course ID or current name) > ");
    read_line(key, sizeof(key));
    if (key[0] == '\0') return;
    c = find_course(key);
    if (c < 0) {
        printf("  x Course not found\n");
        wait_enter();
        return;
    }
    printf("  Current name: %s (%s)\n", crs[c].name, crs[c].id);
    if (input_text("  New course name > ", name, sizeof(name), 0) == 0) return;
    for (i = 0; i < ncrs; i++) {
        if (i != c && strcmp(crs[i].name, name) == 0) {
            printf("  x Name \"%s\" is already used by %s\n", name, crs[i].id);
            wait_enter();
            return;
        }
    }
    strcpy(crs[c].name, name);
    dirty = 1;
    save_courses(DATA_DIR);
    printf("\n  OK Renamed to \"%s\". Scores reference course ID %s; all %d records untouched.\n",
           name, crs[c].id, nsc);
    printf("  Press Enter to confirm...");
    read_line(buf, sizeof(buf));
}

/* add a course + batch-enter its scores for the whole class */
void course_add(void)
{
    char id[8], name[32], buf[32], credit[16], teacher[16], tip[80];
    int i, c, e, n = 0, skip = 0;
    double v;
    struct score_parse_result pr;

    if (ncrs >= MAX_COURSES) {
        printf("  x Course limit of %d reached\n", MAX_COURSES);
        wait_enter();
        return;
    }
    sprintf(tip, "\n  New course ID (Enter for C%02d) > ", ncrs + 1);
    if (input_text(tip, id, sizeof(id), 1) == 0) return;
    if (id[0] == '\0') sprintf(id, "C%02d", ncrs + 1);   /* empty Enter picks the next course ID */
    for (i = 0; i < ncrs; i++) {
        if (strcmp(crs[i].id, id) == 0) {
            printf("  x Course ID %s already exists\n", id);
            wait_enter();
            return;
        }
    }
    if (input_text("  Course name > ", name, sizeof(name), 0) == 0) return;
    for (i = 0; i < ncrs; i++) {
        if (strcmp(crs[i].name, name) == 0) {
            printf("  x Course name already used by %s\n", crs[i].id);
            wait_enter();
            return;
        }
    }
    printf("  Credits > ");
    read_line(credit, sizeof(credit));
    if (is_number(credit) == 0 || to_double(credit) <= 0) {
        printf("  x Credits must be a number greater than 0\n");
        wait_enter();
        return;
    }
    if (input_text("  Teacher > ", teacher, sizeof(teacher), 1) == 0) return;

    c = ncrs;
    strcpy(crs[c].id, id);
    strcpy(crs[c].name, name);
    crs[c].credit = to_double(credit);
    strcpy(crs[c].teacher, teacher);
    ncrs++;
    dirty = 1;
    save_courses(DATA_DIR);
    printf("\n  OK Added %s, %.1f credits\n", name, crs[c].credit);

    e = pick_exam("Enter scores for the whole class - which exam?");
    if (e < 0) {
        printf("  Entry skipped. Other exams for this course will show as Pending.\n");
        wait_enter();
        return;
    }

    printf("\n  Enter scores for %d students (Enter to skip, -1 for absent, q to finish early):\n", nstu);
    for (i = 0; i < nstu; i++) {
        printf("    %s ", stu[i].id);
        print_left(stu[i].name, 10);
        printf("  > ");
        read_line(buf, sizeof(buf));
        if (inputeof == 1) break;
        if (buf[0] == 'q' || buf[0] == 'Q') break;
        if (buf[0] == '\0') { skip++; continue; }
        if (inputlong == 1) {
            printf("      x Input too long; entry ignored\n");
            skip++;
            continue;
        }
        pr = parse_score(buf);
        if (pr.state != SCORE_VALUE && pr.state != SCORE_ABSENT) {
            printf("      x \"%s\" is not a valid score (0~100 or -1 only); entry ignored\n", buf);
            skip++;
            continue;
        }
        v = pr.value;
        if (set_score(stu[i].id, crs[c].id, e, v) == 0) {
            printf("      x Score table full; entry ignored\n");
            skip++;
            continue;
        }
        n++;
    }
    save_scores(DATA_DIR);
    printf("\n  OK Entered %d students, skipped %d\n", n, skip);
    if (n < nstu) printf("    %d students still pending; use [8] Score entry to fill in\n", nstu - n);
    wait_enter();
}

void page_course_admin(void)
{
    char c[8];

    header("Course mgr");
    course_table();
    printf("\n  [1] Rename course   [2] Add course + batch entry   [0] Back\n");
    printf("  > ");
    read_line(c, sizeof(c));
    if (c[0] == '1')      course_rename();
    else if (c[0] == '2') course_add();
}

/* ==========================================================================
 * Part 6: main menu and main
 * ==========================================================================
 */

/* menu cell: number + name, two fixed-width segments, four per row */
void menu_cell(char key[], char text[])
{
    printf("%-5s%-12s", key, text);
}

void show_menu(void)
{
    printf("\n");
    printf("  ======================================================================\n");
    printf("   Grade Management System  Freshman Edition  v0.0.1\n");
    printf("  ======================================================================\n");
    if (role == ROLE_TEACHER)
        printf("   Current role: Teacher (full access)\n");
    else if (self_idx >= 0)
        printf("   Current role: Student (read-only)    You: %s (%s)\n",
               stu[self_idx].name, stu[self_idx].id);
    else
        printf("   Current role: Student (read-only)\n");
    printf("   Current exam: %s (%s)   Students %d / Courses %d / Records %d\n",
           examname[curexam], examdate[curexam], nstu, ncrs, nsc);
    printf("\n");
    if (role == ROLE_TEACHER) {
        /* teacher: all fourteen functions */
        printf("   ");
        menu_cell("[1]", "Grades");  menu_cell("[2]", "Overview");
        menu_cell("[3]", "Roster");  menu_cell("[4]", "Profile");
        printf("\n   ");
        menu_cell("[5]", "Ranking");  menu_cell("[6]", "Courses");
        menu_cell("[7]", "Fail alert"); menu_cell("[8]", "Score entry");
        printf("\n   ");
        menu_cell("[9]", "Students");  menu_cell("[10]", "Export");
        menu_cell("[11]", "AI helper");  menu_cell("[12]", "Switch exam");
        printf("\n   ");
        menu_cell("[13]", "Forecast"); menu_cell("[14]", "Course mgr");
        printf("\n\n");
        printf("   [15] Leave current role (back to role selection)\n");
        printf("   [0] Save and exit\n");
    } else {
        /* student: only the query pages open to students; [2][3][7] and teacher-only pages are hidden */
        printf("   ");
        menu_cell("[1]", "Grades");  menu_cell("[4]", "Profile");
        menu_cell("[5]", "Ranking");  menu_cell("[6]", "Courses");
        printf("\n   ");
        menu_cell("[11]", "AI helper");  menu_cell("[12]", "Switch exam");
        menu_cell("[13]", "Forecast");
        printf("\n\n");
        printf("   [15] Leave current role (back to role selection)\n");
        printf("   [0] Exit\n");
    }
    printf("  ----------------------------------------------------------------------\n");
}

/* Pages open to students: [1] Grades, [4] Profile, [5] Ranking, [6] Courses,
 * [11] AI helper, [12] Switch exam, [13] Forecast - all read-only.
 * [2] Overview, [3] Roster, [7] Fail alert are not open to students;
 * [8] Score entry, [9] Students, [10] Export, [14] Course mgr remain teacher-only.
 */
int is_query_page(int c)
{
    return c == 1 || c == 4 || c == 5 || c == 6 || c == 11 || c == 12 || c == 13;
}

/* Pages that need the student's own ID first: [1] Grades, [4] Profile,
 * [5] Ranking, [11] AI helper, [13] Forecast.
 */
int is_personal_page(int c)
{
    return c == 1 || c == 4 || c == 5 || c == 11 || c == 13;
}

/* Before a student's first personal page, ask for the ID and remember the self index.
 * 0 returns to the menu; an unknown ID can be retried; EOF returns -1 for the main loop.
 * There is no password: the ID is a self-declared read-only identity, not account-level security.
 */
int bind_student_self(void)
{
    char buf[16];
    int idx;

    while (1) {
        printf("\n  Enter your student ID (view your own info only; 0 to return) > ");
        read_line(buf, sizeof(buf));
        if (inputeof == 1) return -1;
        if (strcmp(buf, "0") == 0) return -1;
        if (buf[0] == '\0') {
            printf("  x Student ID cannot be empty. Please re-enter.\n");
            continue;
        }
        idx = find_student_by_id(buf);
        if (idx < 0) {
            printf("  x Student ID \"%s\" not found. Please re-enter.\n", buf);
            continue;
        }
        self_idx = idx;
        printf("  OK Bound to you: %s (%s). This student session shows only your info.\n",
               stu[idx].name, stu[idx].id);
        return idx;
    }
}

/* Role selection: right after startup, before the main menu; no accounts or passwords.
 * Returns ROLE_STUDENT or ROLE_TEACHER; 0 or end of input returns ROLE_NONE.
 */
int choose_role(void)
{
    char buf[16];
    int r;

    while (1) {
        printf("\n");
        printf("  ======================================================================\n");
        printf("   Grade Management System  Freshman Edition  v0.0.1\n");
        printf("  ======================================================================\n");
        printf("   Select your role:\n");
        printf("     [1] Student (read-only)\n");
        printf("     [2] Teacher (full access)\n");
        printf("     [0] Exit\n");
        printf("  ----------------------------------------------------------------------\n");
        printf("\n   Enter role number (0-2) > ");
        read_line(buf, sizeof(buf));
        if (inputeof == 1) return ROLE_NONE;
        if (buf[0] == '\0') continue;
        r = parse_choice_int(buf, 0, 2);
        if (r < 0) {
            printf("\n   Please enter a valid role number (0-2).\n");
            continue;
        }
        return r;
    }
}

int main(void)
{
    char choice[16];
    int c;

    /* The data directory is data-lite next to the program (plain CSV).
     * Read the four tables first; if missing, show a hint instead of crashing.
     */
    load_exams(DATA_DIR);
    load_students(DATA_DIR);
    load_courses(DATA_DIR);
    load_scores(DATA_DIR);

    if (nstu == 0) {
        printf("\n  Could not read data-lite/students.csv.\n");
        printf("  Run the exe from the project root folder,\n");
        printf("  keeping the data-lite and bin folders side by side.\n");
        printf("  Press Enter to exit...");
        read_line(choice, sizeof(choice));
        return 1;
    }

    while (1) {
        /* role selection. Leaving a role resets role to ROLE_NONE and comes back here */
        if (role == ROLE_NONE) {
            role = choose_role();
            if (role == ROLE_NONE) {
                if (inputeof == 1) printf("\n  Input ended; exiting automatically.\n\n");
                return 0;
            }
        }
        if (inputeof == 1) {
            /* students are read-only and write nothing on exit; only teachers save */
            if (role == ROLE_TEACHER) {
                save_all(DATA_DIR);
                printf("\n  Input ended; saving and exiting automatically.\n\n");
            } else {
                printf("\n  Input ended; exiting automatically.\n\n");
            }
            return 0;
        }
        show_menu();
        printf("  ");
        read_line(choice, sizeof(choice));
        if (inputeof == 1) continue;              /* let the top of the loop finish up */
        if (choice[0] == '\0') continue;          /* empty Enter: redraw the menu */
        /* only pure integers 0-15 are accepted; +1, 1.5, 4294967297 etc. are no longer valid numbers */
        c = parse_choice_int(choice, 0, 15);
        if (c < 0) {
            printf("\n   Please enter a function number (0-15).\n");
            wait_enter();
            continue;
        }

        /* [15] leave role: back to role selection without ending the program.
         * Students exit read-only; teachers save as usual before leaving the role.
         */
        if (c == 15) {
            if (role == ROLE_TEACHER) {
                save_all(DATA_DIR);
                printf("\n  Left the teacher role; data saved.\n\n");
            } else {
                printf("\n  Left the student role; please select again.\n\n");
            }
            role = ROLE_NONE;
            self_idx = -1;
            continue;
        }

        /* permission backstop: even if a student types a restricted or teacher-only page number, it will not open */
        if (c >= 1 && c <= 14 && role == ROLE_STUDENT && is_query_page(c) == 0) {
            printf("\n   Current role is Student; only query functions are available.\n");
            wait_enter();
            continue;
        }

        /* bind the student's own ID on the first personal page; clear it when leaving the role */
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
                printf("\n  Saved to %s/. Goodbye.\n\n", DATA_DIR);
            } else {
                printf("\n  Exited. Goodbye.\n\n");
            }
            return 0;
        default:
            printf("\n   No such function number.\n");
            wait_enter();
        }
    }
}
