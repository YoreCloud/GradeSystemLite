#include <stdio.h>
#include <string.h>

#include "student_system.h"

/*
 * 数据文件 DBV3 的例子：
 *
 * DBV3
 * PASS|60.0
 * EXCELLENT|85.0
 * SUBJECT|数学
 * EXAM|期中|2026-01-01|2|
 * STUDENT|S001|张三|一班
 * SCORE|S001|期中|数学|85.0
 *
 * 一行只表达一件事，便于普通文本编辑器查看和手工检查。
 */

/* 载入和导入都先写临时数据库，全部成功后才复制给正式数据库。 */
static Database load_temp_db;
static Database import_temp_db;

/* ---------------- 小工具函数 ---------------- */

static int file_exists(const char *path)
{
    FILE *file;

    file = fopen(path, "rb");
    if (file == NULL) {
        return 0;
    }
    fclose(file);
    return 1;
}

static void trim_line(char *text)
{
    int length;

    length = (int)strlen(text);
    while (length > 0) {
        if (text[length - 1] == '\n' || text[length - 1] == '\r') {
            text[length - 1] = '\0';
            length--;
        } else {
            break;
        }
    }
}

static int split_fields(char *line, char separator, char fields[][LINE_LEN],
                        int max_fields)
{
    int count;
    int position;
    int field_start;
    int field_length;

    count = 0;
    position = 0;
    field_start = 0;

    while (1) {
        if (count >= max_fields) {
            return -1;
        }

        if (line[position] == separator || line[position] == '\0') {
            field_length = position - field_start;
            if (field_length >= LINE_LEN) {
                return -1;
            }
            {
                int i;
                for (i = 0; i < field_length; i++) {
                    fields[count][i] = line[field_start + i];
                }
                fields[count][field_length] = '\0';
            }
            count++;

            if (line[position] == '\0') {
                break;
            }
            field_start = position + 1;
        }
        position++;
    }

    return count;
}

static int database_valid(const Database *db)
{
    int i;
    int j;

    if (db->student_count < 0 || db->student_count > MAX_STUDENTS) {
        return 0;
    }
    if (db->subject_count < 0 || db->subject_count > MAX_SUBJECTS) {
        return 0;
    }
    if (db->exam_count < 0 || db->exam_count > MAX_EXAMS) {
        return 0;
    }
    if (db->pass_line < 0.0 || db->pass_line > 100.0) {
        return 0;
    }
    if (db->excellent_line <= db->pass_line ||
        db->excellent_line > 100.0) {
        return 0;
    }

    for (i = 0; i < db->student_count; i++) {
        if (!text_is_valid(db->students[i].id) ||
            !text_is_valid(db->students[i].name) ||
            !text_is_valid(db->students[i].class_name)) {
            return 0;
        }
        for (j = 0; j < i; j++) {
            if (strcmp(db->students[i].id, db->students[j].id) == 0) {
                return 0;
            }
        }
    }

    for (i = 0; i < db->subject_count; i++) {
        if (!text_is_valid(db->subjects[i])) {
            return 0;
        }
        for (j = 0; j < i; j++) {
            if (strcmp(db->subjects[i], db->subjects[j]) == 0) {
                return 0;
            }
        }
    }

    for (i = 0; i < db->exam_count; i++) {
        if (!text_is_valid(db->exams[i].name) ||
            !date_is_valid(db->exams[i].date)) {
            return 0;
        }
        if (db->exams[i].type != EXAM_TOTAL &&
            db->exams[i].type != EXAM_SINGLE &&
            db->exams[i].type != EXAM_MULTI) {
            return 0;
        }
        if (db->exams[i].type == EXAM_SINGLE) {
            if (db->exams[i].subject_index < 0 ||
                db->exams[i].subject_index >= db->subject_count) {
                return 0;
            }
        } else if (db->exams[i].subject_index != -1) {
            return 0;
        }
        for (j = 0; j < i; j++) {
            if (strcmp(db->exams[i].name, db->exams[j].name) == 0) {
                return 0;
            }
        }
    }

    return 1;
}

void database_init(Database *db)
{
    memset(db, 0, sizeof(*db));
    db->pass_line = 60.0;
    db->excellent_line = 85.0;
    db->file_existed_at_load = 0;
    db->file_checksum_at_load = 0;
}

int copy_text(char *destination, int size, const char *source)
{
    int length;

    if (destination == NULL || size <= 0) {
        return RESULT_ERROR;
    }
    if (source == NULL) {
        destination[0] = '\0';
        return RESULT_OK;
    }

    length = (int)strlen(source);
    if (length >= size) {
        return RESULT_ERROR;
    }
    strcpy(destination, source);
    return RESULT_OK;
}

int text_is_valid(const char *text)
{
    int i;

    if (text == NULL || text[0] == '\0') {
        return 0;
    }
    i = 0;
    while (text[i] != '\0') {
        unsigned char ch = (unsigned char)text[i];
        if (ch < 32 || ch == 127 || ch == '|' || ch == ',') {
            return 0;
        }
        if (ch >= 0x81 && ch <= 0xFE) {
            unsigned char second = (unsigned char)text[i + 1];
            if (second < 0x40 || second == 0x7F ||
                second > 0xFE) {
                return 0;
            }
            i += 2;
        } else {
            i++;
        }
    }
    return 1;
}

int date_is_valid(const char *text)
{
    int year;
    int month;
    int day;
    int max_day;
    int i;
    int days[12] = {31, 28, 31, 30, 31, 30,
                    31, 31, 30, 31, 30, 31};

    if (text[0] == '\0') {
        return 1;
    }
    if ((int)strlen(text) != 10) {
        return 0;
    }
    if (text[4] != '-' || text[7] != '-') {
        return 0;
    }
    for (i = 0; i < 10; i++) {
        if (i == 4 || i == 7) {
            continue;
        }
        if (text[i] < '0' || text[i] > '9') {
            return 0;
        }
    }

    year = (text[0] - '0') * 1000 + (text[1] - '0') * 100 +
           (text[2] - '0') * 10 + (text[3] - '0');
    month = (text[5] - '0') * 10 + (text[6] - '0');
    day = (text[8] - '0') * 10 + (text[9] - '0');
    if (year < 1900 || year > 2999 || month < 1 || month > 12) {
        return 0;
    }

    max_day = days[month - 1];
    if (month == 2 &&
        ((year % 4 == 0 && year % 100 != 0) || year % 400 == 0)) {
        max_day = 29;
    }
    if (day < 1 || day > max_day) {
        return 0;
    }
    return 1;
}

