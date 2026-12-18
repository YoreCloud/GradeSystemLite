# -*- coding: utf-8 -*-
"""v1.1 数据双向同步测试：程序页面 <-> data-lite 的四个 CSV。

全部在 c/_tmp/data_sync_runs 的临时副本上运行，不修改交付目录里的 data-lite。
覆盖：老师通过页面修改成绩/新增学生/课程改名是否立即写盘并能在重启后读到；
关闭程序后手改 CSV 是否能在下次启动读到；运行中手改 CSV 是否会在当前会话生效；
以及运行中的老师在退出保存时会不会用内存旧数据覆盖手改内容。学生只读，无写入口。
"""
import hashlib
import shutil
import subprocess
import time
from pathlib import Path

C_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = C_DIR / "GradeSystemLite-v1.1-src"
SRC_DATA = PROJECT_DIR / "data-lite"
EXES = [
    ("主源码版", PROJECT_DIR / "bin" / "GradeSystemLite.exe"),
    ("精简版", PROJECT_DIR / "bin" / "GradeSystemLite-slim.exe"),
]
SCRATCH = C_DIR / "_tmp" / "data_sync_runs"
RESULTS = C_DIR / "tests" / "data_sync_results.txt"

SID = "2023010101"
STAFF_MSG = "当前身份是学生，只能使用查询功能。"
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


def replace_once(path, old, new):
    text = read_text(path)
    if text.count(old) != 1:
        raise AssertionError("%s 中要替换的内容出现 %d 次：%r" % (path.name, text.count(old), old))
    write_text(path, text.replace(old, new, 1))


def rows(path):
    return read_text(path).splitlines()


def fresh_work(label):
    if SCRATCH.exists():
        pass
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


def has_score_line(text, course_name, score):
    return any(course_name in ln and score in ln for ln in text.splitlines())


def teacher_score_and_persist(exe_name, exe):
    work = fresh_work(exe_name + "__teacher_score")
    db = work / "data-lite"
    before = rows(db / "scores.csv")
    # 老师 -> [8] 成绩录入 -> 2023010101 -> 第 2 场（期中考）-> C01 录 88.8 -> q 结束
    # -> 回车返回 -> [1] 当场查询同一学生同场成绩 -> n 结束 -> [0] 保存退出
    payload = "2\n8\n%s\n2\n88.8\nq\n\n1\n%s\n2\nn\n0\n" % (SID, SID)
    rc, t, err = run(exe, work, payload)
    after = rows(db / "scores.csv")
    check(rc == 0, exe_name + "：老师成绩录入并退出，exit 0")
    check(err == "", exe_name + "：老师成绩录入 stderr 为空")
    check("√ 已录入 1 门，已写入 data-lite/scores.csv" in t, exe_name + "：[8] 提示已写入 scores.csv")
    changed = [(i, a, b) for i, (a, b) in enumerate(zip(before, after)) if a != b]
    check(len(after) == len(before) == 721, exe_name + "：scores.csv 仍为表头 + 720 条记录")
    check(len(changed) == 1 and changed[0][1] == SID + ",C01,1,81.7"
          and changed[0][2] == SID + ",C01,1,88.8",
          exe_name + "：scores.csv 只有 2023010101/C01/第2场 从 81.7 变为 88.8")
    check(has_score_line(t, "高等数学", "88.8"), exe_name + "：录入后同一会话查询立刻显示 88.8")
    # 重启后以学生只读身份查询，读取落盘的新分数
    rc2, t2, _ = run(exe, work, "1\n1\n%s\n2\nn\n0\n" % SID)
    check(rc2 == 0 and "当前身份：学生（仅查询功能）" in t2, exe_name + "：重启后学生查询 exit 0")
    check(has_score_line(t2, "高等数学", "88.8"), exe_name + "：重启后学生查询读到持久化的 88.8")


