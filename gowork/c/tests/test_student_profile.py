# -*- coding: utf-8 -*-
"""v1.1 第8点：学生修改资料与精确学号查重测试。

全部在 c/_tmp/student_profile_runs 的临时副本上运行，不修改交付 data-lite。
覆盖：
- 按学号或姓名选中学生后，修改姓名、性别、专业、班级、入学年份；
- 直接回车保留原值，空字段可用 - 清空，入学年份边界值与非法值；
- 非法字符/超长输入仍拒绝并重输，中途 EOF 不提交半截修改；
- 全部原值不变时不写文件、不打印修改成功；
- 新增学生只按学号查重：新学号等于别人姓名/姓名片段时不应误报已存在；
- 真重复学号仍拒绝；修改资料不改变学号，不破坏成绩关联。
"""
import hashlib
import shutil
import subprocess
from pathlib import Path

C_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = C_DIR / "GradeSystemLite-v1.1-src"
SRC_DATA = PROJECT_DIR / "data-lite"
EXES = [
    ("主源码版", PROJECT_DIR / "bin" / "GradeSystemLite.exe"),
    ("精简版", PROJECT_DIR / "bin" / "GradeSystemLite-slim.exe"),
]
SCRATCH = C_DIR / "_tmp" / "student_profile_runs"
RESULTS = C_DIR / "tests" / "student_profile_results.txt"

SID = "2023010101"
SID_LAST = "2023010140"
MSG_LONG = "输入过长，请重新输入。"
MSG_BAD = "内容不能包含英文逗号、竖线或控制字符，且必须是完整的 GBK 文本，请重新输入。"
MSG_EMPTY = "内容不能为空，请重新输入。"
MSG_YEAR = "入学年份应为 1900-2100 的四位数字，或输入 0 表示未填，请重新输入。"

lines = []
stats = {"total": 0, "failed": 0}
TRANSCRIPTS = {}
FINAL_ROWS = {}


def check(ok, label):
    stats["total"] += 1
    if not ok:
        stats["failed"] += 1
        lines.append("  [FAIL] " + label)
    else:
        lines.append("  [PASS] " + label)


def tree_hash(folder):
    return {
        p.relative_to(folder).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(folder.rglob("*"))
        if p.is_file()
    }


def read_text(path):
    return path.read_bytes().decode("gbk")


def rows(path):
    return read_text(path).splitlines()


def write_rows(path, data):
    path.write_bytes(("\r\n".join(data) + "\r\n").encode("gbk"))


def gb(text):
    return text.encode("gbk")


def decode(raw):
    return raw.decode("gbk", "replace").replace("\r\n", "\n")


def fresh_work(label):
    work = SCRATCH / label
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    shutil.copytree(SRC_DATA, work / "data-lite")
    return work


def run(exe, work, payload):
    proc = subprocess.run(
        [str(exe)], cwd=str(work), input=payload,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30,
    )
    return proc.returncode, decode(proc.stdout), decode(proc.stderr)


def payload_lines(items):
    return ("\n".join(items) + "\n").encode("gbk")


def remember(exe_name, key, text, data_rows):
    TRANSCRIPTS[(exe_name, key)] = text
    FINAL_ROWS[(exe_name, key)] = data_rows


def other_files_unchanged(db, before, suffix=""):
    """老师保存会按原版口吻重写 CSV；这里只要求 courses / exams / scores 数据行完全不变。"""
    for name in ("courses.csv", "exams.csv", "scores.csv"):
        check(rows(db / name) == before[name],
              "（%s）：%s 数据行不变" % (suffix, name))