int parse_long_text(const char *text, long *value)
{
    char extra;

    if (text == NULL || value == NULL || text[0] == '\0') {
        return RESULT_ERROR;
    }
    extra = '\0';
    if (sscanf(text, "%ld %c", value, &extra) != 1) {
        return RESULT_ERROR;
    }
    return RESULT_OK;
}

int parse_double_text(const char *text, double *value)
{
    char extra;

    if (text == NULL || value == NULL || text[0] == '\0') {
        return RESULT_ERROR;
    }
    extra = '\0';
    if (sscanf(text, "%lf %c", value, &extra) != 1) {
        return RESULT_ERROR;
    }
    if (*value != *value) {
        return RESULT_ERROR;
    }
    return RESULT_OK;
}

int parse_score_text(const char *text, int *state, double *value)
{
    if (text == NULL || state == NULL || value == NULL) {
        return RESULT_ERROR;
    }
    if (text[0] == '\0') {
        *state = SCORE_NONE;
        *value = 0.0;
        return RESULT_OK;
    }
    if (strcmp(text, "-") == 0 || strcmp(text, "缺考") == 0) {
        *state = SCORE_ABSENT;
        *value = 0.0;
        return RESULT_OK;
    }
    if (parse_double_text(text, value) != RESULT_OK) {
        return RESULT_ERROR;
    }
    if (*value < 0.0 || *value > 100.0) {
        return RESULT_ERROR;
    }
    *value = (double)((int)(*value * 10.0 + 0.5)) / 10.0;
    *state = SCORE_VALUE;
    return RESULT_OK;
}

/* ---------------- 学生、科目、考试 ---------------- */

int student_find_id(const Database *db, const char *id)
{
    int i;

    for (i = 0; i < db->student_count; i++) {
        if (strcmp(db->students[i].id, id) == 0) {
            return i;
        }
    }
    return RESULT_NOT_FOUND;
}

int student_add(Database *db, const char *id, const char *name,
                const char *class_name)
{
    Student *student;

    if (!text_is_valid(id) || !text_is_valid(name) ||
        !text_is_valid(class_name)) {
        return RESULT_ERROR;
    }
    if (strlen(id) >= ID_LEN || strlen(name) >= TEXT_LEN ||
        strlen(class_name) >= TEXT_LEN) {
        return RESULT_ERROR;
    }
    if (student_find_id(db, id) >= 0) {
        return RESULT_EXISTS;
    }
    if (db->student_count >= MAX_STUDENTS) {
        return RESULT_FULL;
    }

    student = &db->students[db->student_count];
    memset(student, 0, sizeof(*student));
    strcpy(student->id, id);
    strcpy(student->name, name);
    strcpy(student->class_name, class_name);
    db->student_count++;
    db->dirty = 1;
    return RESULT_OK;
}

int student_update(Database *db, int index, const char *name,
                   const char *class_name)
{
    if (index < 0 || index >= db->student_count ||
        !text_is_valid(name) || !text_is_valid(class_name)) {
        return RESULT_ERROR;
    }
    if (strlen(name) >= TEXT_LEN || strlen(class_name) >= TEXT_LEN) {
        return RESULT_ERROR;
    }
    strcpy(db->students[index].name, name);
    strcpy(db->students[index].class_name, class_name);
    db->dirty = 1;
    return RESULT_OK;
}

int student_delete(Database *db, int index)
{
    int i;

    if (index < 0 || index >= db->student_count) {
        return RESULT_NOT_FOUND;
    }
    for (i = index; i < db->student_count - 1; i++) {
        db->students[i] = db->students[i + 1];
    }
    memset(&db->students[db->student_count - 1], 0,
           sizeof(Student));
    db->student_count--;
    db->dirty = 1;
    return RESULT_OK;
}

int subject_find(const Database *db, const char *name)
{
    int i;

    for (i = 0; i < db->subject_count; i++) {
        if (strcmp(db->subjects[i], name) == 0) {
            return i;
        }
    }
    return RESULT_NOT_FOUND;
}

int subject_add(Database *db, const char *name)
{
    if (!text_is_valid(name) || strlen(name) >= TEXT_LEN) {
        return RESULT_ERROR;
    }
    if (subject_find(db, name) >= 0) {
        return RESULT_EXISTS;
    }
    if (db->subject_count >= MAX_SUBJECTS) {
        return RESULT_FULL;
    }
    strcpy(db->subjects[db->subject_count], name);
    db->subject_count++;
    db->dirty = 1;
    return RESULT_OK;
}

int subject_rename(Database *db, int index, const char *new_name)
{
    int found;

    if (index < 0 || index >= db->subject_count ||
        !text_is_valid(new_name) || strlen(new_name) >= TEXT_LEN) {
        return RESULT_ERROR;
    }
    found = subject_find(db, new_name);
    if (found >= 0 && found != index) {
        return RESULT_EXISTS;
    }
    strcpy(db->subjects[index], new_name);
    db->dirty = 1;
    return RESULT_OK;
}

int subject_delete(Database *db, int index)
{
    int exam_index;
    int student_index;
    int i;

    if (index < 0 || index >= db->subject_count) {
        return RESULT_NOT_FOUND;
    }
    for (exam_index = 0; exam_index < db->exam_count; exam_index++) {
        if (db->exams[exam_index].type == EXAM_SINGLE &&
            db->exams[exam_index].subject_index == index) {
            return RESULT_IN_USE;
        }
    }
    for (student_index = 0; student_index < db->student_count;
         student_index++) {
        for (exam_index = 0; exam_index < db->exam_count; exam_index++) {
            if (db->students[student_index].score_state[exam_index][index]
                != SCORE_NONE) {
                return RESULT_IN_USE;
            }
        }
    }

    for (student_index = 0; student_index < db->student_count;
         student_index++) {
        for (exam_index = 0; exam_index < db->exam_count; exam_index++) {
            for (i = index; i < db->subject_count - 1; i++) {
                db->students[student_index].scores[exam_index][i] =
                    db->students[student_index].scores[exam_index][i + 1];
                db->students[student_index].score_state[exam_index][i] =
                    db->students[student_index].score_state[exam_index][i + 1];
            }
            db->students[student_index]
                .scores[exam_index][db->subject_count - 1] = 0.0;
            db->students[student_index]
                .score_state[exam_index][db->subject_count - 1] = SCORE_NONE;
        }
    }
    for (i = index; i < db->subject_count - 1; i++) {
        strcpy(db->subjects[i], db->subjects[i + 1]);
        db->subjects[i + 1][0] = '\0';
    }
    db->subject_count--;

    for (exam_index = 0; exam_index < db->exam_count; exam_index++) {
        if (db->exams[exam_index].subject_index > index) {
            db->exams[exam_index].subject_index--;
        }
    }
    db->dirty = 1;
    return RESULT_OK;
}

