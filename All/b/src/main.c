#include <stdio.h>
#include <string.h>

#include "student_system.h"

#define INPUT_EOF (-999)

/*
 * g_db 是程序运行期间唯一的数据库。
 * g_data_path 保存数据文件的完整路径，g_lock_path 用于阻止两个程序同时修改。
 * g_classes 是显示班级菜单时临时保存的班级名称。
 */
static Database g_db;
static char g_data_path[PATH_LEN] = "scores.db";
static char g_lock_path[PATH_LEN] = "scores.lock";
static char g_classes[MAX_STUDENTS][TEXT_LEN];

/* 输入被截断在汉字的第一个字节时，删除这个不完整字节。 */
static void fix_partial_gbk(char *text)
{
    int i;

    i = 0;
    while (text[i] != '\0') {
        unsigned char ch = (unsigned char)text[i];
        if (ch >= 0x81 && ch <= 0xFE) {
            if (text[i + 1] == '\0') {
                text[i] = '\0';
                return;
            }
            i += 2;
        } else {
            i++;
        }
    }
}

/* 根据 exe 的路径计算数据文件和锁文件的位置，避免换目录启动时找错文件。 */
static void set_data_paths(const char *program_path)
{
    int i;
    int last_separator;

    last_separator = -1;
    for (i = 0; program_path[i] != '\0'; i++) {
        if (program_path[i] == '\\' || program_path[i] == '/') {
            last_separator = i;
        }
    }
    if (last_separator < 0) {
        return;
    }
    if (last_separator + 1 + (int)strlen("scores.db") >= PATH_LEN ||
        last_separator + 1 + (int)strlen("scores.lock") >= PATH_LEN) {
        return;
    }
    for (i = 0; i <= last_separator; i++) {
        g_data_path[i] = program_path[i];
        g_lock_path[i] = program_path[i];
    }
    strcpy(g_data_path + last_separator + 1, "scores.db");
    strcpy(g_lock_path + last_separator + 1, "scores.lock");
}

static void print_line(void)
{
    printf("------------------------------------------------------------\n");
}

static void trim_input(char *text)
{
    int start;
    int end;
    int i;

    start = 0;
    while (text[start] == ' ' || text[start] == '\t') {
        start++;
    }
    if (start > 0) {
        i = 0;
        while (text[start + i] != '\0') {
            text[i] = text[start + i];
            i++;
        }
        text[i] = '\0';
    }
    end = (int)strlen(text) - 1;
    while (end >= 0) {
        if (text[end] == ' ' || text[end] == '\t') {
            text[end] = '\0';
            end--;
        } else {
            break;
        }
    }
}

static int read_line(const char *prompt, char *buffer, int size)
{
    int i;
    int has_newline;
    int ch;
    int discarded;

    printf("%s", prompt);
    fflush(stdout);
    if (fgets(buffer, size, stdin) == NULL) {
        buffer[0] = '\0';
        return 0;
    }

    has_newline = 0;
    for (i = 0; buffer[i] != '\0'; i++) {
        if (buffer[i] == '\n') {
            has_newline = 1;
            buffer[i] = '\0';
            if (i > 0 && buffer[i - 1] == '\r') {
                buffer[i - 1] = '\0';
            }
            break;
        }
    }
    if (!has_newline && !feof(stdin)) {
        discarded = 0;
        while ((ch = getchar()) != '\n' && ch != EOF) {
            if (ch != '\r') {
                discarded++;
            }
        }
        if (discarded > 0) {
            printf("输入过长，已截断。\n");
        }
    }
    fix_partial_gbk(buffer);
    trim_input(buffer);
    return 1;
}

static int input_text(const char *prompt, char *buffer, int size,
                      int allow_empty)
{
    while (1) {
        if (!read_line(prompt, buffer, size)) {
            return INPUT_EOF;
        }
        if (buffer[0] == '\0') {
            if (allow_empty) {
                return 0;
            }
            printf("内容不能为空，请重新输入。\n");
            continue;
        }
        if (!text_is_valid(buffer)) {
            printf("内容不能包含逗号、竖线或控制字符，请重新输入。\n");
            continue;
        }
        if ((int)strlen(buffer) >= size) {
            printf("内容过长，请重新输入。\n");
            continue;
        }
        return 1;
    }
}

static int input_number(const char *prompt, int minimum, int maximum)
{
    char line[64];
    long value;

    while (1) {
        if (!read_line(prompt, line, sizeof(line))) {
            return INPUT_EOF;
        }
        if (parse_long_text(line, &value) == RESULT_OK &&
            value >= minimum && value <= maximum) {
            return (int)value;
        }
        if (line[0] == '\0') {
            return -1;
        }
        printf("请输入 %d 到 %d 之间的数字。\n", minimum, maximum);
    }
}

static int ask_yes(const char *prompt)
{
    char line[32];

    if (!read_line(prompt, line, sizeof(line))) {
        return 0;
    }
    return line[0] == 'y' || line[0] == 'Y';
}

static int acquire_lock(void)
{
    FILE *file;

    file = fopen(g_lock_path, "rb");
    if (file != NULL) {
        fclose(file);
        printf("发现 %s。\n", g_lock_path);
        printf("如果确认没有另一个程序窗口正在运行，可以删除它。\n");
        if (!ask_yes("删除旧锁文件并继续？(y/n): ")) {
            return 0;
        }
        remove(g_lock_path);
    }

    file = fopen(g_lock_path, "wb");
    if (file == NULL) {
        printf("无法创建锁文件，程序不能安全启动。\n");
        return 0;
    }
    fprintf(file, "Student Score System lock\n");
    fclose(file);
    return 1;
}

static void release_lock(void)
{
    remove(g_lock_path);
}

static const char *result_text(int result)
{
    if (result == RESULT_OK) {
        return "成功";
    }
    if (result == RESULT_EXISTS) {
        return "名称已经存在";
    }
    if (result == RESULT_FULL) {
        return "已经达到数量上限";
    }
    if (result == RESULT_IN_USE) {
        return "数据仍被其他记录使用";
    }
    if (result == RESULT_NOT_FOUND) {
        return "没有找到对应数据";
    }
    if (result == RESULT_CHANGED) {
        return "数据文件已被其他程序修改";
    }
    if (result == RESULT_IO) {
        return "文件读写失败";
    }
    return "输入或数据无效";
}

