# GradeSystemLite — Student Grade Management System (Freshman Edition)

A student grade management system written in **pure C (C17)**, in a **single source file**,
using only first-semester freshman syntax. It ships with a **rule-based local AI assistant**
(no network, no LLM) and works on a realistic semester dataset.

- **Version:** 0.0.1
- **Language:** C17, single file, no pointer variables, no `malloc`, no function pointers, no WinAPI, no sockets
- **Platforms:** Windows, Linux, macOS — the code only uses `<stdio.h>`, `<string.h>`, `<math.h>`, `<ctype.h>`
- **Interface:** plain-text console, fixed-width ASCII tables (`+ - |`) and `#` bar charts
- **Data:** four CSV tables (students / courses / scores / exams), **three exams per semester**, editable in Excel
- **Roles:** Student (read-only, own data only) and Teacher (full access)
- **AI:** local keyword routing + deterministic C computation; every number is computed, never invented
- **Output:** a zero-dependency executable (`bin/GradeSystemLite.exe` after building; prebuilt binaries ship via Releases)

> This is the **English edition** of the project. All UI text, comments, sample data and reports
> are in English, and the source is pure ASCII, so it compiles and runs the same way on any platform.
>
> Siblings in this repository: [`c-terminal-chinese`](../c-terminal-chinese/) (GBK Chinese console
> edition) and [`web`](../web/) (zero-dependency offline web edition, v0.0.2).

---

## 1. Quick start

### Option A — run the prebuilt Windows executable (from Releases)

Prebuilt binaries are **not stored in git**; download the release zip from the repository's
**Releases** page. It ships `GradeSystemLite.exe` next to `data-lite/`, so after unzipping you
can double-click the exe directly.

The program reads `data-lite/` relative to the **current working directory**: when running a
self-built `bin/GradeSystemLite.exe`, do so from this directory (the folder that contains
`data-lite/`), e.g. `make run`.

### Option B — build with GCC (Windows / Linux / macOS)

```sh
make            # builds bin/GradeSystemLite (or .exe on Windows)
make run        # build and run
make slim       # build the comment-stripped slim variant
```

Or compile directly:

```sh
cc -std=c17 -O2 -o bin/GradeSystemLite src/GradeSystemLite.c -lm
```

### Option C — build with MSVC (Windows)

```bat
build.bat
```

Requires Visual Studio 2019+ with the C++ desktop workload. The script locates MSVC and the
Windows SDK via `vswhere` and statically links the CRT (`/MT`).

> **No `/utf-8` flag is needed.** The English source is pure ASCII, so there is no encoding
> mismatch between the source, the compiler and the console.

### First three things to try

1. `[1] Grades` → type a name or student ID → pick an exam (number, name, or date) → transcript.
   After viewing, answer `y` to switch exam without leaving the page.
2. `[13] Forecast` → type a student → least-squares line fit over the three exams + next-exam
   prediction + per-course slopes.
3. `[11] AI helper` → ask e.g. `How did Bob Li do in the midterm`, `Who failed`,
   `Predict Bob Li next score`, `Which course is hardest`.

---

## 2. The fourteen function pages

| # | Page | Who | What it does |
|---|------|-----|--------------|
| 1 | Grades | both | Transcript for one student in one exam: overall score, class/grade rank, per-course delta vs course mean |
| 2 | Overview | teacher | School-wide stats, three-exam trend, per-course stats, class comparison |
| 3 | Roster | teacher | All students with weighted mean, GPA and rank |
| 4 | Profile | both | Full student profile: basic info, three-exam overview, per-course scores, conclusion |
| 5 | Ranking | both | Ranked list (students see only their own row) |
| 6 | Courses | both | Course analysis: mean/median/max/min/std-dev, pass/excellent rate, score distribution, top 5 |
| 7 | Fail alert | teacher | Students with failing records + advice (retake / meet parents) |
| 8 | Score entry | teacher | Enter or edit scores course by course (Enter = skip, `-1` = absent, `q` = finish) |
| 9 | Students | teacher | Add / delete / edit students (delete cascades to scores, with confirmation) |
| 10 | Export | teacher | Write grade summary CSV, three-exam comparison CSV, and a plain-text analysis report |
| 11 | AI helper | both | Rule-based Q&A; students may only ask about themselves or class stats |
| 12 | Switch exam | both | Change the current exam view (Opening / Midterm / Final) |
| 13 | Forecast | both | Least-squares trend fit + prediction interval + ASCII chart + per-course slopes |
| 14 | Course mgr | teacher | Rename a course (zero score migration) or add a course + batch-enter the whole class |

`[15]` leaves the current role (back to role selection); `[0]` saves (teacher) and exits.

---

## 3. Built-in data (a realistic grade distribution)

`data-lite/` holds a full semester — **the same 40 students sit three exams**, not three fake rows:

| Item | Value |
|---|---|
| Students | 40 (3 classes: CS2301 / CS2302 / SE2301) |
| Courses | 6 (Calculus, English, C Programming, Data Structures, Linear Algebra, Physics) |
| Exams | 3 (Opening / Midterm / Final) |
| Score records | 720 (including 9 absences) |
| Mean trend | 66.84 → 71.74 → 76.67 |
| Pass-rate trend | 71.6% → 86.6% → 89.0% |
| Fail count | 67 → 32 → 26 |

The three exams are not copies: the Opening exam reflects "summer forgetting + not yet adjusted"
(lower mean, larger spread); by the Final most students improve while a few fall behind (each
student has an independent growth slope). So questions like "who improved" / "who is declining"
produce genuine conclusions. The data also keeps realistic "messy" features: lopsided students
(one course suddenly drops 20 points), absences (stored as `-1`, excluded from means), low-score
clustering (Physics is weakest), and between-class differences.

**Use your own data:** open the CSVs in any editor and save as plain ASCII / UTF-8. Keep the
column layout. The program reads `data-lite/` from the working directory.

---

## 4. Core mechanisms

### 4.1 Exam as a column, not three tables

```c
struct score { char sid[16]; char cid[8]; int exam; double sc; };  /* exam: 0/1/2 */
```

Adding an `exam` column means every statistics function only gains one filter condition; loading,
stats, export and alerts never need three separate branches. Because ranking, alerts, course
analysis and reports all read through `get_score` / `stat_course`, **switching the exam view makes
all those pages follow automatically**. Only cross-exam comparisons (trend, "vs last") explicitly
iterate over exams.

Scores are stored as four columns:

```
student_id,course_id,exam,score
2023010101,C01,0,72.9
```

### 4.2 Deleting a student: the hard part is the foreign-key index

Scores reference students by **array index**. After removing `stu[3]`, every later index must
shift down by one, otherwise scores silently attach to the wrong student:

```c
for (i = 0; i < nsc; i++) {
    if (strcmp(sc[i].sid, del_id) == 0) continue;   /* drop this student's scores */
    sc[w++] = sc[i];
}
nsc = w;
```

Missing this step raises **no error** — it just makes ranks and means mysteriously wrong, the most
dangerous class of bug. Deletion always asks for confirmation (`type yes`).

### 4.3 "Pending" is not "Absent"

A new course may have scores for only some exams. The transcript, profile and exported CSV first
check **whether a record exists**:

- record exists and `score == -1` → **Absent** (the student really did not sit)
- no record at all → **Pending** (not entered yet, or that exam was not held for this course)

The course-analysis page never fakes a `0.00` mean for an empty exam; it shows a dedicated empty
state and lists the per-exam record counts so you can see exactly which exam is missing.

### 4.4 Course rename is free; adding a course backfills the class

Scores store the **course ID** (`C01`), not the name. Renaming "Calculus" only edits one line of
`courses.csv`; all 720 score records are untouched. The trade-off is that **course names must be
unique** (both the UI and the AI use the name as a lookup key), so rename/add both check for
duplicates.

Adding a course does **not** insert 40 zero-score placeholders (that would wreck the mean and
ranking). Instead it immediately guides batch entry: pick an exam → enter a score per student.
Enter skips, `-1` marks absent, `q` finishes early; whatever was entered is saved at once, and the
rest can be filled later in `[8] Score entry`.

### 4.5 Trend forecast: why a line, not a curve

Three exams are three points. A quadratic `y = ax² + bx + c` passes all three exactly
(**R² ≡ 1**) — a "perfect fit" with zero predictive power, textbook overfitting. So the program
fixes a **least-squares line** `y = a + b·x` (x = 1,2,3):

```
b = Σ(xᵢ-x̄)(yᵢ-ȳ) / Σ(xᵢ-x̄)²
a = ȳ - b·x̄
R² = 1 - SSE/SST          (closer to 1 = more line-like)
σ  = √(SSE/(n-2))         (residual std-dev, used for the prediction interval)
```

It always reports three things together: the **slope** (average change per exam), **R²** (how
trustworthy the slope is), and a **prediction interval** (`±1.96σ`). Courses with R² < 0.3 get a
`*` next to the trend word, flagging that the direction is only indicative. The ASCII chart marks
actual scores with `*` and the predicted point with `o`.

### 4.6 The AI assistant is rule-based and honest

The assistant extracts the student name/ID and exam from the question (case-insensitive substring
match), then routes by keyword into: trend prediction, ranking, profile analysis, fail list,
pass-rate/mean, and hardest course. **Every number in the answer is computed live in C** — nothing
is guessed or invented. Unrecognized questions get an honest "this machine runs offline; I only
answer the listed question types by rules." Students may only ask about themselves or class stats.

---