int exam_find(const Database *db, const char *name)
{
    int i;

    for (i = 0; i < db->exam_count; i++) {
        if (strcmp(db->exams[i].name, name) == 0) {
            return i;
        }
    }
    return RESULT_NOT_FOUND;
}

int exam_add(Database *db, const char *name, const char *date,
             int type, int subject_index)
{
    Exam *exam;

    if (!text_is_valid(name) || strlen(name) >= TEXT_LEN ||
        !date_is_valid(date)) {
        return RESULT_ERROR;
    }
    if (type != EXAM_TOTAL && type != EXAM_SINGLE && type != EXAM_MULTI) {
        return RESULT_ERROR;
    }
    if (type == EXAM_MULTI && db->subject_count == 0) {
        return RESULT_ERROR;
    }
    if (type == EXAM_SINGLE) {
        if (subject_index < 0 || subject_index >= db->subject_count) {
            return RESULT_ERROR;
        }
    } else {
        subject_index = -1;
    }
    if (exam_find(db, name) >= 0) {
        return RESULT_EXISTS;
    }
    if (db->exam_count >= MAX_EXAMS) {
        return RESULT_FULL;
    }

    exam = &db->exams[db->exam_count];
    memset(exam, 0, sizeof(*exam));
    strcpy(exam->name, name);
    strcpy(exam->date, date);
    exam->type = type;
    exam->subject_index = subject_index;
    db->exam_count++;
    db->dirty = 1;
    return RESULT_OK;
}

int exam_update_details(Database *db, int index, const char *name,
                        const char *date)
{
    int found;

    if (index < 0 || index >= db->exam_count ||
        !text_is_valid(name) || strlen(name) >= TEXT_LEN ||
        !date_is_valid(date)) {
        return RESULT_ERROR;
    }
    found = exam_find(db, name);
    if (found >= 0 && found != index) {
        return RESULT_EXISTS;
    }
    strcpy(db->exams[index].name, name);
    strcpy(db->exams[index].date, date);
    db->dirty = 1;
    return RESULT_OK;
}

int exam_record_count(const Database *db, int exam_index)
{
    int student_index;
    int subject_index;
    int count;

    if (exam_index < 0 || exam_index >= db->exam_count) {
        return 0;
    }
    count = 0;
    for (student_index = 0; student_index < db->student_count;
         student_index++) {
        if (db->exams[exam_index].type == EXAM_TOTAL) {
            if (db->students[student_index].total_state[exam_index]
                != SCORE_NONE) {
                count++;
            }
        } else {
            for (subject_index = 0;
                 subject_index < db->subject_count;
                 subject_index++) {
                if (db->students[student_index]
                        .score_state[exam_index][subject_index]
                    != SCORE_NONE) {
                    count++;
                    break;
                }
            }
        }
    }
    return count;
}

int exam_score_count(const Database *db, int exam_index)
{
    int student_index;
    int subject_index;
    int count;

    if (exam_index < 0 || exam_index >= db->exam_count) {
        return 0;
    }
    count = 0;
    for (student_index = 0; student_index < db->student_count;
         student_index++) {
        if (db->exams[exam_index].type == EXAM_TOTAL) {
            if (db->students[student_index].total_state[exam_index]
                == SCORE_VALUE) {
                count++;
            }
        } else {
            for (subject_index = 0;
                 subject_index < db->subject_count;
                 subject_index++) {
                if (db->students[student_index]
                        .score_state[exam_index][subject_index]
                    == SCORE_VALUE) {
                    count++;
                }
            }
        }
    }
    return count;
}

int student_has_exam_record(const Database *db, int student_index,
                            int exam_index)
{
    int subject_index;

    if (student_index < 0 || student_index >= db->student_count ||
        exam_index < 0 || exam_index >= db->exam_count) {
        return 0;
    }
    if (db->exams[exam_index].type == EXAM_TOTAL) {
        return db->students[student_index].total_state[exam_index]
               != SCORE_NONE;
    }
    for (subject_index = 0; subject_index < db->subject_count;
         subject_index++) {
        if (db->students[student_index]
                .score_state[exam_index][subject_index]
            != SCORE_NONE) {
            return 1;
        }
    }
    return 0;
}

int exam_change_type(Database *db, int index, int type, int subject_index)
{
    if (index < 0 || index >= db->exam_count) {
        return RESULT_NOT_FOUND;
    }
    if (exam_record_count(db, index) > 0) {
        return RESULT_IN_USE;
    }
    if (type != EXAM_TOTAL && type != EXAM_SINGLE && type != EXAM_MULTI) {
        return RESULT_ERROR;
    }
    if (type == EXAM_MULTI && db->subject_count == 0) {
        return RESULT_ERROR;
    }
    if (type == EXAM_SINGLE) {
        if (subject_index < 0 || subject_index >= db->subject_count) {
            return RESULT_ERROR;
        }
    } else {
        subject_index = -1;
    }
    db->exams[index].type = type;
    db->exams[index].subject_index = subject_index;
    db->dirty = 1;
    return RESULT_OK;
}

int exam_delete(Database *db, int index)
{
    int student_index;
    int exam_index;
    int subject_index;

    if (index < 0 || index >= db->exam_count) {
        return RESULT_NOT_FOUND;
    }
    for (student_index = 0; student_index < db->student_count;
         student_index++) {
        for (exam_index = index; exam_index < db->exam_count - 1;
             exam_index++) {
            db->students[student_index].total_scores[exam_index] =
                db->students[student_index].total_scores[exam_index + 1];
            db->students[student_index].total_state[exam_index] =
                db->students[student_index].total_state[exam_index + 1];
            for (subject_index = 0;
                 subject_index < db->subject_count;
                 subject_index++) {
                db->students[student_index]
                    .scores[exam_index][subject_index] =
                    db->students[student_index]
                        .scores[exam_index + 1][subject_index];
                db->students[student_index]
                    .score_state[exam_index][subject_index] =
                    db->students[student_index]
                        .score_state[exam_index + 1][subject_index];
            }
        }
        db->students[student_index]
            .total_scores[db->exam_count - 1] = 0.0;
        db->students[student_index]
            .total_state[db->exam_count - 1] = SCORE_NONE;
        for (subject_index = 0; subject_index < MAX_SUBJECTS;
             subject_index++) {
            db->students[student_index]
                .scores[db->exam_count - 1][subject_index] = 0.0;
            db->students[student_index]
                .score_state[db->exam_count - 1][subject_index] = SCORE_NONE;
        }
    }
    for (exam_index = index; exam_index < db->exam_count - 1; exam_index++) {
        db->exams[exam_index] = db->exams[exam_index + 1];
    }
    memset(&db->exams[db->exam_count - 1], 0, sizeof(Exam));
    db->exam_count--;
    db->dirty = 1;
    return RESULT_OK;
}