static void show_exam_type(const Exam *exam)
{
    if (exam->type == EXAM_TOTAL) {
        printf("总成绩");
    } else if (exam->type == EXAM_SINGLE) {
        printf("单科");
    } else {
        printf("多科");
    }
}

static const char *grade_text(double score)
{
    if (score >= g_db.excellent_line) {
        return "优秀";
    }
    if (score >= g_db.pass_line +
                     (g_db.excellent_line - g_db.pass_line) * 0.66) {
        return "良好";
    }
    if (score >= g_db.pass_line +
                     (g_db.excellent_line - g_db.pass_line) * 0.33) {
        return "中等";
    }
    if (score >= g_db.pass_line) {
        return "及格";
    }
    return "不及格";
}

static int choose_exam(void)
{
    int i;
    int choice;

    if (g_db.exam_count == 0) {
        printf("还没有考试。\n");
        return -1;
    }
    printf("\n考试列表：\n");
    for (i = 0; i < g_db.exam_count; i++) {
        printf("  %d. %s  %s  ", i + 1, g_db.exams[i].name,
               g_db.exams[i].date[0] ? g_db.exams[i].date : "未设置日期");
        show_exam_type(&g_db.exams[i]);
        if (g_db.exams[i].type == EXAM_SINGLE) {
            printf("  %s",
                   g_db.subjects[g_db.exams[i].subject_index]);
        }
        printf("\n");
    }
    choice = input_number("请选择考试(0取消): ", 0, g_db.exam_count);
    if (choice <= 0) {
        return -1;
    }
    return choice - 1;
}

static int choose_student(void)
{
    char id[ID_LEN];
    int index;

    if (g_db.student_count == 0) {
        printf("还没有学生。\n");
        return -1;
    }
    if (input_text("请输入学号(留空取消): ", id, sizeof(id), 1) <= 0) {
        return -1;
    }
    index = student_find_id(&g_db, id);
    if (index < 0) {
        printf("未找到该学号。\n");
    }
    return index;
}

static int choose_subject(void)
{
    int i;
    int choice;

    if (g_db.subject_count == 0) {
        printf("还没有科目。\n");
        return -1;
    }
    printf("\n科目列表：\n");
    for (i = 0; i < g_db.subject_count; i++) {
        printf("  %d. %s\n", i + 1, g_db.subjects[i]);
    }
    choice = input_number("请选择科目(0取消): ", 0, g_db.subject_count);
    if (choice <= 0) {
        return -1;
    }
    return choice - 1;
}

static int collect_classes(void)
{
    int i;
    int j;
    int count;
    int found;

    count = 0;
    for (i = 0; i < g_db.student_count; i++) {
        found = 0;
        for (j = 0; j < count; j++) {
            if (strcmp(g_classes[j],
                       g_db.students[i].class_name) == 0) {
                found = 1;
                break;
            }
        }
        if (!found) {
            strcpy(g_classes[count], g_db.students[i].class_name);
            count++;
        }
    }
    return count;
}

static int choose_class(char *class_name)
{
    int count;
    int i;
    int choice;

    count = collect_classes();
    if (count == 0) {
        printf("还没有班级。\n");
        return 0;
    }
    printf("\n班级列表：\n");
    for (i = 0; i < count; i++) {
        printf("  %d. %s\n", i + 1, g_classes[i]);
    }
    choice = input_number("请选择班级(0取消): ", 0, count);
    if (choice <= 0) {
        return 0;
    }
    strcpy(class_name, g_classes[choice - 1]);
    return 1;
}

static int latest_exam_value(int student_index, int *exam_index,
                             double *value)
{
    int i;
    int best_exam;
    double current;

    best_exam = -1;
    for (i = 0; i < g_db.exam_count; i++) {
        if (exam_average(&g_db, student_index, i, &current) != RESULT_OK) {
            continue;
        }
        if (best_exam < 0 ||
            strcmp(g_db.exams[i].date, g_db.exams[best_exam].date) > 0 ||
            (strcmp(g_db.exams[i].date, g_db.exams[best_exam].date) == 0 &&
             i > best_exam)) {
            best_exam = i;
            *value = current;
        }
    }
    if (best_exam < 0) {
        return 0;
    }
    *exam_index = best_exam;
    return 1;
}

static void show_student_report(int index)
{
    Student *student;
    int exam_index;
    int subject_index;
    int count;
    double value;
    double average;
    double total;

    student = &g_db.students[index];
    print_line();
    printf("学生：%s  学号：%s  班级：%s\n",
           student->name, student->id, student->class_name);
    print_line();
    printf("考试记录：\n");
    count = 0;
    for (exam_index = 0; exam_index < g_db.exam_count; exam_index++) {
        if (exam_average(&g_db, index, exam_index, &average) ==
            RESULT_OK) {
            printf("  %s  均分 %.1f  评级 %s\n",
                   g_db.exams[exam_index].name, average,
                   grade_text(average));
            count++;
        } else if (student_has_exam_record(&g_db, index, exam_index)) {
            printf("  %s  缺考\n", g_db.exams[exam_index].name);
            count++;
        }
    }
    if (count == 0) {
        printf("  暂无成绩。\n");
    }

    printf("\n各科最新成绩：\n");
    for (subject_index = 0; subject_index < g_db.subject_count;
         subject_index++) {
        if (subject_latest(&g_db, index, subject_index, &value) ==
            RESULT_OK) {
            printf("  %s  %.1f  %s\n", g_db.subjects[subject_index],
                   value, grade_text(value));
        }
    }
    if (student_overall(&g_db, index, &total) == RESULT_OK) {
        printf("\n总评：%.1f  %s\n", total, grade_text(total));
    } else {
        printf("\n总评：暂无\n");
    }
    print_line();
}

