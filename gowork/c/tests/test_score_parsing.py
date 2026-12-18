# -*- coding: utf-8 -*-
"""v1.1 第6点：分数输入 / 加载的边界与非法值测试。

全部在 c/_tmp/score_parsing_runs 的临时副本上运行，不修改交付 data-lite。
覆盖：
- 老师 [8] 逐科录入：非法值不悄悄截成 100 / -1，不跳到下一门，而是提示并
  重输同一门；超长输入也不会被截断后当作合法分数；
- 合法边界 0、100、-1（缺考）以及一位小数四舍五入到 100.0 / 88.9 / 0.5；
- 课程新增的批量录入共用同一套规则，非法值明确跳过，不夹逼；
- 从 scores.csv 加载时：101 / 100.001 / 负数 / 科学计数法等整行跳过并提示
  行号，不再当成合法数字；合法边界值和小数四舍五入与录入一致；
- 两个可执行文件在全部场景下 stdout 逐字节一致，只读查询不改 CSV。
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
SCRATCH = C_DIR / "_tmp" / "score_parsing_runs"
RESULTS = C_DIR / "tests" / "score_parsing_results.txt"

SID = "2023010101"
OUTPUTS = {}
lines = []
stats = {"total": 0, "failed": 0}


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


def fresh_work(label):
    work = SCRATCH / label
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    shutil.copytree(SRC_DATA, work / "data-lite")
    return work


def decode(raw):
    return raw.decode("gbk", "replace").replace("\r\n", "\n")


def run(exe, work, payload):
    proc = subprocess.run(
        [str(exe)], cwd=str(work), input=payload.encode("gbk"),
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30,
    )
    return proc.returncode, decode(proc.stdout), decode(proc.stderr)


def replace_scores(db, sid, exam, replacements):
    """把指定学生/场次的若干课程分数列替换为测试原始文本。"""
    path = db / "scores.csv"
    out = []
    used = set()
    for i, line in enumerate(rows(path)):
        if i == 0:
            out.append(line)
            continue
        a = line.split(",")
        if a[0] == sid and a[2] == str(exam) and a[1] in replacements:
            a[3] = replacements[a[1]]
            used.add(a[1])
        out.append(",".join(a))
    if used != set(replacements):
        raise AssertionError("没找到要改的分数行: %r" % (set(replacements) - used))
    write_text(path, "\n".join(out) + "\n")


def first_line_no(path, needle):
    for i, line in enumerate(rows(path), 1):
        if line == needle:
            return i
    return -1


def table_cells(text, course):
    for line in text.splitlines():
        if "|" not in line:
            continue
        cells = [c.strip() for c in line.strip().split("|")[1:-1]]
        if len(cells) >= 4 and cells[0] == course:
            return cells
    return None


def interactive_retry(exe_name, exe):
    label = exe_name + " [8]"
    work = fresh_work("retry_" + exe_name)
    db = work / "data-lite"
    before = rows(db / "scores.csv")
    bad = ["101", "100.001", "-2", "-1.01", "+5", "abc", "1.2.3", "1e2", "9" * 40]
    payload = "2\n8\n%s\n2\n%s\n88.85\nq\n\n0\n" % (SID, "\n".join(bad))
    rc, t, err = run(exe, work, payload)
    OUTPUTS[(exe_name, "retry")] = t

    check(rc == 0 and err == "", label + "：非法值重输后正常退出且 stderr 为空")
    for v in bad[:-1]:
        check(("「%s」不是合法分数（只收 0~100 或 -1），请重新输入这一门" % v) in t,
              label + "：%r 被拒绝并提示重输同一门" % (v if len(v) < 30 else v[:10] + "..."))
    check(t.count("不是合法分数（只收 0~100 或 -1），请重新输入这一门") == len(bad) - 1,
          label + "：8 个非法数值各提示一次，没有被吞掉")
    check("输入过长，请重新输入这一门" in t and t.count("输入过长，请重新输入这一门") == 1,
          label + "：40 位超长数字提示过长并重输，不按截断值记分")
    check(t.count("C01  [ 当前 81.7 ]  新成绩 >") == len(bad) + 1,
          label + "：所有非法输入后仍停在 C01，旧成绩 81.7 不变，共提示 10 次")
    check("√ 已记录 88.9（良好）" in t, label + "：随后输入 88.85 四舍五入记录 88.9")
    check("已录入 1 门，已写入 data-lite/scores.csv（跳过 0 门）" in t,
          label + "：最终只录入 1 门、跳过 0 门")

    after = rows(db / "scores.csv")
    check(len(before) == len(after) == 721, label + "：scores.csv 仍为表头 + 720 条")
    changed = [(a, b) for a, b in zip(before, after) if a != b]
    check(len(changed) == 1, label + "：非法值没有落盘，只有最终合法值改了一行")
    check(changed and changed[0][0] == SID + ",C01,1,81.7"
          and changed[0][1] == SID + ",C01,1,88.9",
          label + "：scores.csv 对应行从 81.7 变为 88.9")
    check(not any(SID + "," in ln and ln.endswith(",100.0") and ",C01," in ln for ln in after),
          label + "：101 等非法值没有被夹逼成 100.0 写入")


def boundary_values(exe_name, exe):
    label = exe_name + " 边界"
    work = fresh_work("boundary_" + exe_name)
    db = work / "data-lite"
    before = rows(db / "scores.csv")
    inputs = ["0", "100.00", "-1.0", "99.95", "88.85", "000.500"]
    expected = {
        "C01": "0.0", "C02": "100.0", "C03": "-1.0",
        "C04": "100.0", "C05": "88.9", "C06": "0.5",
    }
    payload = "2\n8\n%s\n3\n%s\n\n0\n" % (SID, "\n".join(inputs))
    rc, t, err = run(exe, work, payload)
    OUTPUTS[(exe_name, "boundary")] = t

    check(rc == 0 and err == "", label + "：取得 0 / 100 / -1 和小数边界后正常退出")
    check(t.count("√ 已记录") == 6, label + "：6 门都被接受为合法输入")
    check("已录入 6 门，已写入 data-lite/scores.csv（跳过 0 门）" in t,
          label + "：汇总已录入 6 门")
    check("√ 已记录 0.0（不及格）" in t, label + "：0 分是有效成绩（不及格），不是未录入")
    check("√ 已记录 100.0（优秀）" in t, label + "：100.00 是合法满分")
    check("√ 已记录 -1.0（缺考）" in t, label + "：-1.0 是缺考")
    check("√ 已记录 88.9（良好）" in t, label + "：88.85 四舍五入为 88.9")
    check("√ 已记录 0.5（不及格）" in t, label + "：000.500 去掉前导零后为 0.5")

    after = rows(db / "scores.csv")
    check(len(after) == 721, label + "：scores.csv 仍为表头 + 720 条")
    score_map = {}
    for ln in after[1:]:
        a = ln.split(",")
        if len(a) == 4:
            score_map[(a[0], a[1], a[2])] = a[3]
    for cid, want in expected.items():
        check(score_map.get((SID, cid, "2")) == want,
              label + "：scores.csv 中 %s 期末考保存为 %s" % (cid, want))
    changed = [(a, b) for a, b in zip(before, after) if a != b]
    check(len(changed) == 6, label + "：只有这 6 个分数被改，其余 714 行原样")
    check(len([a for a in after if a == SID + ",C03,2,-1.0"]) == 1,
          label + "：缺考在 scores.csv 中保留为 -1.0 一行，不是删除记录")


def bulk_scores(exe_name, exe):
    label = exe_name + " 批量"
    work = fresh_work("bulk_" + exe_name)
    db = work / "data-lite"
    before = rows(db / "scores.csv")
    sids = [ln.split(",")[0] for ln in rows(db / "students.csv")[1:]]
    inputs = ["101", "-2", "9" * 40, "88.85", "-1", "", "q"]
    payload = "2\n14\n2\nC99\n测试课程\n2.0\n张老师\n3\n%s\n\n0\n" % "\n".join(inputs)
    rc, t, err = run(exe, work, payload)
    OUTPUTS[(exe_name, "bulk")] = t

    check(rc == 0 and err == "", label + "：新增课程并录入后正常退出")
    check("√ 已新增《测试课程》，2.0 学分" in t, label + "：C99 新增成功")
    check(t.count("不是合法分数（只收 0~100 或 -1），本条忽略") == 2,
          label + "：101 和 -2 各提示一次本条忽略")
    check("输入过长，本条忽略" in t and t.count("输入过长，本条忽略") == 1,
          label + "：超长输入明确忽略，不按截断值录入")
    check("√ 已录入 2 人，跳过 4 人" in t, label + "：录入 2 人，跳过 4 人（2 非法 + 1 超长 + 1 空）")
    check("还有 38 人未录入" in t, label + "：q 提前结束后提示还有 38 人未录入")
    after = rows(db / "scores.csv")
    new_rows = [ln for ln in after if ln.startswith(tuple(s + "," for s in sids)) and ",C99," in ln]
    expected = [sids[3] + ",C99,2,88.9", sids[4] + ",C99,2,-1.0"]
    check(new_rows == expected, label + "：只写入第 4 位 88.9 和第 5 位 -1.0 两条")
    check(len(after) == len(before) + 2 == 723, label + "：scores.csv 新增 2 条记录")
    check(all(not ln.startswith(sids[0] + ",C99,") and not ln.startswith(sids[1] + ",C99,")
              and not ln.startswith(sids[2] + ",C99,") and not ln.startswith(sids[5] + ",C99,")
              for ln in after),
          label + "：被拒绝、超长、空回车的 4 人没有写出记录")
    check(all(not ln.endswith(",100.0") for ln in new_rows),
          label + "：101 没有被夹逼成 100.0 写入")


def load_rules(exe_name, exe):
    qpayload = "1\n1\n%s\n1\nn\n0\n" % SID

    # 非法 CSV 分数：六行都跳过、打印行号，不写回。
    work = fresh_work("load_bad_" + exe_name)
    db = work / "data-lite"
    bad = {"C01": "101", "C02": "abc", "C03": "100.001",
           "C04": "+5", "C05": "-2", "C06": "1e2"}
    replace_scores(db, SID, 0, bad)
    before = tree_hash(db)
    rc, t, err = run(exe, work, qpayload)
    OUTPUTS[(exe_name, "load_bad")] = t
    label = exe_name + " CSV非法"
    check(rc == 0 and err == "", label + "：查询正常退出且 stderr 为空")
    for cid, v in bad.items():
        ln = first_line_no(db / "scores.csv", "%s,%s,0,%s" % (SID, cid, v))
        check(ln > 1 and ("  × scores.csv 第 %d 行分数非法，已跳过：%s" % (ln, v)) in t,
              label + "：第 %d 行 %s=%s 被跳过并提示行号" % (ln, cid, v))
    check(t.count("分数非法，已跳过") == 6, label + "：共 6 行非法、逐行提示，没有静默吞掉")
    check("成绩 714 条" in t, label + "：有效成绩数从 720 降为 714")
    check("无成绩记录" in t, label + "：该生开学考整场无效后显示无成绩记录，不夹逼出成绩")
    check(tree_hash(db) == before, label + "：只读查询不改写非法 CSV")

    # 合法边界 CSV 分数：同一个解析规则，四舍五入、缺考、0/100 都正确加载。
    work = fresh_work("load_good_" + exe_name)
    db = work / "data-lite"
    good = {"C01": "0", "C02": "100.00", "C03": "-1.000",
            "C04": "99.95", "C05": "88.85", "C06": "000.500"}
    replace_scores(db, SID, 0, good)
    before = tree_hash(db)
    rc, t, err = run(exe, work, qpayload)
    OUTPUTS[(exe_name, "load_good")] = t
    label = exe_name + " CSV合法"
    check(rc == 0 and err == "", label + "：合法边界 CSV 正常加载、退出")
    check("分数非法" not in t, label + "：合法边界值没有误报警")
    check("成绩 720 条" in t, label + "：720 条成绩全部有效")
    shown = {"高等数学": "0.0", "大学英语": "100.0", "C语言程序设计": "缺考",
             "数据结构": "100.0", "线性代数": "88.9", "大学物理": "0.5"}
    for course, want in shown.items():
        cells = table_cells(t, course)
        check(cells is not None and len(cells) >= 4 and cells[2] == want,
              label + "：%s 加载显示为 %s" % (course, want))
    check(re.search(r"开学考\s+2026-09-05\s+加权均分\s+55\.65", t) is not None,
          label + "：边界值按同样规则参与加权均分（55.65）")
    check(tree_hash(db) == before, label + "：只读查询不改写合法 CSV")


def main():
    if SCRATCH.exists():
        shutil.rmtree(SCRATCH)
    SCRATCH.mkdir(parents=True)
    original = tree_hash(SRC_DATA)
    lines.append("v1.1 第6点 分数输入与加载边界测试结果（2026-12-17）")
    lines.append("=" * 64)
    lines.append("说明：全部在 c/_tmp/score_parsing_runs 的临时副本运行；交付 data-lite 只读。")
    lines.append("")

    for exe_name, exe in EXES:
        lines.append("## " + exe_name)
        interactive_retry(exe_name, exe)
        boundary_values(exe_name, exe)
        bulk_scores(exe_name, exe)
        load_rules(exe_name, exe)
        lines.append("")

    lines.append("## 主源码版 / 精简版对照")
    titles = {"retry": "逐科非法值重输完整输出", "boundary": "边界值录入完整输出",
              "bulk": "新增课程批量录入完整输出", "load_bad": "非法 CSV 加载完整输出",
              "load_good": "合法边界 CSV 加载完整输出"}
    for key, title in titles.items():
        check(OUTPUTS[("主源码版", key)] == OUTPUTS[("精简版", key)], title + "：两版逐字节一致")
    check(tree_hash(SRC_DATA) == original, "交付 data-lite 四张 CSV 未被测试修改（SHA-256 前后一致）")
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