/* ---------------- 成绩写入与统计 ---------------- */

int total_score_set(Database *db, int student_index, int exam_index,
                    int state, double score)
{
    int subject_index;

    if (student_index < 0 || student_index >= db->student_count ||
        exam_index < 0 || exam_index >= db->exam_count) {
        return RESULT_NOT_FOUND;
    }
    if (db->exams[exam_index].type != EXAM_TOTAL) {
        return RESULT_IN_USE;
    }
    if (state != SCORE_NONE && state != SCORE_VALUE &&
        state != SCORE_ABSENT) {
        return RESULT_ERROR;
    }
    if (state == SCORE_VALUE && (score < 0.0 || score > 100.0)) {
        return RESULT_ERROR;
    }
    if (state == SCORE_VALUE) {
        score = (double)((int)(score * 10.0 + 0.5)) / 10.0;
    }

    db->students[student_index].total_state[exam_index] = state;
    db->students[student_index].total_scores[exam_index] =
        state == SCORE_VALUE ? score : 0.0;
    for (subject_index = 0; subject_index < MAX_SUBJECTS;
         subject_index++) {
        db->students[student_index].score_state[exam_index][subject_index] =
            SCORE_NONE;
        db->students[student_index].scores[exam_index][subject_index] = 0.0;
    }
    db->dirty = 1;
    return RESULT_OK;
}

int subject_score_set(Database *db, int student_index, int exam_index,
                      int subject_index, int state, double score)
{
    if (student_index < 0 || student_index >= db->student_count ||
        exam_index < 0 || exam_index >= db->exam_count ||
        subject_index < 0 || subject_index >= db->subject_count) {
        return RESULT_NOT_FOUND;
    }
    if (db->exams[exam_index].type == EXAM_TOTAL) {
        return RESULT_IN_USE;
    }
    if (db->exams[exam_index].type == EXAM_SINGLE &&
        db->exams[exam_index].subject_index != subject_index) {
        return RESULT_IN_USE;
    }
    if (state != SCORE_NONE && state != SCORE_VALUE &&
        state != SCORE_ABSENT) {
        return RESULT_ERROR;
    }
    if (state == SCORE_VALUE && (score < 0.0 || score > 100.0)) {
        return RESULT_ERROR;
    }
    if (state == SCORE_VALUE) {
        score = (double)((int)(score * 10.0 + 0.5)) / 10.0;
    }

    db->students[student_index]
        .score_state[exam_index][subject_index] = state;
    db->students[student_index].scores[exam_index][subject_index] =
        state == SCORE_VALUE ? score : 0.0;
    db->students[student_index].total_state[exam_index] = SCORE_NONE;
    db->students[student_index].total_scores[exam_index] = 0.0;
    db->dirty = 1;
    return RESULT_OK;
}

int exam_average(const Database *db, int student_index, int exam_index,
                 double *average)
{
    int subject_index;
    int count;
    double sum;

    if (student_index < 0 || student_index >= db->student_count ||
        exam_index < 0 || exam_index >= db->exam_count ||
        average == NULL) {
        return RESULT_NOT_FOUND;
    }
    if (db->exams[exam_index].type == EXAM_TOTAL) {
        if (db->students[student_index].total_state[exam_index]
            == SCORE_VALUE) {
            *average = db->students[student_index].total_scores[exam_index];
            return RESULT_OK;
        }
        return RESULT_NOT_FOUND;
    }

    sum = 0.0;
    count = 0;
    for (subject_index = 0; subject_index < db->subject_count;
         subject_index++) {
        if (db->students[student_index]
                .score_state[exam_index][subject_index]
            == SCORE_VALUE) {
            sum += db->students[student_index]
                       .scores[exam_index][subject_index];
            count++;
        }
    }
    if (count == 0) {
        return RESULT_NOT_FOUND;
    }
    *average = sum / count;
    return RESULT_OK;
}

int student_overall(const Database *db, int student_index, double *average)
{
    int exam_index;
    int count;
    double sum;
    double value;

    if (student_index < 0 || student_index >= db->student_count ||
        average == NULL) {
        return RESULT_NOT_FOUND;
    }
    sum = 0.0;
    count = 0;
    for (exam_index = 0; exam_index < db->exam_count; exam_index++) {
        if (exam_average(db, student_index, exam_index, &value)
            == RESULT_OK) {
            sum += value;
            count++;
        }
    }
    if (count == 0) {
        return RESULT_NOT_FOUND;
    }
    *average = sum / count;
    return RESULT_OK;
}

int subject_latest(const Database *db, int student_index, int subject_index,
                   double *score)
{
    int exam_index;
    int best_exam;

    if (student_index < 0 || student_index >= db->student_count ||
        subject_index < 0 || subject_index >= db->subject_count ||
        score == NULL) {
        return RESULT_NOT_FOUND;
    }
    best_exam = -1;
    for (exam_index = 0; exam_index < db->exam_count; exam_index++) {
        if (db->exams[exam_index].type == EXAM_TOTAL) {
            continue;
        }
        if (db->students[student_index]
                .score_state[exam_index][subject_index]
            != SCORE_VALUE) {
            continue;
        }
        if (best_exam < 0 ||
            strcmp(db->exams[exam_index].date,
                   db->exams[best_exam].date) > 0 ||
            (strcmp(db->exams[exam_index].date,
                    db->exams[best_exam].date) == 0 &&
             exam_index > best_exam)) {
            best_exam = exam_index;
        }
    }
    if (best_exam < 0) {
        return RESULT_NOT_FOUND;
    }
    *score = db->students[student_index].scores[best_exam][subject_index];
    return RESULT_OK;
}

int exam_average_all(const Database *db, int exam_index, double *average,
                     int *count)
{
    int student_index;
    int valid_count;
    double sum;
    double value;

    if (exam_index < 0 || exam_index >= db->exam_count ||
        average == NULL || count == NULL) {
        return RESULT_ERROR;
    }
    sum = 0.0;
    valid_count = 0;
    for (student_index = 0; student_index < db->student_count;
         student_index++) {
        if (exam_average(db, student_index, exam_index, &value)
            == RESULT_OK) {
            sum += value;
            valid_count++;
        }
    }
    *count = valid_count;
    if (valid_count == 0) {
        return RESULT_NOT_FOUND;
    }
    *average = sum / valid_count;
    return RESULT_OK;
}