static void list_students(void)
{
    int i;
    double overall;

    if (g_db.student_count == 0) {
        printf("还没有学生。\n");
        return;
    }
    print_line();
    printf("%-12s %-12s %-12s %-8s %-8s\n",
           "学号", "姓名", "班级", "总评", "评级");
    print_line();
    for (i = 0; i < g_db.student_count; i++) {
        if (student_overall(&g_db, i, &overall) == RESULT_OK) {
            printf("%-12s %-12s %-12s %-8.1f %-8s\n",
                   g_db.students[i].id,
                   g_db.students[i].name,
                   g_db.students[i].class_name,
                   overall, grade_text(overall));
        } else {
            printf("%-12s %-12s %-12s %-8s %-8s\n",
                   g_db.students[i].id,
                   g_db.students[i].name,
                   g_db.students[i].class_name, "-", "-");
        }
    }
}

static void manage_students(void)
{
    int choice;
    char id[ID_LEN];
    char name[TEXT_LEN];
    char class_name[TEXT_LEN];
    int index;
    int result;

    while (1) {
        printf("\n【学生管理】\n");
        printf("1. 添加学生\n");
        printf("2. 修改学生\n");
        printf("3. 删除学生\n");
        printf("4. 查看全部学生\n");
        printf("0. 返回\n");
        choice = input_number("请选择: ", 0, 4);
        if (choice == INPUT_EOF || choice == 0) {
            return;
        }

        if (choice == 1) {
            if (input_text("学号(留空取消): ", id, sizeof(id), 1) <= 0 ||
                input_text("姓名(留空取消): ", name, sizeof(name), 1) <= 0) {
                continue;
            }
            read_line("班级(可留空): ", class_name, sizeof(class_name));
            if (class_name[0] == '\0') {
                strcpy(class_name, "未分班");
            }
            result = student_add(&g_db, id, name, class_name);
            printf("%s\n", result_text(result));
        } else if (choice == 2) {
            index = choose_student();
            if (index < 0) {
                continue;
            }
            if (input_text("新姓名(留空保持): ", name, sizeof(name), 1)
                <= 0) {
                strcpy(name, g_db.students[index].name);
            }
            read_line("新班级(留空保持): ", class_name, sizeof(class_name));
            if (class_name[0] == '\0') {
                strcpy(class_name, g_db.students[index].class_name);
            }
            printf("%s\n", result_text(
                student_update(&g_db, index, name, class_name)));
        } else if (choice == 3) {
            index = choose_student();
            if (index < 0) {
                continue;
            }
            printf("即将删除 %s %s %s，所有成绩也会删除。\n",
                   g_db.students[index].id,
                   g_db.students[index].name,
                   g_db.students[index].class_name);
            if (ask_yes("确认删除？(y/n): ")) {
                printf("%s\n", result_text(student_delete(&g_db, index)));
            }
        } else if (choice == 4) {
            list_students();
        }
    }
}

static void manage_subjects(void)
{
    int choice;
    int index;
    char name[TEXT_LEN];
    int result;

    while (1) {
        printf("\n【科目管理】\n");
        for (index = 0; index < g_db.subject_count; index++) {
            printf("  %d. %s\n", index + 1, g_db.subjects[index]);
        }
        printf("1. 新增科目\n");
        printf("2. 修改科目名\n");
        printf("3. 删除科目\n");
        printf("0. 返回\n");
        choice = input_number("请选择: ", 0, 3);
        if (choice == INPUT_EOF || choice == 0) {
            return;
        }
        if (choice == 1) {
            if (input_text("科目名(留空取消): ",
                           name, sizeof(name), 1) <= 0) {
                continue;
            }
            printf("%s\n", result_text(subject_add(&g_db, name)));
        } else if (choice == 2) {
            index = choose_subject();
            if (index < 0) {
                continue;
            }
            if (input_text("新科目名(留空取消): ",
                           name, sizeof(name), 1) <= 0) {
                continue;
            }
            printf("%s\n", result_text(
                subject_rename(&g_db, index, name)));
        } else if (choice == 3) {
            index = choose_subject();
            if (index < 0) {
                continue;
            }
            if (!ask_yes("确认删除该科目？(y/n): ")) {
                continue;
            }
            result = subject_delete(&g_db, index);
            if (result == RESULT_IN_USE) {
                printf("该科目仍被考试或成绩使用，请先处理相关记录。\n");
            } else {
                printf("%s\n", result_text(result));
            }
        }
    }
}

static int read_new_exam_type(int *subject_index)
{
    int type;

    printf("考试类型：1总成绩 2单科 3多科\n");
    type = input_number("请选择类型(0取消): ", 0, 3);
    if (type <= 0) {
        return -1;
    }
    type--;
    *subject_index = -1;
    if (type == EXAM_SINGLE) {
        *subject_index = choose_subject();
        if (*subject_index < 0) {
            return -1;
        }
    } else if (type == EXAM_MULTI && g_db.subject_count == 0) {
        printf("多科考试至少需要先添加一门科目。\n");
        return -1;
    }
    return type;
}