def teacher_add_student(exe_name, exe):
    work = fresh_work(exe_name + "__teacher_add")
    db = work / "data-lite"
    before = rows(db / "students.csv")[1:]
    # 老师 -> [9] 学生管理 -> 1 新增 -> 字段 -> 回车 -> [0] 保存退出
    payload = "2\n9\n1\n2023999901\n同步测试生\n男\n计算机科学与技术\n计算机2301\n2024\n\n0\n"
    rc, t, _ = run(exe, work, payload)
    after = rows(db / "students.csv")[1:]
    new_row = "2023999901,同步测试生,男,计算机科学与技术,计算机2301,2024"
    check(rc == 0 and "√ 已新增 同步测试生" in t, exe_name + "：[9] 新增学生成功并 exit 0")
    check(len(after) == len(before) + 1 == 41, exe_name + "：students.csv 数据行 40 → 41")
    check(after[:-1] == before and after[-1] == new_row, exe_name + "：students.csv 原 40 行不变，新增学生在末行")
    # 学生已不能查看[3]学生名单，改用老师身份验证重启后的名册。
    rc2, t2, _ = run(exe, work, "2\n3\n\n0\n")
    check(rc2 == 0 and "共 41 名学生" in t2 and "同步测试生" in t2,
          exe_name + "：重启后老师的学生名单显示 41 人且包含新增学生")


def teacher_rename_course(exe_name, exe):
    work = fresh_work(exe_name + "__teacher_rename")
    db = work / "data-lite"
    before = rows(db / "scores.csv")
    # 老师 -> [14] 课程管理 -> 1 修改名称 -> C01 -> 新名 -> 回车确认 -> [0] 保存退出
    payload = "2\n14\n1\nC01\n高等数学改\n\n0\n"
    rc, t, _ = run(exe, work, payload)
    after = rows(db / "scores.csv")
    courses = rows(db / "courses.csv")
    check(rc == 0 and "已改名为「高等数学改」" in t, exe_name + "：[14] 改课名成功并 exit 0")
    check("C01,高等数学改,4.0,张伟" in courses, exe_name + "：courses.csv 的 C01 课名已改")
    check(after == before, exe_name + "：课程改名后 scores.csv 720 条成绩逐行未变")
    rc2, t2, _ = run(exe, work, "1\n1\n%s\n2\nn\n0\n" % SID)
    check(rc2 == 0 and "高等数学改" in t2 and has_score_line(t2, "高等数学改", "81.7"),
          exe_name + "：重启后学生查询显示改后的课名，成绩仍按 C01 关联")


def external_edit_then_restart(exe_name, exe):
    work = fresh_work(exe_name + "__external_restart")
    db = work / "data-lite"
    # 模拟“关闭程序后用记事本/Excel改表格”：学生姓名、课程名、考期考点名、成绩各改一处
    replace_once(db / "students.csv", SID + ",秦天宇,女,", SID + ",秦天宇改,女,")
    replace_once(db / "courses.csv", "C01,高等数学,4.0,张伟", "C01,高等数学改,4.0,张伟")
    replace_once(db / "exams.csv", "1,期中考,2026-10-24", "1,期中测验,2026-10-25")
    replace_once(db / "scores.csv", SID + ",C01,1,81.7", SID + ",C01,1,77.7")
    modified = tree_hash(db)
    rc, t, _ = run(exe, work, "1\n1\n%s\n2\nn\n0\n" % SID)
    check(rc == 0, exe_name + "：手改 CSV 后重启学生查询 exit 0")
    check("秦天宇改" in t, exe_name + "：启动读取手改的 students.csv 新姓名")
    check("高等数学改" in t and has_score_line(t, "高等数学改", "77.7"),
          exe_name + "：启动读取手改的 courses.csv 新课程名与 scores.csv 新成绩")
    check("期中测验" in t and "2026-10-25" in t, exe_name + "：启动读取手改的 exams.csv 新考试名和考期")
    check(tree_hash(db) == modified, exe_name + "：学生只读会话退出不覆盖手改后的 CSV")


