#ifndef STUDENT_SYSTEM_H
#define STUDENT_SYSTEM_H

#define SYSTEM_VERSION "2.0.0"

/*
 * 程序使用固定大小数组，便于理解，也避免 malloc/free。
 * MAX_STUDENTS、MAX_SUBJECTS、MAX_EXAMS 是三个最主要的数量上限。
 */
#define MAX_STUDENTS 500
#define MAX_SUBJECTS 10
#define MAX_EXAMS 60

/* 每个字符串都是普通字符数组，并保留一个字节给字符串结束符 '\0'。 */
#define ID_LEN 21
#define TEXT_LEN 41
#define DATE_LEN 11
#define PATH_LEN 260
#define LINE_LEN 512

/* 一场考试只能属于下面三种类型之一。 */
#define EXAM_TOTAL 0
#define EXAM_SINGLE 1
#define EXAM_MULTI 2

/* 每个成绩位置只能是：没录入、有分数、缺考。 */
#define SCORE_NONE 0
#define SCORE_VALUE 1
#define SCORE_ABSENT 2

/* 数据函数统一使用这些返回值，菜单再根据数字显示中文提示。 */
#define RESULT_OK 0
#define RESULT_ERROR -1
#define RESULT_NOT_FOUND -2
#define RESULT_FULL -3
#define RESULT_EXISTS -4
#define RESULT_IN_USE -5
#define RESULT_IO -6
#define RESULT_CHANGED -7

typedef struct {
    /* 学生基本信息：学号是唯一标识。 */
    char id[ID_LEN];
    char name[TEXT_LEN];
    char class_name[TEXT_LEN];

    /*
     * scores[考试下标][科目下标] 保存多科或单科分数。
     * score_state 与它一一对应，说明该位置是没录入、有分数还是缺考。
     */
    double scores[MAX_EXAMS][MAX_SUBJECTS];
    int score_state[MAX_EXAMS][MAX_SUBJECTS];

    /* 总成绩考试不使用上面的二维数组，而是使用下面两个一维数组。 */
    double total_scores[MAX_EXAMS];
    int total_state[MAX_EXAMS];
} Student;

typedef struct {
    /* 考试名称、日期、类型。单科考试还要记录绑定的科目下标。 */
    char name[TEXT_LEN];
    char date[DATE_LEN];
    int type;
    int subject_index;
} Exam;

typedef struct {
    /* 学生、科目、考试三个固定数组，加上它们的实际数量。 */
    Student students[MAX_STUDENTS];
    int student_count;
    char subjects[MAX_SUBJECTS][TEXT_LEN];
    int subject_count;
    Exam exams[MAX_EXAMS];
    int exam_count;
    double pass_line;
    double excellent_line;

    /* dirty=1 表示内存有修改，退出前需要保存。 */
    int dirty;

    /*
     * 载入时记录文件是否存在及简单校验值。
     * 保存前重新计算；数字变化说明文件被别的程序修改过。
     */
    int file_existed_at_load;
    unsigned long file_checksum_at_load;
} Database;

void database_init(Database *db);
int copy_text(char *destination, int size, const char *source);
int text_is_valid(const char *text);
int date_is_valid(const char *text);
int parse_long_text(const char *text, long *value);
int parse_double_text(const char *text, double *value);
int parse_score_text(const char *text, int *state, double *value);

int student_find_id(const Database *db, const char *id);
int student_add(Database *db, const char *id, const char *name,
                const char *class_name);
int student_update(Database *db, int index, const char *name,
                   const char *class_name);
int student_delete(Database *db, int index);

int subject_find(const Database *db, const char *name);
int subject_add(Database *db, const char *name);
int subject_rename(Database *db, int index, const char *new_name);
int subject_delete(Database *db, int index);

int exam_find(const Database *db, const char *name);
int exam_add(Database *db, const char *name, const char *date,
             int type, int subject_index);
int exam_update_details(Database *db, int index, const char *name,
                        const char *date);
int exam_change_type(Database *db, int index, int type, int subject_index);
int exam_delete(Database *db, int index);
int exam_record_count(const Database *db, int exam_index);
int exam_score_count(const Database *db, int exam_index);
int student_has_exam_record(const Database *db, int student_index,
                            int exam_index);

int total_score_set(Database *db, int student_index, int exam_index,
                    int state, double score);
int subject_score_set(Database *db, int student_index, int exam_index,
                      int subject_index, int state, double score);
int exam_average(const Database *db, int student_index, int exam_index,
                 double *average);
int student_overall(const Database *db, int student_index, double *average);
int subject_latest(const Database *db, int student_index, int subject_index,
                   double *score);
int exam_average_all(const Database *db, int exam_index, double *average,
                     int *count);
int subject_average_latest(const Database *db, int subject_index,
                           double *average, int *count);

int thresholds_set(Database *db, double pass_line, double excellent_line);

unsigned long file_checksum(const char *path, int *exists);
int database_check_unchanged(const Database *db, const char *path);
int database_save(Database *db, const char *path,
                  char *message, int message_size);
int database_load(Database *db, const char *path,
                  char *message, int message_size);

int csv_export(const Database *db, const char *path,
               char *message, int message_size);
int csv_import(Database *db, const char *path,
               char *message, int message_size);

#endif