static void manage_exams(void)
{
    int choice;
    int index;
    int type;
    int subject_index;
    int result;
    char name[TEXT_LEN];
    char date[DATE_LEN];

    while (1) {
        printf("\n【考试管理】\n");
        for (index = 0; index < g_db.exam_count; index++) {
            printf("  %d. %s  %s  ", index + 1,
                   g_db.exams[index].name,
                   g_db.exams[index].date[0]
                       ? g_db.exams[index].date
                       : "未设置日期");
            show_exam_type(&g_db.exams[index]);
            printf("  记录 %d\n",
                   exam_record_count(&g_db, index));
        }
        printf("1. 新增考试\n");
        printf("2. 修改考试名称和日期\n");
        printf("3. 修改考试类型\n");
        printf("4. 删除考试\n");
        printf("0. 返回\n");
        choice = input_number("请选择: ", 0, 4);
        if (choice == INPUT_EOF || choice == 0) {
            return;
        }

        if (choice == 1) {
            if (input_text("考试名称(留空取消): ",
                           name, sizeof(name), 1) <= 0) {
                continue;
            }
            read_line("日期 YYYY-MM-DD(可留空): ", date, sizeof(date));
            type = read_new_exam_type(&subject_index);
            if (type < 0) {
                continue;
            }
            result = exam_add(&g_db, name, date, type, subject_index);
            printf("%s\n", result_text(result));
        } else if (choice == 2) {
            index = choose_exam();
            if (index < 0) {
                continue;
            }
            if (input_text("新名称(留空保持): ", name, sizeof(name), 1)
                <= 0) {
                strcpy(name, g_db.exams[index].name);
            }
            read_line("新日期(留空保持): ", date, sizeof(date));
            if (date[0] == '\0') {
                strcpy(date, g_db.exams[index].date);
            }
            printf("%s\n", result_text(
                exam_update_details(&g_db, index, name, date)));
        } else if (choice == 3) {
            index = choose_exam();
            if (index < 0) {
                continue;
            }
            if (exam_record_count(&g_db, index) > 0) {
                printf("该考试已有成绩，禁止修改类型。\n");
                printf("这样可以避免成绩被错误清空或合并。\n");
                continue;
            }
            type = read_new_exam_type(&subject_index);
            if (type < 0) {
                continue;
            }
            printf("%s\n", result_text(
                exam_change_type(&g_db, index, type, subject_index)));
        } else if (choice == 4) {
            index = choose_exam();
            if (index < 0) {
                continue;
            }
            printf("该考试有 %d 条学生记录、%d 个有效分数。\n",
                   exam_record_count(&g_db, index),
                   exam_score_count(&g_db, index));
            if (ask_yes("确认删除考试及全部成绩？(y/n): ")) {
                printf("%s\n", result_text(exam_delete(&g_db, index)));
            }
        }
    }
}

static void print_score_value(int state, double value)
{
    if (state == SCORE_VALUE) {
        printf("%.1f", value);
    } else if (state == SCORE_ABSENT) {
        printf("缺考");
    } else {
        printf("未录入");
    }
}

static int enter_student_scores(int exam_index, int student_index)
{
    int subject_index;
    int local_state[MAX_SUBJECTS];
    double local_score[MAX_SUBJECTS];
    int local_change[MAX_SUBJECTS];
    int state;
    double score;
    int changed;
    char line[64];
    double average;

    if (g_db.exams[exam_index].type == EXAM_TOTAL) {
        printf("当前：");
        print_score_value(
            g_db.students[student_index].total_state[exam_index],
            g_db.students[student_index].total_scores[exam_index]);
        printf("\n");
        while (1) {
            if (!read_line("成绩(0-100，-缺考，c清除，留空保持): ",
                           line, sizeof(line))) {
                return 0;
            }
            if (line[0] == '\0') {
                return 1;
            }
            if (line[0] == 'q' || line[0] == 'Q') {
                return 1;
            }
            if (line[0] == 'c' || line[0] == 'C') {
                total_score_set(&g_db, student_index, exam_index,
                                SCORE_NONE, 0.0);
                printf("该考试记录已清除。\n");
                return 1;
            }
            if (parse_score_text(line, &state, &score) != RESULT_OK ||
                state == SCORE_NONE) {
                printf("请输入 0-100 的数字或“-”。\n");
                continue;
            }
            total_score_set(&g_db, student_index, exam_index, state, score);
            printf("已记录。\n");
            break;
        }
        if (exam_average(&g_db, student_index, exam_index, &average) ==
            RESULT_OK) {
            printf("均分：%.1f\n", average);
        }
        return 1;
    }

    for (subject_index = 0; subject_index < MAX_SUBJECTS;
         subject_index++) {
        local_state[subject_index] = SCORE_NONE;
        local_score[subject_index] = 0.0;
        local_change[subject_index] = 0;
    }
    for (subject_index = 0; subject_index < g_db.subject_count;
         subject_index++) {
        if (g_db.exams[exam_index].type == EXAM_SINGLE &&
            g_db.exams[exam_index].subject_index != subject_index) {
            continue;
        }
        printf("%s 当前：", g_db.subjects[subject_index]);
        print_score_value(
            g_db.students[student_index]
                .score_state[exam_index][subject_index],
            g_db.students[student_index]
                .scores[exam_index][subject_index]);
        printf("\n");
        while (1) {
            if (!read_line("  新成绩(0-100，-缺考，c清除，留空保持): ",
                           line, sizeof(line))) {
                return 0;
            }
            if (line[0] == '\0') {
                break;
            }
            if (line[0] == 'q' || line[0] == 'Q') {
                return 1;
            }
            if (line[0] == 'c' || line[0] == 'C') {
                local_state[subject_index] = SCORE_NONE;
                local_score[subject_index] = 0.0;
                local_change[subject_index] = 1;
                break;
            }
            if (parse_score_text(line, &state, &score) != RESULT_OK) {
                printf("请输入 0-100 的数字、- 或留空。\n");
                continue;
            }
            local_state[subject_index] = state;
            local_score[subject_index] = score;
            local_change[subject_index] = 1;
            break;
        }
    }

    changed = 0;
    for (subject_index = 0; subject_index < g_db.subject_count;
         subject_index++) {
        if (local_change[subject_index]) {
            subject_score_set(&g_db, student_index, exam_index,
                              subject_index,
                              local_state[subject_index],
                              local_score[subject_index]);
            changed = 1;
        }
    }
    if (changed) {
        if (exam_average(&g_db, student_index, exam_index, &average) ==
            RESULT_OK) {
            printf("已记录，均分：%.1f\n", average);
        } else {
            printf("已记录为缺考或未录入。\n");
        }
    } else {
        printf("没有修改。\n");
    }
    return 1;
}

static void enter_scores(void)
{
    int exam_index;
    int student_index;

    exam_index = choose_exam();
    if (exam_index < 0) {
        return;
    }
    student_index = choose_student();
    if (student_index < 0) {
        return;
    }
    printf("\n学生：%s %s\n", g_db.students[student_index].id,
           g_db.students[student_index].name);
    enter_student_scores(exam_index, student_index);
}