int subject_average_latest(const Database *db, int subject_index,
                           double *average, int *count)
{
    int student_index;
    int valid_count;
    double sum;
    double value;

    if (subject_index < 0 || subject_index >= db->subject_count ||
        average == NULL || count == NULL) {
        return RESULT_ERROR;
    }
    sum = 0.0;
    valid_count = 0;
    for (student_index = 0; student_index < db->student_count;
         student_index++) {
        if (subject_latest(db, student_index, subject_index, &value)
            == RESULT_OK) {
            sum += value;
            valid_count++;
        }
    }
    *count = valid_count;
    if (valid_count == 0) {
        return RESULT_NOT_FOUND;
    }
    *average = sum / valid_count;
    return RESULT_OK;
}

/* ---------------- 保存、加载与文件校验 ---------------- */

int thresholds_set(Database *db, double pass_line, double excellent_line)
{
    if (pass_line < 0.0 || pass_line > 100.0 ||
        excellent_line <= pass_line || excellent_line > 100.0) {
        return RESULT_ERROR;
    }
    db->pass_line = pass_line;
    db->excellent_line = excellent_line;
    db->dirty = 1;
    return RESULT_OK;
}

unsigned long file_checksum(const char *path, int *exists)
{
    FILE *file;
    int ch;
    unsigned long hash;

    if (exists != NULL) {
        *exists = 0;
    }
    file = fopen(path, "rb");
    if (file == NULL) {
        return 0;
    }
    if (exists != NULL) {
        *exists = 1;
    }
    hash = 5381;
    while ((ch = fgetc(file)) != EOF) {
        hash = hash * 131 + (unsigned long)(ch + 1);
    }
    if (ferror(file)) {
        hash = 0;
        if (exists != NULL) {
            *exists = 0;
        }
    }
    fclose(file);
    return hash;
}

int database_check_unchanged(const Database *db, const char *path)
{
    int exists;
    unsigned long hash;

    hash = file_checksum(path, &exists);
    if (exists != db->file_existed_at_load) {
        return RESULT_CHANGED;
    }
    if (exists && hash != db->file_checksum_at_load) {
        return RESULT_CHANGED;
    }
    return RESULT_OK;
}

static int write_database_lines(FILE *file, const Database *db)
{
    int student_index;
    int exam_index;
    int subject_index;
    const char *subject_name;

    fprintf(file, "DBV3\n");
    fprintf(file, "PASS|%.1f\n", db->pass_line);
    fprintf(file, "EXCELLENT|%.1f\n", db->excellent_line);
    for (subject_index = 0; subject_index < db->subject_count;
         subject_index++) {
        fprintf(file, "SUBJECT|%s\n", db->subjects[subject_index]);
    }
    for (exam_index = 0; exam_index < db->exam_count; exam_index++) {
        subject_name = "";
        if (db->exams[exam_index].type == EXAM_SINGLE) {
            subject_name =
                db->subjects[db->exams[exam_index].subject_index];
        }
        fprintf(file, "EXAM|%s|%s|%d|%s\n",
                db->exams[exam_index].name,
                db->exams[exam_index].date,
                db->exams[exam_index].type,
                subject_name);
    }
    for (student_index = 0; student_index < db->student_count;
         student_index++) {
        fprintf(file, "STUDENT|%s|%s|%s\n",
                db->students[student_index].id,
                db->students[student_index].name,
                db->students[student_index].class_name);
    }

    for (student_index = 0; student_index < db->student_count;
         student_index++) {
        for (exam_index = 0; exam_index < db->exam_count; exam_index++) {
            if (db->exams[exam_index].type == EXAM_TOTAL) {
                if (db->students[student_index].total_state[exam_index]
                    == SCORE_VALUE) {
                    fprintf(file, "TOTAL|%s|%s|%.1f\n",
                            db->students[student_index].id,
                            db->exams[exam_index].name,
                            db->students[student_index]
                                .total_scores[exam_index]);
                } else if (db->students[student_index]
                               .total_state[exam_index]
                           == SCORE_ABSENT) {
                    fprintf(file, "TOTALABSENT|%s|%s\n",
                            db->students[student_index].id,
                            db->exams[exam_index].name);
                }
            } else {
                for (subject_index = 0;
                     subject_index < db->subject_count;
                     subject_index++) {
                    if (db->students[student_index]
                            .score_state[exam_index][subject_index]
                        == SCORE_VALUE) {
                        fprintf(file, "SCORE|%s|%s|%s|%.1f\n",
                                db->students[student_index].id,
                                db->exams[exam_index].name,
                                db->subjects[subject_index],
                                db->students[student_index]
                                    .scores[exam_index][subject_index]);
                    } else if (db->students[student_index]
                                   .score_state[exam_index][subject_index]
                               == SCORE_ABSENT) {
                        fprintf(file, "ABSENT|%s|%s|%s\n",
                                db->students[student_index].id,
                                db->exams[exam_index].name,
                                db->subjects[subject_index]);
                    }
                }
            }
        }
    }

    if (fflush(file) != 0 || ferror(file) != 0) {
        return RESULT_IO;
    }
    return RESULT_OK;
}

int database_save(Database *db, const char *path,
                  char *message, int message_size)
{
    char new_path[PATH_LEN];
    char backup_path[PATH_LEN];
    FILE *file;
    int existed;
    int renamed_to_backup;
    int result;

    if (database_check_unchanged(db, path) != RESULT_OK) {
        snprintf(message, message_size,
                 "数据文件已被其他程序修改，本次保存已取消。");
        return RESULT_CHANGED;
    }
    if (!database_valid(db)) {
        snprintf(message, message_size, "内存数据校验失败，拒绝保存。");
        return RESULT_ERROR;
    }

    snprintf(new_path, sizeof(new_path), "%s.new", path);
    snprintf(backup_path, sizeof(backup_path), "%s.bak", path);
    remove(new_path);
    file = fopen(new_path, "wb");
    if (file == NULL) {
        snprintf(message, message_size, "无法创建临时数据文件。");
        return RESULT_IO;
    }

    result = write_database_lines(file, db);
    if (fclose(file) != 0) {
        result = RESULT_IO;
    }
    if (result != RESULT_OK) {
        remove(new_path);
        snprintf(message, message_size, "写入数据失败，原文件未改变。");
        return RESULT_IO;
    }

    existed = file_exists(path);
    renamed_to_backup = 0;
    if (existed) {
        remove(backup_path);
        if (rename(path, backup_path) != 0) {
            remove(new_path);
            snprintf(message, message_size,
                     "无法备份原数据文件，保存已取消。");
            return RESULT_IO;
        }
        renamed_to_backup = 1;
    }

    if (rename(new_path, path) != 0) {
        if (renamed_to_backup) {
            rename(backup_path, path);
        }
        remove(new_path);
        snprintf(message, message_size,
                 "替换数据文件失败，已尝试恢复原文件。");
        return RESULT_IO;
    }

    db->dirty = 0;
    db->file_existed_at_load = 1;
    db->file_checksum_at_load = file_checksum(path, &existed);
    if (renamed_to_backup) {
        snprintf(message, message_size,
                 "保存成功。旧版本已保存为 %s。", backup_path);
    } else {
        snprintf(message, message_size, "保存成功。");
    }
    return RESULT_OK;
}