def edit_all_fields(exe_name, exe):
    work = fresh_work(exe_name + "__edit_all")
    db = work / "data-lite"
    before_students = rows(db / "students.csv")
    before_other = {n: rows(db / n) for n in ("courses.csv", "exams.csv", "scores.csv")}
    payload = payload_lines([
        "2", "9", "3",
        "唐欣怡",                 # 支持按姓名选中
        "新姓名甲", "其他", "数据科学与大数据技术", "数据2302", "2025",
        "", "0",
    ])
    rc, t, err = run(exe, work, payload)
    remember(exe_name, "edit_all", t, rows(db / "students.csv"))
    after = rows(db / "students.csv")
    expected = "2023010140,新姓名甲,其他,数据科学与大数据技术,数据2302,2025"
    check(rc == 0 and err == "", exe_name + "（全字段修改）：退出码 0、stderr 为空")
    check("正在修改 唐欣怡（2023010140）" in t and "学号是成绩关联键，本次不改" in t,
          exe_name + "（全字段修改）：按姓名选中并明示学号不修改")
    check("√ 已修改 新姓名甲（2023010140）的资料" in t,
          exe_name + "（全字段修改）：成功提示显示修改后的姓名与学号")
    check(len(after) == len(before_students) == 41 and after[1:-1] == before_students[1:-1],
          exe_name + "（全字段修改）：人数不变、前 39 条数据不变")
    check(after[-1] == expected,
          exe_name + "（全字段修改）：最后一名学生的五个资料字段全部正确落盘且无多余字段")
    check(len(after[-1].split(",")) == 6,
          exe_name + "（全字段修改）：修改后的行仍为 6 列")
    other_files_unchanged(db, before_other, exe_name + "（全字段修改）")
    check(after[0] in ("id,name,gender,major,class,enroll_year", "id,name,sex,major,class,year"),
          exe_name + "（全字段修改）：students.csv 表头仍可读")

    before_query = tree_hash(db)
    rc2, t2, err2 = run(exe, work, payload_lines(["1", "4", "2023010140", "", "0"]))
    check(rc2 == 0 and err2 == "" and "新姓名甲" in t2 and "其他" in t2
          and "数据科学与大数据技术" in t2 and "数据2302" in t2 and "入学 2025 年" in t2,
          exe_name + "（全字段修改）：重启后用学生身份查看档案，五个字段均显示新值")
    check("唐欣怡" not in t2 and "计算机2301" not in t2,
          exe_name + "（全字段修改）：旧姓名和旧班级不再出现在该生档案中")
    check(tree_hash(db) == before_query,
          exe_name + "（全字段修改）：学生只读查询不改写文件")


def edit_invalid_retry(exe_name, exe):
    work = fresh_work(exe_name + "__invalid_retry")
    db = work / "data-lite"
    before = rows(db / "students.csv")
    before_scores = rows(db / "scores.csv")
    payload = payload_lines([
        "2", "9", "3", SID,
        "坏,名", "   ",          # 非法逗号拒绝；空白姓名按回车保留原值
        "男|生", "-",            # 竖线拒绝；- 清空可空字段
        "计算\t机", "  软件工程改  ",  # 内部 Tab 拒绝；合法新专业去掉首尾空白
        "计算机2301超长班", "软件2309",
        "abc", "1899", "2101", "111111", "1" * 40, "2026",
        "", "0",
    ])
    rc, t, err = run(exe, work, payload)
    remember(exe_name, "invalid_retry", t, rows(db / "students.csv"))
    after = rows(db / "students.csv")
    expected = "2023010101,秦天宇,,软件工程改,软件2309,2026"
    check(rc == 0 and err == "", exe_name + "（非法输入重输）：退出码 0、stderr 为空")
    check("√ 已修改 秦天宇（2023010101）的资料" in t,
          exe_name + "（非法输入重输）：各项非法输入过后仍能成功修改")
    check(t.count(MSG_BAD) == 3,
          exe_name + "（非法输入重输）：姓名逗号、性别竖线、专业 Tab 各被拒绝一次")
    check(t.count(MSG_LONG) == 2,
          exe_name + "（非法输入重输）：16 字节班级、超长年份各提示一次输入过长")
    check(t.count(MSG_YEAR) == 4,
          exe_name + "（非法输入重输）：abc、1899、2101、111111 四个非法年份被拒并重输")
    check(t.count(MSG_EMPTY) == 0,
          exe_name + "（非法输入重输）：修改资料时空白表示保留，不报必填错")
    check(after[1] == expected,
          exe_name + "（非法输入重输）：合法值落盘；姓名保留原值，性别被 - 清空，专业首尾空白去掉")
    check(len(after) == len(before) and after[2:] == before[2:],
          exe_name + "（非法输入重输）：其他 39 名学生数据不变")
    check(all(x not in read_text(db / "students.csv") for x in ("坏,名", "男|生", "计算\t机")),
          exe_name + "（非法输入重输）：被拒输入未写入 students.csv")
    check(rows(db / "scores.csv") == before_scores,
          exe_name + "（非法输入重输）：scores.csv 数据行不变")


