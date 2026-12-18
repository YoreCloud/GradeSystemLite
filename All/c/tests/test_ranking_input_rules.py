# -*- coding: utf-8 -*-
"""v1.1 问题 B/C/D：排名资格与交互编号校验。

只读交付数据；所有场景都在 c/_tmp/ranking_input_runs 的临时副本运行。

B：只有当前考试所有课程都有有效分数（0 分也算有效）的学生才参与排名；
   有部分有效成绩但未修完的学生显示“未排名”，不占 1..N 的数字名次。
C：身份选择、主菜单、成绩排名人数和切换考试只接受范围内纯十进制整数；
   +1、1.5、4294967297 等不再被当成 1/2 或 0。
D：[5] 人数为空回车显示全部；非法值提示并重输，不再静默显示全部。
"""
import hashlib
import re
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
SCRATCH = C_DIR / "_tmp" / "ranking_input_runs"
RESULTS = C_DIR / "tests" / "ranking_input_results.txt"
COMPLETE = "2023010101"
PARTIAL = "2023010112"
OUTPUTS = {}
ORDER = []
lines = []
stats = {"total": 0, "failed": 0}


def check(ok, label):
    stats["total"] += 1
    if not ok:
        stats["failed"] += 1
        lines.append("  [FAIL] " + label)
    else:
        lines.append("  [PASS] " + label)


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def tree_hash(folder):
    return {
        p.relative_to(folder).as_posix(): sha256(p)
        for p in sorted(folder.rglob("*"))
        if p.is_file()
    }


def read_rows(path):
    return path.read_bytes().decode("gbk").splitlines()


def write_rows(path, content):
    path.write_bytes(("\n".join(content) + "\n").encode("gbk"))


def fresh_work(label):
    work = SCRATCH / label
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    shutil.copytree(SRC_DATA, work / "data-lite")
    return work


def run(exe, work, payload):
    proc = subprocess.run(
        [str(exe)], cwd=str(work), input=payload.encode("gbk"),
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30,
    )
    return (
        proc.returncode,
        proc.stdout.decode("gbk", "replace").replace("\r\n", "\n"),
        proc.stderr.decode("gbk", "replace"),
    )


def call(exe_name, exe, work, key, payload):
    rc, out, err = run(exe, work, payload)
    OUTPUTS[(exe_name, key)] = out
    ORDER.append(key)
    check(rc == 0 and err == "", "%s %s：正常退出且 stderr 为空" % (exe_name, key))
    return out


def table_rows(text):
    out = []
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("|") and s.endswith("|"):
            out.append([c.strip() for c in s[1:-1].split("|")])
    return out


def find_row(text, first=None, second=None, ncols=None):
    for r in table_rows(text):
        if ncols is not None and len(r) != ncols:
            continue
        if first is not None and r[0] != first:
            continue
        if second is not None and (len(r) < 2 or r[1] != second):
            continue
        return r
    return None


def numeric_rank_rows(text):
    return [r for r in table_rows(text)
            if len(r) == 7 and r[0].isdigit()]


def update_partial_c03(exe_name, exe):
    """给 2023010112 的期中考 C03 补一个有效分，验证从不参评到参评。"""
    work = fresh_work("complete_" + exe_name)
    path = work / "data-lite" / "scores.csv"
    content = read_rows(path)
    hit = 0
    for i, line in enumerate(content[1:], 1):
        a = line.split(",")
        if a[0] == PARTIAL and a[1] == "C03" and a[2] == "1":
            a[3] = "80.0"
            content[i] = ",".join(a)
            hit += 1
    check(hit == 1, exe_name + " B：临时副本找到并补全 PARTIAL 的期中考 C03")
    write_rows(path, content)

    t = call(exe_name, exe, work, "completed_list", "2\n3\n\n0\n")
    row = find_row(t, first=PARTIAL, ncols=7)
    check("共 40 名学生，参与排名 40 人（当前考试：期中考）" in t
          and row is not None and row[6].isdigit() and 1 <= int(row[6]) <= 40,
          exe_name + " B：补全最后 1 门后恢复参评，获得数字名次")
    check("未排名" not in t, exe_name + " B：全员完整时名单不再有未排名行")


