#include <stdio.h>
#include <string.h>

#include "../src/student_system.h"

static Database test_db;
static Database test_saved;
static Database test_work;
static int passed_tests = 0;
static int failed_tests = 0;

static void check(int condition, const char *name)
{
    if (condition) {
        passed_tests++;
    } else {
        failed_tests++;
        printf("[FAIL] %s\n", name);
    }
}

static void prepare_database(Database *db)
{
    database_init(db);
    check(subject_add(db, "Math") == RESULT_OK, "add Math");
    check(subject_add(db, "English") == RESULT_OK, "add English");
}

static void test_total_exam_without_subjects(void)
{
    database_init(&test_work);
    check(student_add(&test_work, "S1", "Alice", "Class1") == RESULT_OK,
          "add student");
    check(exam_add(&test_work, "General", "2026-01-01",
                   EXAM_TOTAL, -1) == RESULT_OK,
          "total exam works without subjects");
    check(total_score_set(&test_work, 0, 0, SCORE_VALUE, 88.0) ==
              RESULT_OK,
          "set total score");
}

static void test_single_exam_binding(void)
{
    double average = 0.0;
    prepare_database(&test_work);
    check(student_add(&test_work, "S1", "Alice", "Class1") == RESULT_OK,
          "add bound student");
    check(exam_add(&test_work, "MathQuiz", "2026-01-01",
                   EXAM_SINGLE, 0) == RESULT_OK,
          "add single exam");
    check(subject_score_set(&test_work, 0, 0, 0,
                            SCORE_VALUE, 80.0) == RESULT_OK,
          "write bound subject");
    check(subject_score_set(&test_work, 0, 0, 1,
                            SCORE_VALUE, 90.0) == RESULT_IN_USE,
          "reject other subject");
    check(exam_average(&test_work, 0, 0, &average) == RESULT_OK &&
              average > 79.9 && average < 80.1,
          "single exam average");
}

static void test_exam_type_locked_after_score(void)
{
    prepare_database(&test_work);
    student_add(&test_work, "S1", "Alice", "Class1");
    exam_add(&test_work, "Midterm", "2026-01-01", EXAM_MULTI, -1);
    subject_score_set(&test_work, 0, 0, 0, SCORE_VALUE, 70.0);
    check(exam_change_type(&test_work, 0, EXAM_SINGLE, 1) == RESULT_IN_USE,
          "cannot change type after score");
}

static void test_save_and_load(void)
{
    const char *path = "test_scores.db";
    char message[256];
    prepare_database(&test_db);
    student_add(&test_db, "S1", "Alice", "Class1");
    exam_add(&test_db, "Midterm", "2026-01-01", EXAM_MULTI, -1);
    subject_score_set(&test_db, 0, 0, 0, SCORE_VALUE, 81.5);
    subject_score_set(&test_db, 0, 0, 1, SCORE_ABSENT, 0.0);
    remove(path);
    check(database_save(&test_db, path, message, sizeof(message)) == RESULT_OK,
          "save database");
    database_init(&test_saved);
    check(database_load(&test_saved, path, message, sizeof(message)) ==
              RESULT_OK,
          "load database");
    check(test_saved.student_count == 1 && test_saved.exam_count == 1,
          "load counts");
    check(test_saved.students[0].score_state[0][0] == SCORE_VALUE &&
              test_saved.students[0].score_state[0][1] == SCORE_ABSENT,
          "load score states");
    remove(path);
}

static void test_csv_rejects_mode_conflict(void)
{
    const char *path = "test_conflict.csv";
    char message[256];
    FILE *file;
    prepare_database(&test_work);
    student_add(&test_work, "S1", "Alice", "Class1");
    exam_add(&test_work, "Midterm", "2026-01-01", EXAM_MULTI, -1);
    subject_score_set(&test_work, 0, 0, 0, SCORE_VALUE, 80.0);
    subject_score_set(&test_work, 0, 0, 1, SCORE_VALUE, 90.0);

    file = fopen(path, "wb");
    check(file != NULL, "open conflict csv");
    if (file != NULL) {
        fprintf(file,
                "id,name,class,exam,date,type,subject,score\n"
                "S1,Alice,Class1,Midterm,2026-01-01,total,,75\n");
        fclose(file);
    }
    check(csv_import(&test_work, path, message, sizeof(message)) ==
              RESULT_ERROR,
          "reject conflicting csv");
    check(test_work.students[0].score_state[0][0] == SCORE_VALUE &&
              test_work.students[0].scores[0][0] > 79.9,
          "conflicting import keeps old data");
    remove(path);
}

static void test_invalid_data_file_is_rejected(void)
{
    const char *path = "test_bad.db";
    char message[256];
    FILE *file = fopen(path, "wb");
    check(file != NULL, "open bad database");
    if (file != NULL) {
        fprintf(file, "DBV3\nPASS|not-a-number\n");
        fclose(file);
    }
    database_init(&test_work);
    check(database_load(&test_work, path, message, sizeof(message)) ==
              RESULT_ERROR,
          "reject bad number in database");
    remove(path);
}