def same_values_no_write(exe_name, exe):
    work = fresh_work(exe_name + "__same_values")
    db = work / "data-lite"
    before = rows(db / "students.csv")
    before_other = {n: rows(db / n) for n in ("courses.csv", "exams.csv", "scores.csv")}
    payload = payload_lines([
        "2", "9", "3", "2023010103",
        "", "", "", "", "",             # 五个字段全部回车 = 保留
        "", "0",
    ])
    rc, t, err = run(exe, work, payload)
    remember(exe_name, "same_values", t, rows(db / "students.csv"))
    after = rows(db / "students.csv")
    check(rc == 0 and err == "", exe_name + "（全回车不改）：退出码 0、stderr 为空")
    check("未修改任何内容，不写文件" in t and "√ 已修改" not in t,
          exe_name + "（全回车不改）：提示未修改且没有成功修改消息")
    check(after[1:] == before[1:] and len(after) == 41,
          exe_name + "（全回车不改）：40 行学生数据逐行保持原样")
    other_files_unchanged(db, before_other, exe_name + "（全回车不改）")


def eof_atomic(exe_name, exe):
    work = fresh_work(exe_name + "__eof_atomic")
    db = work / "data-lite"
    before = rows(db / "students.csv")
    before_scores = rows(db / "scores.csv")
    # 已输入新姓名和性别，但后续遇到 EOF：不能把半截资料写进数组或文件。
    payload = gb("2\n9\n3\n2023010102\n半途改名\n新性别\n")
    rc, t, err = run(exe, work, payload)
    remember(exe_name, "eof_atomic", t, rows(db / "students.csv"))
    after = rows(db / "students.csv")
    check(rc == 0 and err == "", exe_name + "（中途 EOF）：退出码 0、stderr 为空")
    check("√ 已修改" not in t and "半途改名" not in read_text(db / "students.csv"),
          exe_name + "（中途 EOF）：没有提交消息，修改到一半的姓名未写入文件")
    check(after[1:] == before[1:] and len(after) == len(before) == 41,
          exe_name + "（中途 EOF）：40 名学生（含原姓名/性别）全部保持原样")
    check(rows(db / "scores.csv") == before_scores,
          exe_name + "（中途 EOF）：scores.csv 数据行不变")