def new_student_with_one_score(exe_name, exe):
    """复现原问题：新增一名学生后只录期中一门89分，不能排全年级第2。"""
    work = fresh_work("new_one_score_" + exe_name)
    students = work / "data-lite" / "students.csv"
    scores = work / "data-lite" / "scores.csv"
    rows = read_rows(students)
    rows.append("2023999901,只录一门,男,计算机科学与技术,计算机2301,2024")
    write_rows(students, rows)
    rows = read_rows(scores)
    rows.append("2023999901,C01,1,89.0")
    write_rows(scores, rows)

    t = call(exe_name, exe, work, "new_one_score_rank", "2\n5\n\n\n0\n")
    row = find_row(t, second="2023999901", ncols=7)
    check(row is not None and row[0] == "-" and row[2] == "只录一门"
          and row[4] == "89.0" and row[5] == "3.70" and row[6] == "未排名",
          exe_name + " B：新增学生只录一门89分时显示 -/未排名，不再排第2")
    check("全年级第 2" not in t and "年级第 2" not in t and "班级第 1" not in t,
          exe_name + " B：单门89分不再输出年级第2/班级第1")
    check(row is not None and row[4] == "89.0" and row[5] == "3.70",
          exe_name + " B：未排名仍保留原加权均分89.0、GPA3.70，不改动计算")
    rows = numeric_rank_rows(t)
    check([r[0] for r in rows] == [str(i) for i in range(1, 40)]
          and "2023999901" not in [r[1] for r in rows],
          exe_name + " B：新增只录一门的学生不占39个数字名次")