static int load_exam_subject(const Database *db, const char *subject_name)
{
    if (subject_name[0] == '\0') {
        return -1;
    }
    return subject_find(db, subject_name);
}

int database_load(Database *db, const char *path,
                  char *message, int message_size)
{
    FILE *file;
    char line[LINE_LEN];
    char fields[8][LINE_LEN];
    int field_count;
    int line_number;
    int result;
    int exists;

    exists = file_exists(path);
    if (!exists) {
        char backup_path[PATH_LEN];
        char backup_message[PATH_LEN + 100];
        int backup_result;

        snprintf(backup_path, sizeof(backup_path), "%s.bak", path);
        if (file_exists(backup_path)) {
            backup_result = database_load(db, backup_path,
                                          backup_message,
                                          sizeof(backup_message));
            if (backup_result != RESULT_OK) {
                snprintf(message, message_size,
                         "主数据文件缺失，备份文件也无法载入：%s",
                         backup_message);
                return backup_result;
            }
            db->file_existed_at_load = 0;
            db->file_checksum_at_load = 0;
            db->dirty = 1;
            snprintf(message, message_size,
                     "主数据文件缺失，已从备份恢复；请保存以重建主文件。");
            return RESULT_OK;
        }
        database_init(db);
        db->file_existed_at_load = 0;
        db->file_checksum_at_load = 0;
        snprintf(message, message_size, "未找到数据文件，已创建空数据。");
        return RESULT_OK;
    }

    file = fopen(path, "rb");
    if (file == NULL) {
        snprintf(message, message_size, "无法打开数据文件。");
        return RESULT_IO;
    }
    database_init(&load_temp_db);
    line_number = 0;
    result = RESULT_OK;

    if (fgets(line, sizeof(line), file) == NULL) {
        fclose(file);
        snprintf(message, message_size, "数据文件为空。");
        return RESULT_ERROR;
    }
    line_number++;
    trim_line(line);
    if (strcmp(line, "DBV3") != 0) {
        fclose(file);
        snprintf(message, message_size,
                 "数据文件版本无效，请保留原文件并检查。");
        return RESULT_ERROR;
    }

    while (fgets(line, sizeof(line), file) != NULL) {
        line_number++;
        if (strlen(line) == LINE_LEN - 1 && line[LINE_LEN - 2] != '\n') {
            result = RESULT_ERROR;
            break;
        }
        trim_line(line);
        if (line[0] == '\0') {
            continue;
        }
        field_count = split_fields(line, '|', fields, 8);
        if (field_count < 0) {
            result = RESULT_ERROR;
            break;
        }

        if (strcmp(fields[0], "PASS") == 0 && field_count == 2) {
            if (parse_double_text(fields[1], &load_temp_db.pass_line)
                != RESULT_OK) {
                result = RESULT_ERROR;
                break;
            }
        } else if (strcmp(fields[0], "EXCELLENT") == 0 &&
                   field_count == 2) {
            if (parse_double_text(fields[1],
                                  &load_temp_db.excellent_line)
                != RESULT_OK) {
                result = RESULT_ERROR;
                break;
            }
        } else if (strcmp(fields[0], "SUBJECT") == 0 &&
                   field_count == 2) {
            if (subject_add(&load_temp_db, fields[1]) != RESULT_OK) {
                result = RESULT_ERROR;
                break;
            }
        } else if (strcmp(fields[0], "EXAM") == 0 &&
                   field_count == 5) {
            long type;
            int subject_index;
            if (parse_long_text(fields[3], &type) != RESULT_OK ||
                type < EXAM_TOTAL || type > EXAM_MULTI) {
                result = RESULT_ERROR;
                break;
            }
            subject_index = load_exam_subject(&load_temp_db, fields[4]);
            if (type == EXAM_SINGLE && subject_index < 0) {
                result = RESULT_ERROR;
                break;
            }
            if (type != EXAM_SINGLE && fields[4][0] != '\0') {
                result = RESULT_ERROR;
                break;
            }
            if (exam_add(&load_temp_db, fields[1], fields[2],
                         (int)type, subject_index) != RESULT_OK) {
                result = RESULT_ERROR;
                break;
            }
        } else if (strcmp(fields[0], "STUDENT") == 0 &&
                   field_count == 4) {
            if (student_add(&load_temp_db, fields[1], fields[2],
                            fields[3]) != RESULT_OK) {
                result = RESULT_ERROR;
                break;
            }
        } else if (strcmp(fields[0], "SCORE") == 0 &&
                   field_count == 5) {
            int student_index;
            int exam_index;
            int subject_index;
            double score;
            student_index = student_find_id(&load_temp_db, fields[1]);
            exam_index = exam_find(&load_temp_db, fields[2]);
            subject_index = subject_find(&load_temp_db, fields[3]);
            if (student_index < 0 || exam_index < 0 ||
                subject_index < 0 ||
                parse_double_text(fields[4], &score) != RESULT_OK ||
                subject_score_set(&load_temp_db, student_index,
                                  exam_index, subject_index,
                                  SCORE_VALUE, score) != RESULT_OK) {
                result = RESULT_ERROR;
                break;
            }
        } else if (strcmp(fields[0], "ABSENT") == 0 &&
                   field_count == 4) {
            int student_index;
            int exam_index;
            int subject_index;
            student_index = student_find_id(&load_temp_db, fields[1]);
            exam_index = exam_find(&load_temp_db, fields[2]);
            subject_index = subject_find(&load_temp_db, fields[3]);
            if (student_index < 0 || exam_index < 0 ||
                subject_index < 0 ||
                subject_score_set(&load_temp_db, student_index,
                                  exam_index, subject_index,
                                  SCORE_ABSENT, 0.0) != RESULT_OK) {
                result = RESULT_ERROR;
                break;
            }
        } else if (strcmp(fields[0], "TOTAL") == 0 &&
                   field_count == 4) {
            int student_index;
            int exam_index;
            double score;
            student_index = student_find_id(&load_temp_db, fields[1]);
            exam_index = exam_find(&load_temp_db, fields[2]);
            if (student_index < 0 || exam_index < 0 ||
                parse_double_text(fields[3], &score) != RESULT_OK ||
                total_score_set(&load_temp_db, student_index, exam_index,
                                SCORE_VALUE, score) != RESULT_OK) {
                result = RESULT_ERROR;
                break;
            }
        } else if (strcmp(fields[0], "TOTALABSENT") == 0 &&
                   field_count == 3) {
            int student_index;
            int exam_index;
            student_index = student_find_id(&load_temp_db, fields[1]);
            exam_index = exam_find(&load_temp_db, fields[2]);
            if (student_index < 0 || exam_index < 0 ||
                total_score_set(&load_temp_db, student_index, exam_index,
                                SCORE_ABSENT, 0.0) != RESULT_OK) {
                result = RESULT_ERROR;
                break;
            }
        } else {
            result = RESULT_ERROR;
            break;
        }
    }

    if (ferror(file)) {
        result = RESULT_IO;
    }
    fclose(file);
    if (result != RESULT_OK || !database_valid(&load_temp_db)) {
        snprintf(message, message_size,
                 "数据文件第 %d 行无效，原文件没有载入。",
                 line_number);
        return RESULT_ERROR;
    }

    load_temp_db.dirty = 0;
    load_temp_db.file_existed_at_load = 1;
    load_temp_db.file_checksum_at_load = file_checksum(path, &exists);
    *db = load_temp_db;
    snprintf(message, message_size,
             "已载入 %d 名学生、%d 门科目、%d 场考试。",
             db->student_count, db->subject_count, db->exam_count);
    return RESULT_OK;
}