static void test_delete_shifts_related_data(void)
{
    double value;

    prepare_database(&test_work);
    student_add(&test_work, "S1", "Alice", "Class1");
    exam_add(&test_work, "First", "2026-01-01", EXAM_MULTI, -1);
    exam_add(&test_work, "Second", "2026-02-01", EXAM_MULTI, -1);
    subject_score_set(&test_work, 0, 1, 1, SCORE_VALUE, 91.0);
    check(exam_delete(&test_work, 0) == RESULT_OK, "delete first exam");
    check(exam_average(&test_work, 0, 0, &value) == RESULT_OK &&
              value > 90.9,
          "scores shift after exam delete");

    check(subject_delete(&test_work, 1) == RESULT_IN_USE,
          "cannot delete scored subject");
    check(subject_score_set(&test_work, 0, 0, 1,
                            SCORE_NONE, 0.0) == RESULT_OK,
          "clear subject score");
    check(subject_delete(&test_work, 0) == RESULT_OK,
          "delete unused subject");
    check(subject_find(&test_work, "English") == 0,
          "subject index shifts");

    student_add(&test_work, "S2", "Bob", "Class1");
    check(student_delete(&test_work, 0) == RESULT_OK,
          "delete first student");
    check(student_find_id(&test_work, "S2") == 0,
          "student index shifts");
}

static void test_csv_late_error_rolls_back(void)
{
    const char *path = "test_late_error.csv";
    char message[256];
    FILE *file = fopen(path, "wb");
    int original_count;

    prepare_database(&test_work);
    original_count = test_work.student_count;
    check(file != NULL, "open late-error csv");
    if (file != NULL) {
        fprintf(file,
                "学号,姓名,班级,考试,日期,类型,科目,成绩\n"
                "S1,Alice,Class1,,,,,\n"
                "S2,Bob,Class1,Bad,not-a-date,多科,Math,999\n");
        fclose(file);
    }
    check(csv_import(&test_work, path, message, sizeof(message)) ==
              RESULT_ERROR,
          "late csv error rejected");
    check(test_work.student_count == original_count,
          "late csv error rolls back first row");
    remove(path);
}

static void test_type_change_without_scores(void)
{
    prepare_database(&test_work);
    exam_add(&test_work, "Empty", "2026-01-01", EXAM_MULTI, -1);
    check(exam_change_type(&test_work, 0, EXAM_SINGLE, 0) == RESULT_OK,
          "type change allowed before scores");
    check(test_work.exams[0].type == EXAM_SINGLE &&
              test_work.exams[0].subject_index == 0,
          "type change stores subject");
}

static void test_score_rounding(void)
{
    int state;
    double value;

    check(parse_score_text("89.97", &state, &value) == RESULT_OK &&
              state == SCORE_VALUE && value > 89.99 && value < 90.01,
          "score rounds to one decimal");
    check(parse_score_text("89.96", &state, &value) == RESULT_OK &&
              state == SCORE_VALUE && value > 89.99 && value < 90.01,
          "near-equal scores become equal after rounding");
}

static void test_multi_exam_requires_subject(void)
{
    database_init(&test_work);
    student_add(&test_work, "S1", "Alice", "Class1");
    check(exam_add(&test_work, "EmptyMulti", "2026-01-01",
                   EXAM_MULTI, -1) == RESULT_ERROR,
          "multi exam needs subject");
}

static void test_backup_recovery(void)
{
    const char *path = "test_backup.db";
    char message[256];
    int result;

    prepare_database(&test_work);
    student_add(&test_work, "S1", "Alice", "Class1");
    remove(path);
    remove("test_backup.db.bak");
    check(database_save(&test_work, path, message, sizeof(message)) ==
              RESULT_OK,
          "initial backup save");
    student_add(&test_work, "S2", "Bob", "Class1");
    check(database_save(&test_work, path, message, sizeof(message)) ==
              RESULT_OK,
          "second backup save");
    remove(path);
    database_init(&test_saved);
    result = database_load(&test_saved, path, message, sizeof(message));
    check(result == RESULT_OK, "load from backup");
    check(test_saved.student_count == 1 &&
              strcmp(test_saved.students[0].id, "S1") == 0,
          "backup content loaded");
    check(test_saved.dirty == 1, "backup recovery requires save");
    remove(path);
    remove("test_backup.db.bak");
}

int main(void)
{
    test_total_exam_without_subjects();
    test_single_exam_binding();
    test_exam_type_locked_after_score();
    test_save_and_load();
    test_csv_rejects_mode_conflict();
    test_invalid_data_file_is_rejected();
    test_delete_shifts_related_data();
    test_csv_late_error_rolls_back();
    test_type_change_without_scores();
    test_score_rounding();
    test_multi_exam_requires_subject();
    test_backup_recovery();

    printf("\nTests passed: %d, failed: %d\n", passed_tests, failed_tests);
    return failed_tests == 0 ? 0 : 1;
}