def partial_ranking(exe_name, exe):
    """问题 B：原样 data-lite 的期中考，PARTIAL 5/6 门，其余 39 人完整。"""
    work = fresh_work("partial_" + exe_name)

    t = call(exe_name, exe, work, "partial_query", "1\n1\n%s\n2\nn\n0\n" % PARTIAL)
    check("已录 5/6 门有效成绩，加权均分 63.58（未排名）" in t,
          exe_name + " B：[1] 部分成绩查询显示已录5/6、未排名")
    check("班内 " not in t and "年级 39/" not in t,
          exe_name + " B：[1] 部分成绩不显示班内/年级数字名次")

    t = call(exe_name, exe, work, "complete_query", "1\n1\n%s\n2\nn\n0\n" % COMPLETE)
    check("总评 79.12" in t and "班内 3/14" in t and "年级 11/40" in t,
          exe_name + " B：[1] 完整成绩者仍为总评79.12、班内3/14、年级11/40")

    t = call(exe_name, exe, work, "partial_list", "2\n3\n\n0\n")
    check("共 40 名学生，参与排名 39 人（当前考试：期中考）" in t,
          exe_name + " B：[3] 名单标题显示参与排名39人")
    row = find_row(t, first=PARTIAL, ncols=7)
    check(row is not None and row[4] == "63.6" and row[5] == "1.06"
          and row[6] == "未排名",
          exe_name + " B：[3] 部分成绩者显示63.6/1.06/未排名")
    row = find_row(t, first=COMPLETE, ncols=7)
    check(row is not None and row[6] == "11",
          exe_name + " B：[3] 完整成绩者0101仍显示名次11")
    list_ranked = [r for r in table_rows(t)
                   if len(r) == 7 and r[0].isdigit() and r[6].isdigit()]
    check(len(list_ranked) == 39 and PARTIAL not in
          [r[0] for r in list_ranked],
          exe_name + " B：[3] 数字名次只有39行，未排名学生不占数字名次")

    t = call(exe_name, exe, work, "partial_detail", "2\n4\n%s\n\n0\n" % PARTIAL)
    check("期中考  已录 5/6 门有效成绩，未排名" in t,
          exe_name + " B：[4] 三次总览期中考显示未排名")
    check("开学考  加权均分  50.49" in t and "期末考  加权均分  79.07" in t,
          exe_name + " B：[4] 其他完整场次仍正常显示")

    t = call(exe_name, exe, work, "partial_self_rank", "1\n5\n%s\n\n\n0\n" % PARTIAL)
    row = find_row(t, second=PARTIAL, ncols=7)
    check(row is not None and row[0] == "-" and row[6] == "未排名",
          exe_name + " B：[5] 学生本人部分成绩显示 -/未排名")

    t = call(exe_name, exe, work, "partial_teacher_rank", "2\n5\n\n\n0\n")
    rows = numeric_rank_rows(t)
    check([r[0] for r in rows] == [str(i) for i in range(1, 40)],
          exe_name + " B：[5] 老师排名数字名次连续为1..39")
    row = find_row(t, second=PARTIAL, ncols=7)
    check(row is not None and row[0] == "-" and row[6] == "未排名"
          and PARTIAL not in [r[1] for r in rows],
          exe_name + " B：[5] 老师看全部时 PARTIAL 在末尾未排名")
    check("%s" % PARTIAL in t,
          exe_name + " B：[5] 老师全部名单仍包含未排名学生")

    t = call(exe_name, exe, work, "partial_ai_rank", "1\n11\n%s\n我期中考排第几\n\n0\n" % PARTIAL)
    check("邹逸凡 的期中考已录 5/6 门有效成绩，未排名（需所有科目都有有效成绩）。" in t,
          exe_name + " B：[11] 学生问排名时部分成绩提示未排名")
    check(" 年级第 " not in t and "班级第 " not in t,
          exe_name + " B：[11] 部分成绩无年级/班级数字排名")

    t = call(exe_name, exe, work, "partial_ai_profile", "1\n11\n%s\n分析我的期中考\n\n0\n" % PARTIAL)
    check("已录 5/6 门有效成绩：加权均分 63.58，GPA 1.06，已获学分 10.5 / 20.5（未排名）。" in t,
          exe_name + " B：[11] 学生问本人档案显示部分成绩未排名")
    check("所有科目都有有效成绩后才参与排名。" in t and " C语言程序设计：缺考" in t,
          exe_name + " B：[11] 部分成绩仍显示明细和未排名说明")

    t = call(exe_name, exe, work, "partial_ai_teacher", "2\n11\n%s期中考排第几\n\n0\n" % PARTIAL)
    check("邹逸凡 的期中考已录 5/6 门有效成绩，未排名（需所有科目都有有效成绩）。" in t,
          exe_name + " B：[11] 老师问同一学生也显示未排名")

    t = call(exe_name, exe, work, "partial_export", "2\n10\n\n0\n")
    check("√ 成绩总表：" in t and "√ 三次对比：" in t and "√ 分析报告：" in t,
          exe_name + " B：[10] 有未排名学生时导出仍正常")

    update_partial_c03(exe_name, exe)