static void enter_scores_by_class(void)
{
    int exam_index;
    int student_index;
    char class_name[TEXT_LEN];
    int count;

    exam_index = choose_exam();
    if (exam_index < 0) {
        return;
    }
    if (!choose_class(class_name)) {
        return;
    }
    count = 0;
    for (student_index = 0; student_index < g_db.student_count;
         student_index++) {
        if (strcmp(g_db.students[student_index].class_name,
                   class_name) != 0) {
            continue;
        }
        count++;
        printf("\n[%d] %s %s\n", count,
               g_db.students[student_index].id,
               g_db.students[student_index].name);
        if (!enter_student_scores(exam_index, student_index)) {
            return;
        }
    }
    if (count == 0) {
        printf("该班没有学生。\n");
    }
}

static void manage_scores(void)
{
    int choice;

    while (1) {
        printf("\n【成绩录入】\n");
        printf("1. 按学生录入或修改成绩\n");
        printf("2. 按班级逐人录入\n");
        printf("0. 返回\n");
        choice = input_number("请选择: ", 0, 2);
        if (choice == INPUT_EOF || choice == 0) {
            return;
        }
        if (choice == 1) {
            enter_scores();
        } else {
            enter_scores_by_class();
        }
    }
}

static int contains_text(const char *text, const char *keyword)
{
    int i;
    int j;
    int text_length;
    int keyword_length;

    text_length = (int)strlen(text);
    keyword_length = (int)strlen(keyword);
    if (keyword_length == 0) {
        return 1;
    }
    for (i = 0; i <= text_length - keyword_length; i++) {
        for (j = 0; j < keyword_length; j++) {
            if (text[i + j] != keyword[j]) {
                break;
            }
        }
        if (j == keyword_length) {
            return 1;
        }
    }
    return 0;
}

static void query_by_name(void)
{
    char keyword[TEXT_LEN];
    int matches[MAX_STUDENTS];
    int match_count;
    int i;
    int choice;

    if (input_text("姓名关键字(留空取消): ",
                   keyword, sizeof(keyword), 1) <= 0) {
        return;
    }
    match_count = 0;
    for (i = 0; i < g_db.student_count; i++) {
        if (contains_text(g_db.students[i].name, keyword)) {
            matches[match_count++] = i;
        }
    }
    if (match_count == 0) {
        printf("没有匹配学生。\n");
        return;
    }
    if (match_count == 1) {
        show_student_report(matches[0]);
        return;
    }
    for (i = 0; i < match_count; i++) {
        printf("  %d. %s %s %s\n", i + 1,
               g_db.students[matches[i]].id,
               g_db.students[matches[i]].name,
               g_db.students[matches[i]].class_name);
    }
    choice = input_number("请选择学生(0取消): ", 0, match_count);
    if (choice > 0) {
        show_student_report(matches[choice - 1]);
    }
}

static void sort_exam_rows(int exam_index, int order[], double values[],
                           int states[])
{
    int i;
    int j;
    int count;
    int temp_index;
    double temp_value;
    int temp_state;

    count = 0;
    for (i = 0; i < g_db.student_count; i++) {
        if (g_db.exams[exam_index].type == EXAM_TOTAL) {
            states[count] = g_db.students[i].total_state[exam_index];
            values[count] = g_db.students[i].total_scores[exam_index];
        } else if (exam_average(&g_db, i, exam_index, &values[count]) ==
                   RESULT_OK) {
            states[count] = SCORE_VALUE;
        } else if (student_has_exam_record(&g_db, i, exam_index)) {
            states[count] = SCORE_ABSENT;
            values[count] = 0.0;
        } else {
            states[count] = SCORE_NONE;
            values[count] = 0.0;
        }
        if (states[count] != SCORE_NONE) {
            order[count] = i;
            count++;
        }
    }

    for (i = 0; i < count - 1; i++) {
        for (j = i + 1; j < count; j++) {
            if ((states[j] == SCORE_VALUE &&
                 states[i] != SCORE_VALUE) ||
                (states[i] == SCORE_VALUE && states[j] == SCORE_VALUE &&
                 values[j] > values[i])) {
                temp_index = order[i];
                order[i] = order[j];
                order[j] = temp_index;
                temp_value = values[i];
                values[i] = values[j];
                values[j] = temp_value;
                temp_state = states[i];
                states[i] = states[j];
                states[j] = temp_state;
            }
        }
    }
    order[count] = -1;
}

static void query_by_exam(void)
{
    int exam_index;
    int order[MAX_STUDENTS];
    double values[MAX_STUDENTS];
    int states[MAX_STUDENTS];
    int i;
    int rank;
    double average;
    int count;

    exam_index = choose_exam();
    if (exam_index < 0) {
        return;
    }
    sort_exam_rows(exam_index, order, values, states);
    print_line();
    printf("考试：%s\n", g_db.exams[exam_index].name);
    if (exam_average_all(&g_db, exam_index, &average, &count) ==
        RESULT_OK) {
        printf("有效平均分：%.1f  有效人数：%d\n", average, count);
    }
    printf("%-6s %-12s %-12s %-12s %-10s\n",
           "名次", "学号", "姓名", "班级", "成绩");
    print_line();
    rank = 0;
    for (i = 0; order[i] >= 0 && i < MAX_STUDENTS; i++) {
        if (states[i] == SCORE_VALUE) {
            if (i == 0 || values[i] != values[i - 1]) {
                rank = i + 1;
            }
            printf("%-6d ", rank);
        } else {
            printf("%-6s ", "-");
        }
        printf("%-12s %-12s %-12s ",
               g_db.students[order[i]].id,
               g_db.students[order[i]].name,
               g_db.students[order[i]].class_name);
        print_score_value(states[i], values[i]);
        printf("\n");
    }
    if (i == 0) {
        printf("该考试还没有学生记录。\n");
    }
}