static const char *exam_type_text(int type)
{
    if (type == EXAM_TOTAL) {
        return "总成绩";
    }
    if (type == EXAM_SINGLE) {
        return "单科";
    }
    return "多科";
}

static int exam_type_from_text(const char *text)
{
    if (strcmp(text, "总成绩") == 0) {
        return EXAM_TOTAL;
    }
    if (strcmp(text, "单科") == 0) {
        return EXAM_SINGLE;
    }
    if (strcmp(text, "多科") == 0) {
        return EXAM_MULTI;
    }
    return -1;
}

/* ---------------- CSV 导入导出 ---------------- */

int csv_export(const Database *db, const char *path,
               char *message, int message_size)
{
    FILE *file;
    int student_index;
    int exam_index;
    int subject_index;
    int wrote_record;
    int write_failed;

    if (file_exists(path)) {
        snprintf(message, message_size,
                 "目标文件已存在，为避免覆盖请换一个文件名。");
        return RESULT_EXISTS;
    }
    file = fopen(path, "wb");
    if (file == NULL) {
        snprintf(message, message_size, "无法创建 CSV 文件。");
        return RESULT_IO;
    }
    fprintf(file, "学号,姓名,班级,考试,日期,类型,科目,成绩\n");

    for (student_index = 0; student_index < db->student_count;
         student_index++) {
        wrote_record = 0;
        for (exam_index = 0; exam_index < db->exam_count; exam_index++) {
            if (db->exams[exam_index].type == EXAM_TOTAL) {
                if (db->students[student_index].total_state[exam_index]
                    == SCORE_VALUE) {
                    fprintf(file, "%s,%s,%s,%s,%s,%s,,",
                            db->students[student_index].id,
                            db->students[student_index].name,
                            db->students[student_index].class_name,
                            db->exams[exam_index].name,
                            db->exams[exam_index].date,
                            exam_type_text(EXAM_TOTAL));
                    fprintf(file, "%.1f\n",
                            db->students[student_index]
                                .total_scores[exam_index]);
                    wrote_record = 1;
                } else if (db->students[student_index]
                               .total_state[exam_index]
                           == SCORE_ABSENT) {
                    fprintf(file, "%s,%s,%s,%s,%s,%s,,缺考\n",
                            db->students[student_index].id,
                            db->students[student_index].name,
                            db->students[student_index].class_name,
                            db->exams[exam_index].name,
                            db->exams[exam_index].date,
                            exam_type_text(EXAM_TOTAL));
                    wrote_record = 1;
                }
            } else {
                for (subject_index = 0;
                     subject_index < db->subject_count;
                     subject_index++) {
                    int state =
                        db->students[student_index]
                            .score_state[exam_index][subject_index];
                    if (state == SCORE_NONE) {
                        continue;
                    }
                    fprintf(file, "%s,%s,%s,%s,%s,%s,%s,",
                            db->students[student_index].id,
                            db->students[student_index].name,
                            db->students[student_index].class_name,
                            db->exams[exam_index].name,
                            db->exams[exam_index].date,
                            exam_type_text(db->exams[exam_index].type),
                            db->subjects[subject_index]);
                    if (state == SCORE_VALUE) {
                        fprintf(file, "%.1f\n",
                                db->students[student_index]
                                    .scores[exam_index][subject_index]);
                    } else {
                        fprintf(file, "缺考\n");
                    }
                    wrote_record = 1;
                }
            }
        }
        if (!wrote_record) {
            fprintf(file, "%s,%s,%s,,,,,\n",
                    db->students[student_index].id,
                    db->students[student_index].name,
                    db->students[student_index].class_name);
        }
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
        snprintf(message, message_size,
                 "CSV 写入失败，已删除不完整文件。");
        return RESULT_IO;
    }
    snprintf(message, message_size, "CSV 已导出到 %s。", path);
    return RESULT_OK;
}