def strict_choices(exe_name, exe):
    """问题 C：身份/菜单/排名人数/切换考试只认范围内纯数字。"""
    work = fresh_work("choices_" + exe_name)
    bad_role = ["+1", "1.5", "2.5", "4294967297", "-1", "1a",
                "999999999999999999999"]
    t = call(exe_name, exe, work, "bad_role",
             "\n".join(bad_role) + "\n2\n0\n")
    check(t.count("请输入有效的身份编号（0-2）") == len(bad_role),
          exe_name + " C：身份选择对7种非法输入逐次重问")
    check("当前身份：老师（全部功能）" in t,
          exe_name + " C：非法身份输入后仍可用2选老师")
    check("已退出，再见" not in t.split("当前身份：老师（全部功能）")[0],
          exe_name + " C：+1 不算退出，不会直接结束")

    t = call(exe_name, exe, work, "role_zero", "0\n")
    check("请选择身份" in t and "当前身份" not in t,
          exe_name + " C：空身份选择0仍直接退出")

    bad_menu = ["+1", "1.5", "4294967297", "-1", "2.5", "abc", "1a"]
    payload = "2\n" + "".join(x + "\n\n" for x in bad_menu) + "15\n0\n"
    t = call(exe_name, exe, work, "bad_menu_teacher", payload)
    check(t.count("请输入功能编号（0-15）") == len(bad_menu),
          exe_name + " C：老师主菜单对7种非法输入逐次重问")
    check("当前身份：老师（全部功能）" in t and "成绩排名" in t,
          exe_name + " C：老师菜单非法输入后回到菜单")
    check("已退出老师身份，数据已保存。" in t,
          exe_name + " C：菜单重问后用15退出老师仍正常")

    bad_student = ["+1", "1.5", "2.5", "4294967297"]
    payload = "1\n" + "".join(x + "\n\n" for x in bad_student) + "15\n0\n"
    t = call(exe_name, exe, work, "bad_menu_student", payload)
    check(t.count("请输入功能编号（0-15）") == len(bad_student),
          exe_name + " C：学生主菜单对4种非法输入逐次重问")
    check("已退出学生身份，请重新选择。" in t
          and "请输入身份编号（0-2）" in t and "当前身份：" in t,
          exe_name + " C：学生菜单重问后用15返回身份再0退出")

    for key, val in [("bad_exam_plus", "+1"), ("bad_exam_decimal", "1.5"),
                     ("bad_exam_huge", "4294967297")]:
        t = call(exe_name, exe, work, key,
                 "2\n12\n%s\n\n0\n" % val)
        check("× 没认出这个输入，请用 1/2/3 或考试名" in t
              and "√ 已切换到" not in t,
              exe_name + " C：切换考试拒绝 %s" % val)
    t = call(exe_name, exe, work, "good_exam", "2\n12\n1\n\n0\n")
    check("√ 已切换到 开学考（2026-09-05）" in t,
          exe_name + " C：切换考试仍接受合法编号1")

    bad_top = ["abc", "0", "-1", "+2", "1.5", "4294967297", "2.5"]
    payload = "2\n5\n" + "\n".join(bad_top) + "\n2\n\n0\n"
    t = call(exe_name, exe, work, "bad_top", payload)
    check(t.count("请输入 1-40 的整数，或直接回车显示全部。") == len(bad_top),
          exe_name + " D：排名人数对7种非法输入逐次重问")
    check([r[0] for r in numeric_rank_rows(t)] == ["1", "2"],
          exe_name + " D：重输2后只输出前2名，不把非法值当显示全部")
    check("无有效成绩" not in t and "未排名" not in t,
          exe_name + " D：显示前2名不含尾部无有效/未排名行")

    t = call(exe_name, exe, work, "empty_top", "2\n5\n\n\n0\n")
    check(t.count("请输入 1-40 的整数，或直接回车显示全部。") == 0,
          exe_name + " D：空回车显示全部且无错误提示")
    check(len(numeric_rank_rows(t)) == 39
          and find_row(t, second=PARTIAL, ncols=7)[6] == "未排名",
          exe_name + " D：空回车显示39名有排名+末尾1名未排名")


def main():
    original = tree_hash(SRC_DATA)
    if SCRATCH.exists():
        shutil.rmtree(SCRATCH)
    lines.append("v1.1 问题 B/C/D 回归：排名资格、严格整数输入、排名人数边界")
    lines.append("=" * 64)
    lines.append("")
    for exe_name, exe in EXES:
        lines.append("## " + exe_name)
        partial_ranking(exe_name, exe)
        new_student_with_one_score(exe_name, exe)
        strict_choices(exe_name, exe)
        lines.append("")

    lines.append("## 主源码版 / 精简版逐字节对照")
    for key in sorted(set(ORDER)):
        check(OUTPUTS[("主源码版", key)] == OUTPUTS[("精简版", key)],
              key + "：两版输出一致")
    check(tree_hash(SRC_DATA) == original,
          "交付 data-lite 四张 CSV 未被测试修改（SHA-256 前后一致）")
    lines.append("=" * 64)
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