static void query_by_subject(void)
{
    int subject_index;
    int order[MAX_STUDENTS];
    double values[MAX_STUDENTS];
    int count;
    int i;
    int j;
    int temp;
    double temp_value;
    double value;
    int rank;

    subject_index = choose_subject();
    if (subject_index < 0) {
        return;
    }
    count = 0;
    for (i = 0; i < g_db.student_count; i++) {
        if (subject_latest(&g_db, i, subject_index, &value) == RESULT_OK) {
            order[count] = i;
            values[count] = value;
            count++;
        }
    }
    for (i = 0; i < count - 1; i++) {
        for (j = i + 1; j < count; j++) {
            if (values[j] > values[i]) {
                temp = order[i];
                order[i] = order[j];
                order[j] = temp;
                temp_value = values[i];
                values[i] = values[j];
                values[j] = temp_value;
            }
        }
    }
    print_line();
    printf("科目：%s  参考人数：%d\n",
           g_db.subjects[subject_index], count);
    printf("%-6s %-12s %-12s %-12s %-10s\n",
           "名次", "学号", "姓名", "班级", "最新成绩");
    print_line();
    rank = 0;
    for (i = 0; i < count; i++) {
        if (i == 0 || values[i] != values[i - 1]) {
            rank = i + 1;
        }
        printf("%-6d %-12s %-12s %-12s %.1f\n",
               rank,
               g_db.students[order[i]].id,
               g_db.students[order[i]].name,
               g_db.students[order[i]].class_name,
               values[i]);
    }
    if (count == 0) {
        printf("暂无成绩。\n");
    }
}

static void query_by_class(void)
{
    char class_name[TEXT_LEN];
    int i;
    int count;

    if (!choose_class(class_name)) {
        return;
    }
    print_line();
    printf("班级：%s\n", class_name);
    printf("%-12s %-12s\n", "学号", "姓名");
    print_line();
    count = 0;
    for (i = 0; i < g_db.student_count; i++) {
        if (strcmp(g_db.students[i].class_name, class_name) == 0) {
            printf("%-12s %-12s\n",
                   g_db.students[i].id,
                   g_db.students[i].name);
            count++;
        }
    }
    printf("共 %d 人\n", count);
}

static void manage_queries(void)
{
    int choice;
    int index;

    while (1) {
        printf("\n【查询统计】\n");
        printf("1. 按学号查询\n");
        printf("2. 按姓名查询\n");
        printf("3. 按考试查询\n");
        printf("4. 按科目查询\n");
        printf("5. 按班级查看学生\n");
        printf("0. 返回\n");
        choice = input_number("请选择: ", 0, 5);
        if (choice == INPUT_EOF || choice == 0) {
            return;
        }
        if (choice == 1) {
            index = choose_student();
            if (index >= 0) {
                show_student_report(index);
            }
        } else if (choice == 2) {
            query_by_name();
        } else if (choice == 3) {
            query_by_exam();
        } else if (choice == 4) {
            query_by_subject();
        } else {
            query_by_class();
        }
    }
}

static int class_statistics(const char *class_name, double *average,
                            double *minimum, double *maximum,
                            int *student_count, int *score_count,
                            int *pass_count)
{
    int i;
    double value;

    *average = 0.0;
    *minimum = 101.0;
    *maximum = -1.0;
    *student_count = 0;
    *score_count = 0;
    *pass_count = 0;

    for (i = 0; i < g_db.student_count; i++) {
        if (strcmp(g_db.students[i].class_name, class_name) != 0) {
            continue;
        }
        (*student_count)++;
        if (student_overall(&g_db, i, &value) == RESULT_OK) {
            *average += value;
            if (value < *minimum) {
                *minimum = value;
            }
            if (value > *maximum) {
                *maximum = value;
            }
            if (value >= g_db.pass_line) {
                (*pass_count)++;
            }
            (*score_count)++;
        }
    }
    if (*score_count == 0) {
        return 0;
    }
    *average /= *score_count;
    return 1;
}

static void show_class_report(void)
{
    char class_name[TEXT_LEN];
    double average;
    double minimum;
    double maximum;
    int student_count;
    int score_count;
    int pass_count;
    int order[MAX_STUDENTS];
    double values[MAX_STUDENTS];
    int count;
    int i;
    int j;
    int temp;
    double temp_value;
    double overall;
    int rank;

    if (!choose_class(class_name)) {
        return;
    }
    print_line();
    printf("班级报告：%s\n", class_name);
    print_line();
    if (!class_statistics(class_name, &average, &minimum, &maximum,
                          &student_count, &score_count, &pass_count)) {
        printf("班级人数：%d，暂无成绩。\n", student_count);
        return;
    }
    printf("班级人数：%d  有效人数：%d\n",
           student_count, score_count);
    printf("平均分：%.1f  最高：%.1f  最低：%.1f\n",
           average, maximum, minimum);
    printf("及格率：%.1f%%\n",
           100.0 * pass_count / score_count);

    count = 0;
    for (i = 0; i < g_db.student_count; i++) {
        if (strcmp(g_db.students[i].class_name, class_name) == 0 &&
            student_overall(&g_db, i, &overall) == RESULT_OK) {
            order[count] = i;
            values[count] = overall;
            count++;
        }
    }
    for (i = 0; i < count - 1; i++) {
        for (j = i + 1; j < count; j++) {
            if (values[j] > values[i]) {
                temp = order[i];
                order[i] = order[j];
                order[j] = temp;
                temp_value = values[i];
                values[i] = values[j];
                values[j] = temp_value;
            }
        }
    }
    printf("\n班级排名：\n");
    printf("%-6s %-12s %-12s %-8s %-8s\n",
           "名次", "学号", "姓名", "总评", "评级");
    rank = 0;
    for (i = 0; i < count; i++) {
        if (i == 0 || values[i] != values[i - 1]) {
            rank = i + 1;
        }
        printf("%-6d %-12s %-12s %-8.1f %-8s\n",
               rank,
               g_db.students[order[i]].id,
               g_db.students[order[i]].name,
               values[i], grade_text(values[i]));
    }
    print_line();
}