static int csv_import_row(Database *db, char fields[][LINE_LEN],
                          int field_count, char *message, int message_size)
{
    int student_index;
    int exam_index;
    int subject_index;
    int type;
    int score_state;
    double score;

    if (field_count != 8) {
        snprintf(message, message_size, "每行必须有 8 列。");
        return RESULT_ERROR;
    }
    if (!text_is_valid(fields[0]) || !text_is_valid(fields[1]) ||
        !text_is_valid(fields[2])) {
        snprintf(message, message_size,
                 "学号、姓名、班级不能为空，也不能包含逗号或竖线。");
        return RESULT_ERROR;
    }
    student_index = student_find_id(db, fields[0]);
    if (student_index < 0) {
        if (student_add(db, fields[0], fields[1], fields[2])
            != RESULT_OK) {
            snprintf(message, message_size, "新增学生失败。");
            return RESULT_ERROR;
        }
        student_index = student_find_id(db, fields[0]);
    } else if (student_update(db, student_index, fields[1], fields[2])
               != RESULT_OK) {
        snprintf(message, message_size, "更新学生失败。");
        return RESULT_ERROR;
    }

    if (fields[3][0] == '\0') {
        if (fields[4][0] != '\0' || fields[5][0] != '\0' ||
            fields[6][0] != '\0' || fields[7][0] != '\0') {
            snprintf(message, message_size,
                     "无考试的学生行只能填写前三列。");
            return RESULT_ERROR;
        }
        return RESULT_OK;
    }

    type = exam_type_from_text(fields[5]);
    if (type < 0 || !date_is_valid(fields[4])) {
        snprintf(message, message_size, "考试类型或日期无效。");
        return RESULT_ERROR;
    }
    exam_index = exam_find(db, fields[3]);
    if (exam_index >= 0) {
        if (db->exams[exam_index].type != type) {
            snprintf(message, message_size,
                     "CSV 考试类型与现有考试不一致。");
            return RESULT_ERROR;
        }
        if (db->exams[exam_index].date[0] != '\0' &&
            fields[4][0] != '\0' &&
            strcmp(db->exams[exam_index].date, fields[4]) != 0) {
            snprintf(message, message_size,
                     "CSV 考试日期与现有考试不一致。");
            return RESULT_ERROR;
        }
        if (db->exams[exam_index].date[0] == '\0' &&
            fields[4][0] != '\0') {
            strcpy(db->exams[exam_index].date, fields[4]);
            db->dirty = 1;
        }
    } else {
        subject_index = -1;
        if (type == EXAM_SINGLE) {
            if (fields[6][0] == '\0') {
                snprintf(message, message_size,
                         "单科考试缺少科目名。");
                return RESULT_ERROR;
            }
            subject_index = subject_find(db, fields[6]);
            if (subject_index < 0) {
                if (subject_add(db, fields[6]) != RESULT_OK) {
                    snprintf(message, message_size,
                             "新增科目失败。");
                    return RESULT_ERROR;
                }
                subject_index = subject_find(db, fields[6]);
            }
        } else if (type == EXAM_TOTAL && fields[6][0] != '\0') {
            snprintf(message, message_size,
                     "总成绩考试不能填写科目。");
            return RESULT_ERROR;
        }
        if (exam_add(db, fields[3], fields[4], type, subject_index)
            != RESULT_OK) {
            snprintf(message, message_size, "新增考试失败。");
            return RESULT_ERROR;
        }
        exam_index = exam_find(db, fields[3]);
    }

    if (parse_score_text(fields[7], &score_state, &score)
        != RESULT_OK || score_state == SCORE_NONE) {
        snprintf(message, message_size,
                 "成绩必须为 0-100 的数字或“缺考”。");
        return RESULT_ERROR;
    }

    if (type == EXAM_TOTAL) {
        if (fields[6][0] != '\0') {
            snprintf(message, message_size,
                     "总成绩考试不能填写科目。");
            return RESULT_ERROR;
        }
        if (total_score_set(db, student_index, exam_index,
                            score_state, score) != RESULT_OK) {
            snprintf(message, message_size,
                     "写入总成绩失败，请检查考试类型。");
            return RESULT_ERROR;
        }
    } else {
        if (fields[6][0] == '\0') {
            snprintf(message, message_size,
                     "单科或多科考试必须填写科目。");
            return RESULT_ERROR;
        }
        subject_index = subject_find(db, fields[6]);
        if (subject_index < 0) {
            if (subject_add(db, fields[6]) != RESULT_OK) {
                snprintf(message, message_size, "新增科目失败。");
                return RESULT_ERROR;
            }
            subject_index = subject_find(db, fields[6]);
        }
        if (subject_score_set(db, student_index, exam_index,
                              subject_index, score_state, score)
            != RESULT_OK) {
            snprintf(message, message_size,
                     "写入科目成绩失败，请检查单科绑定。");
            return RESULT_ERROR;
        }
    }
    return RESULT_OK;
}

int csv_import(Database *db, const char *path,
               char *message, int message_size)
{
    FILE *file;
    char line[LINE_LEN];
    char fields[8][LINE_LEN];
    int field_count;
    int line_number;
    int result;
    int changed_rows;

    file = fopen(path, "rb");
    if (file == NULL) {
        snprintf(message, message_size, "无法打开 CSV 文件。");
        return RESULT_IO;
    }
    if (fgets(line, sizeof(line), file) == NULL) {
        fclose(file);
        snprintf(message, message_size, "CSV 文件为空。");
        return RESULT_ERROR;
    }
    trim_line(line);
    if (strcmp(line, "学号,姓名,班级,考试,日期,类型,科目,成绩") != 0) {
        fclose(file);
        snprintf(message, message_size,
                 "CSV 表头必须为：学号,姓名,班级,考试,日期,类型,科目,成绩");
        return RESULT_ERROR;
    }

    import_temp_db = *db;
    changed_rows = 0;
    line_number = 1;
    result = RESULT_OK;
    while (fgets(line, sizeof(line), file) != NULL) {
        line_number++;
        if (strlen(line) == LINE_LEN - 1 && line[LINE_LEN - 2] != '\n') {
            result = RESULT_ERROR;
            snprintf(message, message_size,
                     "第 %d 行过长。", line_number);
            break;
        }
        trim_line(line);
        if (line[0] == '\0') {
            continue;
        }
        field_count = split_fields(line, ',', fields, 8);
        if (field_count < 0 ||
            csv_import_row(&import_temp_db, fields, field_count,
                           message, message_size) != RESULT_OK) {
            result = RESULT_ERROR;
            if (message[0] != '\0') {
                char detail[256];
                snprintf(detail, sizeof(detail), "%s", message);
                snprintf(message, message_size,
                         "第 %d 行：%s", line_number, detail);
            }
            break;
        }
        changed_rows++;
    }
    if (ferror(file)) {
        result = RESULT_IO;
        snprintf(message, message_size, "读取 CSV 时发生文件错误。");
    }
    fclose(file);

    if (result != RESULT_OK) {
        return result;
    }
    if (!database_valid(&import_temp_db)) {
        snprintf(message, message_size,
                 "导入后的数据校验失败，未写入任何内容。");
        return RESULT_ERROR;
    }
    import_temp_db.dirty = 1;
    *db = import_temp_db;
    snprintf(message, message_size,
             "已整批校验并导入 %d 行，保存后写入磁盘。",
             changed_rows);
    return RESULT_OK;
}