def exact_id_duplicate(exe_name, exe):
    work = fresh_work(exe_name + "__exact_id")
    db = work / "data-lite"
    originals = rows(db / "students.csv")
    fixture = list(originals)
    p1 = fixture[1].split(",")
    p1[1] = "2023999901"                        # 姓名正好等于新增候选学号
    fixture[1] = ",".join(p1)
    p2 = fixture[2].split(",")
    p2[1] = "含2023999902片段"                   # 姓名包含新增候选学号片段
    fixture[2] = ",".join(p2)
    write_rows(db / "students.csv", fixture)
    before = rows(db / "students.csv")
    before_other = {n: rows(db / n) for n in ("courses.csv", "exams.csv", "scores.csv")}

    payload = payload_lines([
        "2", "9", "1", "2023999901", "新同学甲", "男", "计算机科学与技术", "计算机2303", "2024", "",
        "9", "1", "2023999902", "新同学乙", "女", "软件工程", "软件2304", "2025", "",
        # 原学号 2023010101 是新学号的前缀；新学号 20230101010 又以原学号为前缀。
        # 精确查重只认完整相等，这两种情况都应当允许新增。
        "9", "1", "202301010", "短号前缀", "男", "信息安全", "计算机2305", "2026", "",
        "9", "1", "20230101010", "长号前缀", "女", "信息管理与信息系统", "计算机2306", "2026", "",
        "9", "1", "2023999901", "",  # 真重复：已存在 -> wait_enter
        "0",
    ])
    rc, t, err = run(exe, work, payload)
    after = rows(db / "students.csv")
    remember(exe_name, "exact_id", t, after)
    check(rc == 0 and err == "", exe_name + "（精确学号查重）：退出码 0、stderr 为空")
    check("√ 已新增 新同学甲（2023999901）" in t,
          exe_name + "（精确学号查重）：新学号等于别人姓名时仍可新增（不被姓名查找误伤）")
    check("√ 已新增 新同学乙（2023999902）" in t,
          exe_name + "（精确学号查重）：新学号是别人姓名片段时仍可新增")
    check("√ 已新增 短号前缀（202301010）" in t,
          exe_name + "（精确学号查重）：新学号是旧学号的前缀时仍可新增")
    check("√ 已新增 长号前缀（20230101010）" in t,
          exe_name + "（精确学号查重）：旧学号是新学号的前缀时仍可新增")
    check(t.count("× 学号 2023999901 已存在") == 1,
          exe_name + "（精确学号查重）：学号真的重复时仍明确拒绝")
    check(len(after) == 45 and after[1:41] == before[1:] and after[41:] == [
        "2023999901,新同学甲,男,计算机科学与技术,计算机2303,2024",
        "2023999902,新同学乙,女,软件工程,软件2304,2025",
        "202301010,短号前缀,男,信息安全,计算机2305,2026",
        "20230101010,长号前缀,女,信息管理与信息系统,计算机2306,2026",
    ], exe_name + "（精确学号查重）：只新增四位；重复尝试未追加行，原 40 行均未变")
    check(len(set(x.split(",")[0] for x in after[1:])) == 44,
          exe_name + "（精确学号查重）：40 名原学生加 4 名新生，44 个学号互不重复")
    check(all(len(x.split(",")) == 6 for x in after[-4:]),
          exe_name + "（精确学号查重）：新增四人的资料均为正确 6 列")
    other_files_unchanged(db, before_other, exe_name + "（精确学号查重）")
    check(all(x in read_text(db / "students.csv") for x in ("含2023999902片段", "2023999901,新同学甲")),
          exe_name + "（精确学号查重）：原数据行与新增行均正常保留")


def year_boundaries(exe_name, exe):
    work = fresh_work(exe_name + "__year_bounds")
    db = work / "data-lite"
    original = rows(db / "students.csv")
    base = next(x for x in original[1:] if x.startswith(SID + ","))
    all_t = ""
    for value in ("1900", "2100", "0", "2024"):
        payload = payload_lines(["2", "9", "3", SID, "", "", "", "", value, "", "0"])
        rc, t, err = run(exe, work, payload)
        all_t += t
        data = rows(db / "students.csv")
        expected = base.rsplit(",", 1)[0] + "," + value
        check(rc == 0 and err == "" and "√ 已修改 秦天宇（2023010101）的资料" in t
              and data[1] == expected and len(data) == 41,
              exe_name + "（年份边界 %s）：年份被接受并正确写入" % value)
        check(t.count(MSG_YEAR) == 0,
              exe_name + "（年份边界 %s）：没有误报年份非法" % value)
    remember(exe_name, "year_bounds", all_t, rows(db / "students.csv"))