static void show_overall_report(void)
{
    int i;
    double subject_average;
    int subject_students;
    double overall;
    double sum;
    int scored_students;
    int pass_count;

    print_line();
    printf("全体数据总览\n");
    print_line();
    printf("学生：%d 人  科目：%d 门  考试：%d 场\n",
           g_db.student_count, g_db.subject_count, g_db.exam_count);
    sum = 0.0;
    scored_students = 0;
    pass_count = 0;
    for (i = 0; i < g_db.student_count; i++) {
        if (student_overall(&g_db, i, &overall) == RESULT_OK) {
            sum += overall;
            scored_students++;
            if (overall >= g_db.pass_line) {
                pass_count++;
            }
        }
    }
    if (scored_students > 0) {
        printf("总评平均：%.1f  及格率：%.1f%%\n",
               sum / scored_students,
               100.0 * pass_count / scored_students);
    } else {
        printf("暂无成绩。\n");
    }
    printf("\n各科最新均分：\n");
    for (i = 0; i < g_db.subject_count; i++) {
        if (subject_average_latest(&g_db, i, &subject_average,
                                   &subject_students) == RESULT_OK) {
            printf("  %-12s %.1f  (%d人)\n",
                   g_db.subjects[i], subject_average,
                   subject_students);
        } else {
            printf("  %-12s 暂无\n", g_db.subjects[i]);
        }
    }
    print_line();
}

static void show_warning_list(void)
{
    int i;
    int exam_index;
    double value;
    int hits;

    print_line();
    printf("学业预警名单\n");
    print_line();
    hits = 0;
    for (i = 0; i < g_db.student_count; i++) {
        if (latest_exam_value(i, &exam_index, &value) &&
            value < g_db.pass_line) {
            printf("%s  %s  %s  最新 %.1f  %s\n",
                   g_db.students[i].id,
                   g_db.students[i].name,
                   g_db.students[i].class_name,
                   value, g_db.exams[exam_index].name);
            hits++;
        }
    }
    if (hits == 0) {
        printf("当前没有需要预警的学生。\n");
    }
    printf("共 %d 人需要关注。\n", hits);
    print_line();
}

static void sanitize_filename(const char *source, char *destination,
                              int size)
{
    int i;
    int j;
    unsigned char ch;

    j = 0;
    for (i = 0; source[i] != '\0' && j < size - 1; i++) {
        ch = (unsigned char)source[i];
        if (ch == '\\' || ch == '/' || ch == ':' || ch == '*' ||
            ch == '?' || ch == '"' || ch == '<' || ch == '>' ||
            ch == '|') {
            destination[j++] = '_';
        } else {
            destination[j++] = source[i];
        }
    }
    destination[j] = '\0';
}

static void unique_path(const char *base, char *path)
{
    FILE *file;
    int number;

    snprintf(path, PATH_LEN, "%s.txt", base);
    file = fopen(path, "rb");
    if (file == NULL) {
        return;
    }
    fclose(file);
    number = 2;
    while (number < 10000) {
        snprintf(path, PATH_LEN, "%s_%d.txt", base, number);
        file = fopen(path, "rb");
        if (file == NULL) {
            return;
        }
        fclose(file);
        number++;
    }
}

static int export_student_report(int index, char *message, int message_size)
{
    char safe[TEXT_LEN];
    char safe_id[ID_LEN];
    char base[PATH_LEN];
    char path[PATH_LEN];
    FILE *file;
    int exam_index;
    double average;
    double overall;
    int write_failed;

    sanitize_filename(g_db.students[index].name, safe, sizeof(safe));
    sanitize_filename(g_db.students[index].id, safe_id, sizeof(safe_id));
    snprintf(base, sizeof(base), "学生报告_%s_%s",
             safe_id, safe);
    unique_path(base, path);
    file = fopen(path, "wb");
    if (file == NULL) {
        snprintf(message, message_size, "无法创建报告文件。");
        return RESULT_IO;
    }
    fprintf(file, "学生报告\n");
    fprintf(file, "学号：%s\n", g_db.students[index].id);
    fprintf(file, "姓名：%s\n", g_db.students[index].name);
    fprintf(file, "班级：%s\n", g_db.students[index].class_name);
    fprintf(file, "\n考试成绩：\n");
    for (exam_index = 0; exam_index < g_db.exam_count; exam_index++) {
        if (exam_average(&g_db, index, exam_index, &average) ==
            RESULT_OK) {
            fprintf(file, "%s\t%.1f\t%s\n",
                    g_db.exams[exam_index].name,
                    average, grade_text(average));
        }
    }
    if (student_overall(&g_db, index, &overall) == RESULT_OK) {
        fprintf(file, "\n总评：%.1f  %s\n",
                overall, grade_text(overall));
    } else {
        fprintf(file, "\n总评：暂无\n");
    }
    write_failed = ferror(file);
    if (fflush(file) != 0) {
        write_failed = 1;
    }
    if (fclose(file) != 0) {
        write_failed = 1;
    }
    if (write_failed) {
        remove(path);
        snprintf(message, message_size, "报告写入失败。");
        return RESULT_IO;
    }
    snprintf(message, message_size, "报告已导出到 %s", path);
    return RESULT_OK;
}

static void manage_reports(void)
{
    int choice;
    int index;
    char message[PATH_LEN + 80];

    while (1) {
        printf("\n【报表管理】\n");
        printf("1. 班级报告\n");
        printf("2. 全体总览\n");
        printf("3. 学业预警\n");
        printf("4. 导出某个学生报告\n");
        printf("0. 返回\n");
        choice = input_number("请选择: ", 0, 4);
        if (choice == INPUT_EOF || choice == 0) {
            return;
        }
        if (choice == 1) {
            show_class_report();
        } else if (choice == 2) {
            show_overall_report();
        } else if (choice == 3) {
            show_warning_list();
        } else if (choice == 4) {
            index = choose_student();
            if (index >= 0) {
                show_student_report(index);
                if (ask_yes("是否导出该学生报告？(y/n): ")) {
                    printf("%s\n", result_text(
                        export_student_report(index, message,
                                              sizeof(message))));
                    if (message[0] != '\0') {
                        printf("%s\n", message);
                    }
                }
            }
        }
    }
}

