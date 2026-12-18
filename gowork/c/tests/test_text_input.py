# -*- coding: utf-8 -*-
"""v1.1 第5点：文本输入校验测试。

全部在 c/_tmp/text_input_runs 的临时副本上运行，不修改交付 data-lite。
覆盖：
- 学生新增的学号、姓名、性别、专业、班级字段；
- 课程改名的新课程名，课程新增的课号、课程名、任课教师；
- 超长输入（含把 GBK 汉字从中间截断）、英文逗号、竖线、控制字符、
  非法 GBK 字节、必填空值会拒绝并让用户重输；可空字段允许留空；
- 首尾空格/Tab 被去掉，字段中间的普通空格 / 全角标点保留；
- 加载 exams.csv 时拒绝非法日期（格式/月份/天数/平年闰年），合法闰日仍加载。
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
SCRATCH = C_DIR / "_tmp" / "text_input_runs"
RESULTS = C_DIR / "tests" / "text_input_results.txt"

SID = "2023010101"
MSG_LONG = "输入过长，请重新输入。"
MSG_BAD = "内容不能包含英文逗号、竖线或控制字符，且必须是完整的 GBK 文本，请重新输入。"
MSG_EMPTY = "内容不能为空，请重新输入。"
QUERY_PAYLOAD = "1\n1\n%s\n2\nn\n0\n" % SID

lines = []
stats = {"total": 0, "failed": 0}
TRANSCRIPTS = {}
DATE_OUTPUTS = {}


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


def write_text(path, text):
    path.write_bytes(text.encode("gbk"))


def rows(path):
    return read_text(path).splitlines()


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
    """payload 是 bytes（允许喂非法 GBK 字节）；stdout/stderr 按 GBK 解码。"""
    proc = subprocess.run(
        [str(exe)], cwd=str(work), input=payload,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30,
    )
    return proc.returncode, decode(proc.stdout), decode(proc.stderr)


def remember(exe_name, key, text):
    TRANSCRIPTS[(exe_name, key)] = text


def student_add(exe_name, exe):
    work = fresh_work(exe_name + "__student_add")
    db = work / "data-lite"
    before_tree = tree_hash(db)
    before = rows(db / "students.csv")
    before_data = before[1:]
    valid_name = "文本，校验生"          # 全角逗号是合法 GBK，不是 CSV 分隔符
    payload = b"".join([
        b"2\n",                                  # 老师
        b"9\n1\n",                               # 学生管理 -> 新增
        b"2023,9901\n",                          # 学号：英文逗号 -> 拒绝
        b"1234567890123456\n",                   # 学号：16 字节超过 id 的 15 字节上限 -> 拒绝重输
        b"  2023999901  \n",                     # 学号：合法，首尾空格要去掉
        gb("张" * 20) + b"\n",                    # 姓名：40 字节超长，会切到半个汉字
        b"\xd5\xff\n",                           # 姓名：非法 GBK 尾字节 -> 拒绝
        gb("测试,甲\n"),                          # 姓名：英文逗号 -> 拒绝
        gb("测试|乙\n"),                          # 姓名：竖线 -> 拒绝
        gb("测试\t丙\n"),                         # 姓名：内部 Tab 控制字符 -> 拒绝
        b"   \n",                                # 姓名：必填空值 -> 拒绝
        gb("  " + valid_name + "  \n"),          # 姓名：合法，首尾空格去掉
        gb("男|生\n"),                            # 性别：竖线 -> 拒绝
        b"\n",                                   # 性别：可空 -> 接受
        gb("计算机,科学\n"),                      # 专业：英文逗号 -> 拒绝
        gb("计算机科学与技术\n"),                  # 专业：合法
        gb("计算机|2301\n"),                      # 班级：竖线 -> 拒绝
        gb("  计算机2301  \n"),                   # 班级：合法并 trim
        b"2024\n",                               # 入学年份（原有数字输入不变）
        b"\n",                                   # 新增成功后的 wait_enter
        b"0\n",                                  # 老师保存并退出系统
    ])
    rc, t, err = run(exe, work, payload)
    remember(exe_name, "student_add", t)
    after_tree = tree_hash(db)
    after_lines = rows(db / "students.csv")
    after_data = after_lines[1:]
    expected_row = "2023999901," + valid_name + ",,计算机科学与技术,计算机2301,2024"
    raw_students = read_text(db / "students.csv")

    check(rc == 0 and err == "", exe_name + "（学生新增）：退出码 0、stderr 为空")
    check("√ 已新增 " + valid_name + "（2023999901）" in t,
          exe_name + "（学生新增）：输入合法后成功新增并提示")
    check(t.count(MSG_LONG) == 1,
          exe_name + "（学生新增）：40 字节中文姓名只触发 1 次超长提示")
    check(t.count(MSG_BAD) == 8,
          exe_name + "（学生新增）：8 次非法字符/非法 GBK 输入均被拒绝并重输")
    check(t.count(MSG_EMPTY) == 1,
          exe_name + "（学生新增）：必填姓名的空白输入被拒绝并重输")
    check(t.count("学号太长") == 1,
          exe_name + "（学生新增）：16 字节学号提示太长并在原输入处重试")
    check(len(after_data) == len(before_data) + 1 == 41 and after_data[:-1] == before_data,
          exe_name + "（学生新增）：只新增 1 人，原 40 行数据不变")
    check(after_data[-1] == expected_row,
          exe_name + "（学生新增）：保存行正确：首尾空白被去掉，性别留空，字段顺序不变")
    check(len(after_data[-1].split(",")) == 6,
          exe_name + "（学生新增）：新增行正好 6 个 CSV 字段，姓名中的全角逗号未被当分隔符")
    check(all(x not in raw_students for x in ("测试,甲", "测试|乙", "测试\t丙", "男|生", "计算机,科学", "计算机|2301")),
          exe_name + "（学生新增）：非法输入均未写入 students.csv")
    check(all(after_tree[k] == v for k, v in before_tree.items() if k != "students.csv"),
          exe_name + "（学生新增）：scores.csv / courses.csv / exams.csv 逐字节未变")
    # students.csv 在老师保存时可能按原版行为改写表头，只比较数据行。
    check(after_lines[0] in ("id,name,gender,major,class,enroll_year", "id,name,sex,major,class,year"),
          exe_name + "（学生新增）：students.csv 仍是可读的有效表头")

    # 学生已不能查看[3]学生名单，改用老师身份验证重启后的名册。
    rc2, t2, _ = run(exe, work, b"2\n3\n\n0\n")
    check(rc2 == 0 and "共 41 名学生" in t2 and valid_name in t2,
          exe_name + "（学生新增）：重启后老师的学生名单能看到新增的 41 人")


def course_rename(exe_name, exe):
    work = fresh_work(exe_name + "__course_rename")
    db = work / "data-lite"
    before_scores = rows(db / "scores.csv")
    before_courses = rows(db / "courses.csv")
    payload = b"".join([
        b"2\n",                                  # 老师
        b"14\n1\n",                              # 课程管理 -> 修改科目名称
        b"C01\n",                                # 查找 C01
        gb("长" * 20) + b"\n",                   # 40 字节超长课名 -> 拒绝
        gb("数学,作弊\n"),                        # 英文逗号 -> 拒绝
        gb("数学|作弊\n"),                        # 竖线 -> 拒绝
        b"\n",                                   # 必填空值 -> 拒绝
        gb("  高等数学改  \n"),                   # 合法课名，首尾空格去掉
        b"\n",                                   # 改名后的“按回车确认”
        b"0\n",                                  # 老师保存并退出系统
    ])
    rc, t, err = run(exe, work, payload)
    remember(exe_name, "course_rename", t)
    after_courses = rows(db / "courses.csv")
    after_scores = rows(db / "scores.csv")
    txt = read_text(db / "courses.csv")

    check(rc == 0 and err == "", exe_name + "（课程改名）：退出码 0、stderr 为空")
    check("√ 已改名为「高等数学改」" in t, exe_name + "（课程改名）：非法输入被拒后合法新名保存成功")
    check(t.count(MSG_LONG) == 1 and t.count(MSG_BAD) == 2 and t.count(MSG_EMPTY) == 1,
          exe_name + "（课程改名）：超长/逗号/竖线/空值各按预期给出提示")
    check(len(after_courses) == len(before_courses) and after_courses[1:] == [
        "C01,高等数学改,4.0,张伟" if i == 0 else x for i, x in enumerate(before_courses[1:])
    ], exe_name + "（课程改名）：只把 C01 课名改为合法新名，其他课程不变")
    check(all(x not in txt for x in ("数学,作弊", "数学|作弊")),
          exe_name + "（课程改名）：非法课名未写入 courses.csv")
    check(after_scores[1:] == before_scores[1:], exe_name + "（课程改名）：scores.csv 数据行不变（仍按 C01 关联）")


def course_add(exe_name, exe):
    work = fresh_work(exe_name + "__course_add")
    db = work / "data-lite"
    before_courses = rows(db / "courses.csv")
    before_scores = rows(db / "scores.csv")
    payload = b"".join([
        b"2\n",                                  # 老师
        b"14\n2\n",                              # 课程管理 -> 新增科目
        b"C,99\n",                               # 课号逗号 -> 拒绝
        b"  C99  \n",                            # 合法课号并 trim
        gb("新|课程\n"),                          # 课程名竖线 -> 拒绝
        gb("新,课程\n"),                          # 课程名逗号 -> 拒绝
        b"\n",                                   # 课程名空值 -> 拒绝
        gb("  应用写作  \n"),                     # 合法课程名并 trim
        b"2.0\n",                                # 学分（原有数字输入不变）
        gb("王|老师\n"),                          # 教师竖线 -> 拒绝
        b"\n",                                   # 任课教师可空 -> 接受
        b"q\n",                                  # pick_exam：跳过批量录成绩
        b"\n",                                   # “已跳过录入”的 wait_enter
        b"0\n",                                  # 老师保存并退出系统
    ])
    rc, t, err = run(exe, work, payload)
    remember(exe_name, "course_add", t)
    after_courses = rows(db / "courses.csv")
    after_scores = rows(db / "scores.csv")
    txt = read_text(db / "courses.csv")

    check(rc == 0 and err == "", exe_name + "（课程新增）：退出码 0、stderr 为空")
    check("√ 已新增《应用写作》，2.0 学分" in t and "已跳过录入" in t,
          exe_name + "（课程新增）：非法输入被拒后成功新增，q 跳过录入")
    check(t.count(MSG_BAD) == 4 and t.count(MSG_EMPTY) == 1,
          exe_name + "（课程新增）：课号逗号/课名逗号/课名竖线/教师竖线均拒绝；空课名拒绝")
    check(len(after_courses) == len(before_courses) + 1 and after_courses[1:-1] == before_courses[1:],
          exe_name + "（课程新增）：只新增 1 门课，原课程不变")
    check(after_courses[-1] == "C99,应用写作,2.0,",
          exe_name + "（课程新增）：保存行正确：课号/课名 trim、教师留空")
    check(len(after_courses[-1].split(",")) == 4,
          exe_name + "（课程新增）：新增课程行正好 4 个 CSV 字段")
    check(all(x not in txt for x in ("C,99", "新|课程", "新,课程", "王|老师")),
          exe_name + "（课程新增）：非法课号/课名/教师均未写入 courses.csv")
    check(after_scores[1:] == before_scores[1:],
          exe_name + "（课程新增）：跳过录入后 scores.csv 数据行不变")

    rc2, t2, _ = run(exe, work, b"2\n14\n0\n0\n")
    check(rc2 == 0 and "C99" in t2 and "应用写作" in t2,
          exe_name + "（课程新增）：重启进入课程表能看到有效的新课 C99 / 应用写作")


def date_rules(exe_name, exe):
    work = fresh_work(exe_name + "__date_rules")
    db = work / "data-lite"
    base = read_text(db / "exams.csv")
    old_line = "1,期中考,2026-10-24"
    if base.count(old_line) != 1:
        raise AssertionError("exams.csv 原始行不符合预期")
    cases = [
        ("2026-1-01", "非法01", "短月份，不是 YYYY-MM-DD"),
        ("2026-00-15", "非法02", "月份为 00"),
        ("2026-13-01", "非法03", "月份为 13"),
        ("2026-04-31", "非法04", "4 月只有 30 天"),
        ("2026-02-29", "非法05", "2026 平年没有 2 月 29 日"),
        ("2026-1O-24", "非法06", "含字母 O 不是数字"),
        ("2026/10/24", "非法07", "分隔符不是 -"),
        ("1899-12-31", "非法08", "年份小于 1900"),
        ("3000-01-01", "非法09", "年份大于 2999"),
        ("2026-10-00", "非法10", "日为 00"),
        ("2026-10-240", "非法11", "长度超过 10"),
    ]
    date_outputs = []
    for bad_date, name, why in cases:
        write_text(db / "exams.csv", base.replace(old_line, "1,%s,%s" % (name, bad_date), 1))
        before = tree_hash(db)
        rc, t, err = run(exe, work, QUERY_PAYLOAD.encode("gbk"))
        date_outputs.append(t)
        check(rc == 0 and err == "", exe_name + "（日期校验 %s）：读取后程序仍正常退出" % bad_date)
        check(name not in t and bad_date not in t and "期中考" in t and "2026-10-24" in t,
              exe_name + "（日期校验 %s）：%s -> 拒绝该行，保留默认期中考/2026-10-24" % (bad_date, why))
        check(tree_hash(db) == before, exe_name + "（日期校验 %s）：学生只读退出不改写 CSV" % bad_date)

    valid_cases = [
        ("2024-02-29", "闰日考试", "闰年 2 月 29 日合法"),
        ("2026-12-31", "年末考试", "普通合法日期"),
    ]
    for good_date, name, why in valid_cases:
        write_text(db / "exams.csv", base.replace(old_line, "1,%s,%s" % (name, good_date), 1))
        before = tree_hash(db)
        rc, t, err = run(exe, work, QUERY_PAYLOAD.encode("gbk"))
        date_outputs.append(t)
        check(rc == 0 and err == "", exe_name + "（日期校验 %s）：正常退出" % good_date)
        check(name in t and good_date in t, exe_name + "（日期校验 %s）：%s -> 正常加载显示" % (good_date, why))
        check(tree_hash(db) == before, exe_name + "（日期校验 %s）：学生只读退出不改写 CSV" % good_date)
    DATE_OUTPUTS[exe_name] = date_outputs


def main():
    global lines
    if SCRATCH.exists():
        shutil.rmtree(SCRATCH)
    SCRATCH.mkdir(parents=True)
    original = tree_hash(SRC_DATA)
    lines.append("v1.1 文本输入校验测试结果（2026-12-17）")
    lines.append("=" * 60)
    lines.append("说明：每个场景使用 data-lite 的临时副本；交付 data-lite 只读。")
    lines.append("")

    for exe_name, exe in EXES:
        lines.append("## " + exe_name)
        student_add(exe_name, exe)
        course_rename(exe_name, exe)
        course_add(exe_name, exe)
        date_rules(exe_name, exe)
        lines.append("")

    lines.append("## 主源码版 / 精简版对照")
    for key, title in (
        ("student_add", "学生新增含非法输入重输的完整输出"),
        ("course_rename", "课程改名含非法输入重输的完整输出"),
        ("course_add", "课程新增含非法输入重输的完整输出"),
    ):
        check(TRANSCRIPTS[("主源码版", key)] == TRANSCRIPTS[("精简版", key)],
              title + "：两版逐字节一致")
    check(DATE_OUTPUTS["主源码版"] == DATE_OUTPUTS["精简版"], "日期校验全部 13 个场景输出：两版逐字节一致")
    check(tree_hash(SRC_DATA) == original, "交付目录 data-lite 四张 CSV 未被测试修改（SHA-256 前后一致）")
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