## 5. Syntax scope (for the course defense)

| Used | Typical chapter | Role in the program |
|---|---|---|
| `int` / `double` / `char[]` | 2–3 | scores, credits, IDs, names |
| `if-else` / `switch` / `for` / `while` | 4–5 | 14-way menu `switch`, loops |
| 1-D / 2-D arrays | 6 | `stu[]`, `sc[]`, `examname[3][16]`, chart `grid[12][4]` |
| string functions | 6 | `strcmp` / `strcpy` / `strcat` / `strlen` / `strstr` |
| functions | 7 | ~80 functions, arrays as parameters |
| structs | 9 | `student / course / score / stat / fit` |
| struct returned by value | 9 | `struct stat calc_stat(...)` — no output pointers |
| file I/O | 10 | `fopen` / `fgets` / `fprintf` / `fclose` |
| `#define` constants | 2 | `MAX_STUDENTS 500`, `MAX_COURSES 32`, `MAX_EXAMS 3` |
| `sqrt` / `fabs` | 3 | std-dev, residuals |

| Deliberately avoided | Why | Instead |
|---|---|---|
| pointer variables / output params | later chapter | array parameters, struct return |
| `malloc` / `free` | later chapter | fixed-size global arrays |
| function pointers / `qsort` | beyond syllabus | hand-written bubble sort |
| WinAPI / sockets / HTTP | beyond syllabus | fixed-width tables, local rule-based AI |
| hand-written UTF-8 decode | beyond syllabus | plain ASCII text |

---

## 6. Numerical consistency

Key baseline figures (the shipped `data-lite`):

```
Opening 66.84  71.6%   ·   Midterm 71.74  86.6%   ·   Final 76.67  89.0%
valid records 236 / 239 / 236, absences 9, fail count 67 / 32 / 26
```

Renaming a course changes one line of `courses.csv` and leaves all 720 score records byte-for-byte
unchanged. Adding a course and entering 40 students grows `scores.csv` from 720 to 760 rows while
the original 720 stay identical. Adding/deleting a student keeps the remaining scores correctly
associated (index migration verified).

---

## 7. File layout

```
c-terminal-english/
├─ README.md                  this file
├─ Makefile                   GCC build (Windows / Linux / macOS)
├─ build.bat                  MSVC one-click build (Windows)
├─ src/
│  ├─ GradeSystemLite.c       single-file source, full comments (~3200 lines)
│  └─ GradeSystemLite-slim.c  same code, comments/blank lines stripped (~3000 lines)
└─ data-lite/
   ├─ students.csv            40 students
   ├─ courses.csv             6 courses (editable in [14])
   ├─ scores.csv              720 score records (three exams)
   └─ exams.csv               exam date labels (editable)
```

`bin/` is created by the build and git-ignored; prebuilt static Windows executables ship via
**Releases** (zero dependency).

The **slim** variant is the same code with in-function explanatory comments and blank lines
removed; the per-function purpose headers and `[N] page` section titles are kept as signposts.
Build it with `make slim` or `build.bat slim`.

---

## 8. FAQ

**"Could not read data-lite/students.csv."**
The exe is not running with the project root as its working directory. Run it from the folder
that contains `data-lite/` (e.g. `./bin/GradeSystemLite.exe` from the root, or `make run`).

**Why does renaming a course not misalign scores?**
`struct score` stores the course **ID** (`cid`, e.g. `C01`), not the name. Renaming only touches
the name column of `courses.csv`; no score record needs migrating.

**Can I edit the CSVs in Excel?**
Yes. Save as plain CSV (ASCII / UTF-8). Blank score cells mean "pending", `-1` means "absent".
Keep `exam` within 0/1/2 — invalid rows are rejected on load.

**Is the AI connected to a model?**
No. This edition is fully offline and rule-based. Every figure is computed in C; the sentences are
templates, not model output.

---

## 9. Known limits

- Sized for teaching: up to 500 students / 32 courses (`MAX_*` macros). Linear scans are fine at
  this scale; for much larger data, add an index or use SQLite.
- Course management supports **rename** and **add**, not **delete**: deleting a course would cascade
  to all its scores across exams (irreversible), so it is intentionally not exposed.
- The student role is a self-declared, read-only identity (student ID), not account-level security.
- Trend prediction is a small-sample (3-point) extrapolation, for teaching reference only.

---

## 10. Localization note

This English edition was produced from the original Chinese freshman project by translating every
UI string, code comment, sample record and report into English, and converting the source from GBK
to pure ASCII. Two small, behavior-preserving adaptations were made for English text:

- name / course / exam / keyword matching is now **case-insensitive** (ASCII), so `bob li`,
  `Bob Li` and `BOB LI` all resolve the same way;
- a few fixed table-column widths were widened to fit longer English labels.

The data model, statistics, ranking, fitting and CSV format are unchanged.