def running_reads_stale(exe_name, exe):
    work = fresh_work(exe_name + "__running_stale")
    db = work / "data-lite"
    # 先启动程序，它已加载四张表并停在身份选择；此时在程序外改表格
    p = subprocess.Popen(
        [str(exe)], cwd=str(work), stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    time.sleep(0.8)
    check(p.poll() is None, exe_name + "：启动后停在等待输入状态")

    replace_once(db / "students.csv", SID + ",秦天宇,女,", SID + ",外部改名,女,")
    replace_once(db / "scores.csv", SID + ",C01,1,81.7", SID + ",C01,1,66.6")
    out, _ = p.communicate(input=("1\n1\n%s\n2\nn\n0\n" % SID).encode("gbk"), timeout=30)
    t = decode(out)
    check(p.returncode == 0, exe_name + "：运行中学生查询会话正常退出")
    check("当前身份：学生（仅查询功能）" in t and "秦天宇" in t and "外部改名" not in t,
          exe_name + "：运行中改 students.csv，当前学生会话仍显示启动时旧姓名")
    check(has_score_line(t, "高等数学", "81.7") and not has_score_line(t, "高等数学", "66.6"),
          exe_name + "：运行中改 scores.csv，当前学生会话仍显示启动时旧成绩 81.7")
    check("外部改名" in read_text(db / "students.csv") and SID + ",C01,1,66.6" in read_text(db / "scores.csv"),
          exe_name + "：学生只读退出后，运行中手改的 CSV 未被覆盖")

    rc2, t2, _ = run(exe, work, "1\n1\n%s\n2\nn\n0\n" % SID)
    check(rc2 == 0 and "外部改名" in t2 and has_score_line(t2, "高等数学", "66.6"),
          exe_name + "：关闭重开后，手改的新姓名、新成绩才出现在查询中")


def teacher_save_overwrites_external(exe_name, exe):
    work = fresh_work(exe_name + "__teacher_overwrite")
    db = work / "data-lite"
    p = subprocess.Popen(
        [str(exe)], cwd=str(work), stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    time.sleep(0.8)
    check(p.poll() is None, exe_name + "（老师覆盖场景）：启动后停在等待输入状态")
    replace_once(db / "students.csv", SID + ",秦天宇,女,", SID + ",外部改名,女,")
    replace_once(db / "scores.csv", SID + ",C01,1,81.7", SID + ",C01,1,66.6")
    # 老师 -> 查询（仍见旧数据）-> 结束查询 -> [15] 退出身份（触发 save_all）-> 0 退出
    tail = "2\n1\n%s\n2\nn\n15\n0\n" % SID
    out, _ = p.communicate(input=tail.encode("gbk"), timeout=30)
    t = decode(out)
    check(p.returncode == 0, exe_name + "（老师覆盖场景）：正常退出")
    check("已退出老师身份，数据已保存。" in t, exe_name + "（老师覆盖场景）：[15] 触发老师保存")
    check("秦天宇" in t and "外部改名" not in t,
          exe_name + "（老师覆盖场景）：老师会话里显示启动时的旧姓名，不认识手改姓名")
    stu_now = read_text(db / "students.csv")
    sco_now = read_text(db / "scores.csv")
    check("外部改名" not in stu_now and ("秦天宇" in stu_now),
          exe_name + "（老师覆盖场景）：[15] 保存后 students.csv 手改姓名被旧内存数据写回")
    check(SID + ",C01,1,81.7" in sco_now and SID + ",C01,1,66.6" not in sco_now,
          exe_name + "（老师覆盖场景）：[15] 保存后 scores.csv 手改 66.6 被旧内存数据写回 81.7")


def student_readonly(exe_name, exe):
    work = fresh_work(exe_name + "__student_readonly")
    db = work / "data-lite"
    before = tree_hash(db)
    rc, t, _ = run(exe, work, "1\n8\n\n0\n")
    check(rc == 0 and STAFF_MSG in t, exe_name + "：学生尝试进入 [8] 成绩录入被拦截")
    check(tree_hash(db) == before, exe_name + "：学生被拦截后四张 CSV 逐字节未变")


def main():
    global lines
    if SCRATCH.exists():
        shutil.rmtree(SCRATCH)
    SCRATCH.mkdir(parents=True)
    original = tree_hash(SRC_DATA)
    lines.append("v1.1 数据双向同步测试结果（2026-12-17）")
    lines.append("=" * 60)
    lines.append("说明：每个场景使用 data-lite 的临时副本；交付 data-lite 只读。")
    lines.append("")

    for exe_name, exe in EXES:
        lines.append("## " + exe_name)
        teacher_score_and_persist(exe_name, exe)
        teacher_add_student(exe_name, exe)
        teacher_rename_course(exe_name, exe)
        external_edit_then_restart(exe_name, exe)
        running_reads_stale(exe_name, exe)
        teacher_save_overwrites_external(exe_name, exe)
        student_readonly(exe_name, exe)
        lines.append("")

    unchanged = tree_hash(SRC_DATA) == original
    check(unchanged, "交付目录 data-lite 四张 CSV 未被测试修改（SHA-256 前后一致）")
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