def missing_student(exe_name, exe):
    work = fresh_work(exe_name + "__missing")
    db = work / "data-lite"
    before = rows(db / "students.csv")
    payload = payload_lines(["2", "9", "3", "没有这个人", "", "0"])
    rc, t, err = run(exe, work, payload)
    remember(exe_name, "missing", t, rows(db / "students.csv"))
    check(rc == 0 and err == "", exe_name + "（未找到学生）：退出码 0、stderr 为空")
    check("× 未找到该学生" in t and "√ 已修改" not in t,
          exe_name + "（未找到学生）：给出未找到提示，不进入修改")
    check(rows(db / "students.csv")[1:] == before[1:],
          exe_name + "（未找到学生）：学生数据保持不变")


def static_checks():
    for p in (PROJECT_DIR / "src-lite" / "GradeSystemLite.c",
              PROJECT_DIR / "src-lite" / "GradeSystemLite-slim.c"):
        txt = read_text(p)
        name = p.name
        check("int find_student_by_id(" in txt, name + "：有独立 find_student_by_id 实现")
        check("if (find_student_by_id(buf) >= 0)" in txt,
              name + "：新增学生的查重改调 find_student_by_id")
        admin = txt[txt.index("void page_student_admin(void)"):txt.index("[10] 报表导出")]
        check("[3] 修改资料" in admin and "edit_student_text" in admin and "input_student_year" in admin,
              name + "：学生管理菜单和修改入口存在")
        check("find_student(buf) >= 0" not in admin.split("if (c[0] == '1')", 1)[1].split("else if", 1)[0],
              name + "：新增分支不再用姓名/片段查找判学号重复")
        check("save_students(DATA_DIR);" in admin and admin.count("save_students(DATA_DIR);") == 2,
              name + "：新增和修改成功时各自保存，未修改分支不保存")


def main():
    global lines
    if SCRATCH.exists():
        shutil.rmtree(SCRATCH)
    SCRATCH.mkdir(parents=True)
    original = tree_hash(SRC_DATA)
    lines.append("v1.1 学生修改资料与精确学号查重测试结果（2026-12-17）")
    lines.append("=" * 60)
    lines.append("说明：每个场景使用 data-lite 的临时副本；交付 data-lite 只读。")
    lines.append("")

    for exe_name, exe in EXES:
        lines.append("## " + exe_name)
        edit_all_fields(exe_name, exe)
        edit_invalid_retry(exe_name, exe)
        same_values_no_write(exe_name, exe)
        eof_atomic(exe_name, exe)
        exact_id_duplicate(exe_name, exe)
        year_boundaries(exe_name, exe)
        missing_student(exe_name, exe)
        lines.append("")

    lines.append("## 主源码版 / 精简版对照")
    for key, title in (
        ("edit_all", "全字段修改完整输出"),
        ("invalid_retry", "非法输入重输并成功修改的完整输出"),
        ("same_values", "全回车不改完整输出"),
        ("eof_atomic", "中途 EOF 的完整输出"),
        ("exact_id", "精确学号查重与新增的完整输出"),
        ("year_bounds", "年份边界最后一轮完整输出"),
        ("missing", "未找到学生完整输出"),
    ):
        check(TRANSCRIPTS[("主源码版", key)] == TRANSCRIPTS[("精简版", key)],
              title + "：两版逐字节一致")
        check(FINAL_ROWS[("主源码版", key)] == FINAL_ROWS[("精简版", key)],
              title + "：两版最终 students.csv 各行一致")
    static_checks()
    check(tree_hash(SRC_DATA) == original,
          "交付目录 data-lite 四张 CSV 未被测试修改（SHA-256 前后一致）")
    lines.append("=" * 60)
    lines.append("总计检查：%d 项，失败：%d 项" % (stats["total"], stats["failed"]))
    lines.append("结论：" + ("全部通过" if stats["failed"] == 0 else "有失败，请查看 [FAIL]"))
    RESULTS.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("checks=%d failed=%d" % (stats["total"], stats["failed"]))
    if stats["failed"]:
        for line in lines:
            if "[FAIL]" in line:
                print(line)
    return 1 if stats["failed"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