static void manage_io(void)
{
    int choice;
    char path[PATH_LEN];
    char message[PATH_LEN + 80];
    int result;

    while (1) {
        printf("\n【导入导出】\n");
        printf("1. 导出成绩 CSV\n");
        printf("2. 导入成绩 CSV（整批校验）\n");
        printf("3. 查看 CSV 格式说明\n");
        printf("0. 返回\n");
        choice = input_number("请选择: ", 0, 3);
        if (choice == INPUT_EOF || choice == 0) {
            return;
        }
        if (choice == 1) {
            read_line("CSV 文件名(默认 成绩导出.csv): ",
                      path, sizeof(path));
            if (path[0] == '\0') {
                strcpy(path, "成绩导出.csv");
            }
            message[0] = '\0';
            result = csv_export(&g_db, path, message, sizeof(message));
            printf("%s\n", message[0] ? message : result_text(result));
        } else if (choice == 2) {
            if (input_text("CSV 文件路径(留空取消): ",
                           path, sizeof(path), 1) <= 0) {
                continue;
            }
            message[0] = '\0';
            result = csv_import(&g_db, path, message, sizeof(message));
            printf("%s\n", message[0] ? message : result_text(result));
        } else if (choice == 3) {
            printf("表头：学号,姓名,班级,考试,日期,类型,科目,成绩\n");
            printf("类型：总成绩、单科、多科\n");
            printf("缺考写“缺考”。字段内不要使用逗号或竖线。\n");
            printf("只有学生、没有考试时，后五列留空。\n");
        }
    }
}

static void manage_settings(void)
{
    int choice;
    char line[64];
    double pass_line;
    double excellent_line;

    while (1) {
        printf("\n【系统设置】\n");
        printf("当前：及格线 %.1f，优秀线 %.1f\n",
               g_db.pass_line, g_db.excellent_line);
        printf("1. 修改分数线\n");
        printf("2. 查看数据文件信息\n");
        printf("0. 返回\n");
        choice = input_number("请选择: ", 0, 2);
        if (choice == INPUT_EOF || choice == 0) {
            return;
        }
        if (choice == 1) {
            if (!read_line("新及格线(0-100): ",
                           line, sizeof(line)) ||
                parse_double_text(line, &pass_line) != RESULT_OK) {
                printf("及格线无效。\n");
                continue;
            }
            if (!read_line("新优秀线(0-100): ",
                           line, sizeof(line)) ||
                parse_double_text(line, &excellent_line) != RESULT_OK) {
                printf("优秀线无效。\n");
                continue;
            }
            printf("%s\n", result_text(
                thresholds_set(&g_db, pass_line, excellent_line)));
        } else if (choice == 2) {
            printf("数据文件：%s\n", g_data_path);
            printf("文件格式版本：DBV3\n");
            printf("程序版本：%s\n", SYSTEM_VERSION);
        }
    }
}

static int save_data(int show_message)
{
    char message[PATH_LEN + 100];
    int result;

    message[0] = '\0';
    result = database_save(&g_db, g_data_path, message, sizeof(message));
    if (show_message) {
        printf("%s\n", message[0] ? message : result_text(result));
    }
    return result;
}

static int save_recovery_copy(void)
{
    char message[PATH_LEN + 100];
    char recovery_path[PATH_LEN] = "scores.recover";
    int exists;
    int result;

    g_db.file_existed_at_load = exists = 0;
    g_db.file_checksum_at_load =
        file_checksum(recovery_path, &exists);
    g_db.file_existed_at_load = exists;
    result = database_save(&g_db, recovery_path,
                           message, sizeof(message));
    printf("%s\n", message);
    return result;
}

static void show_main_menu(void)
{
    printf("\n============================================================\n");
    printf("              学生成绩管理系统  %s\n", SYSTEM_VERSION);
    printf("============================================================\n");
    printf("数据文件：%s\n", g_data_path);
    printf("学生 %d 人  科目 %d 门  考试 %d 场%s\n",
           g_db.student_count, g_db.subject_count, g_db.exam_count,
           g_db.dirty ? "  [有未保存修改]" : "");
    if (g_db.student_count == 0 || g_db.subject_count == 0 ||
        g_db.exam_count == 0) {
        printf("首次使用建议顺序：2 科目 -> 3 考试 -> 1 学生 -> 4 成绩\n");
    }
    print_line();
    printf("1. 学生管理\n");
    printf("2. 科目管理\n");
    printf("3. 考试管理\n");
    printf("4. 成绩录入\n");
    printf("5. 查询统计\n");
    printf("6. 报表管理\n");
    printf("7. 导入导出\n");
    printf("8. 系统设置\n");
    printf("9. 立即保存\n");
    printf("0. 保存并退出\n");
}

int main(int argc, char *argv[])
{
    char message[PATH_LEN + 100];
    int choice;
    int result;

    printf("学生成绩管理系统 %s\n", SYSTEM_VERSION);
    if (argc > 0 && argv[0] != NULL) {
        set_data_paths(argv[0]);
    }
    if (!acquire_lock()) {
        return 1;
    }

    result = database_load(&g_db, g_data_path, message, sizeof(message));
    if (result != RESULT_OK) {
        printf("载入失败：%s\n", message);
        printf("为避免覆盖损坏的数据文件，程序不会以空数据启动。\n");
        release_lock();
        return 1;
    }
    printf("%s\n", message);

    while (1) {
        show_main_menu();
        choice = input_number("请选择: ", 0, 9);
        if (choice == INPUT_EOF) {
            if (g_db.dirty) {
                printf("\n输入已结束，正在自动保存。\n");
                result = save_data(1);
                if (result != RESULT_OK) {
                    printf("主文件保存失败，正在写恢复副本。\n");
                    save_recovery_copy();
                }
            }
            break;
        }
        if (choice == 0) {
            if (g_db.dirty) {
                if (ask_yes("有未保存修改，退出前保存？(y/n): ")) {
                    if (save_data(1) != RESULT_OK) {
                        printf("保存没有成功，程序继续运行。\n");
                        continue;
                    }
                } else if (!ask_yes(
                               "确定放弃本次修改并退出？(y/n): ")) {
                    continue;
                }
            }
            break;
        } else if (choice == 1) {
            manage_students();
        } else if (choice == 2) {
            manage_subjects();
        } else if (choice == 3) {
            manage_exams();
        } else if (choice == 4) {
            manage_scores();
        } else if (choice == 5) {
            manage_queries();
        } else if (choice == 6) {
            manage_reports();
        } else if (choice == 7) {
            manage_io();
        } else if (choice == 8) {
            manage_settings();
        } else if (choice == 9) {
            save_data(1);
        }
    }

    release_lock();
    return 0;
}
