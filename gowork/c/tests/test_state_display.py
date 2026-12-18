# -*- coding: utf-8 -*-
"""v1.1 第7点：无效/空成绩的状态显示测试。

所有写操作只发生在 c/_tmp/state_display_runs 的临时数据副本上。
覆盖：
- 有效成绩全为 0.0：是有效成绩，应显示 0.0 / 0.00，不能误报“无有效成绩”；
- 单个学生某一考试全缺考：名单/排名/AI 不再显示 0 分、GPA 0 或第 1 名；
- 整场考试全未录入、全缺考：总览、名单、排名、档案、课程、AI、趋势、
  报表导出均区分“未录入/缺考/无有效成绩”，不出平均分和标准差 0；
- 一名学生三场全无成绩：三场加权与“期末-开学”不伪造差值；
- 全未录入后通过 [8] 只录一门：录入后立即恢复计算真实加权均分。
两版 exe 的全部输出逐字节比较，交付 data-lite 前后哈希一致。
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
SCRATCH = C_DIR / "_tmp" / "state_display_runs"
RESULTS = C_DIR / "tests" / "state_display_results.txt"
SID = "2023010101"
NAME = "秦天宇"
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


def data_state(db):
    """四张表的逻辑内容；忽略表头别名及老师保存时对换行的规范化。"""
    out = {}
    for name in ("students.csv", "courses.csv", "exams.csv", "scores.csv"):
        content = rows(db / name)
        if name == "students.csv":
            content = content[1:]
        out[name] = content
    return out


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


def call(exe_name, exe, work, key, payload):
    rc, t, err = run(exe, work, payload)
    OUTPUTS[(exe_name, key)] = t
    ORDER.append(key)
    check(rc == 0 and err == "", "%s %s：正常退出且 stderr 为空" % (exe_name, key))
    return t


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


def update_scores(db, sid, exam, value=None):
    """value=None 删除匹配行；否则把匹配行的 score 列改为 value。"""
    path = db / "scores.csv"
    src = rows(path)
    out = [src[0]]
    hit = 0
    for line in src[1:]:
        a = line.split(",")
        match = (sid is None or a[0] == sid) and a[2] == str(exam)
        if match and value is not None:
            a[3] = value
            out.append(",".join(a))
        elif not match:
            out.append(line)
        if match:
            hit += 1
    if hit == 0:
        raise AssertionError("没有找到要修改的 scores 行")
    write_text(path, "\n".join(out) + "\n")
    return hit


def zero_scores(exe_name, exe):
    work = fresh_work("zero_" + exe_name)
    db = work / "data-lite"
    hit = update_scores(db, SID, 1, "0.0")
    check(hit == 6, exe_name + " 全0：把该生期中考 6 门都改为 0.0")
    before = data_state(db)

    t = call(exe_name, exe, work, "zero_query", "1\n1\n%s\n2\nn\n0\n" % SID)
    check(re.search(r"期中考\s+\S+\s+加权均分\s+0\.00", t) is not None,
          exe_name + " 全0：成绩查询把 0.00 当有效均分显示")
    check("总评 0.00" in t and "没有有效成绩" not in t,
          exe_name + " 全0：不误报“没有有效成绩”，也不隐藏真实 0 分")

    t = call(exe_name, exe, work, "zero_list", "2\n3\n\n0\n")
    row = find_row(t, first=SID, ncols=7)
    check(row is not None and row[4] == "0.0" and row[5] == "0.00" and row[6] == "39",
          exe_name + " 全0：学生名单显示 0.0、GPA 0.00、完整成绩真实排名 39（不是无有效成绩）")

    t = call(exe_name, exe, work, "zero_rank", "2\n5\n\n\n0\n")
    row = find_row(t, second=SID, ncols=7)
    check(row is not None and row[0] == "39" and row[4] == "0.0"
          and row[5] == "0.00" and row[6] == ".....",
          exe_name + " 全0：成绩排名保留完整成绩真实名次 39 和评级星，不误报不评级")

    t = call(exe_name, exe, work, "zero_overview", "2\n2\n\n0\n")
    check("本场有效记录 239 条（缺考 1 条，未录入 0 条）" in t,
          exe_name + " 全0：总览仍计 239 条有效记录，不把 0 分过滤")
    check(data_state(db) == before, exe_name + " 全0：查询前后四张表数据内容一致（[2]由老师身份查看）")

    t = call(exe_name, exe, work, "zero_edit", "2\n8\n%s\n2\nq\n\n0\n" % SID)
    check("当前（期中考）加权均分 0.00" in t and "暂无加权均分" not in t,
          exe_name + " 全0：录入页开场也把 0.00 当合法均分")


def single_absent(exe_name, exe):
    work = fresh_work("one_absent_" + exe_name)
    db = work / "data-lite"
    hit = update_scores(db, SID, 1, "-1.0")
    check(hit == 6, exe_name + " 单人全缺考：把该生期中考 6 门都改为 -1.0")
    before = data_state(db)

    t = call(exe_name, exe, work, "one_absent_overview", "2\n2\n\n0\n")
    check("本场有效记录 233 条（缺考 7 条，未录入 0 条） · 不及格 32 人次 · 优秀 20 人次 · 标准差 13.46" in t,
          exe_name + " 单人全缺考：总览有效233/缺考7/标准差13.46，仍按其余学生计算")
    check(find_row(t, first="计算机2301", ncols=3) == ["计算机2301", "14", "71.54"]
          and find_row(t, first="计算机2302", ncols=3) == ["计算机2302", "13", "69.90"]
          and find_row(t, first="软件2301", ncols=3) == ["软件2301", "13", "72.90"],
          exe_name + " 单人全缺考：班级均分不再把该生按0分计入（71.54/69.90/72.90）")

    t = call(exe_name, exe, work, "one_absent_list", "2\n3\n\n0\n")
    row = find_row(t, first=SID, ncols=7)
    check(row is not None and row[4:] == ["无有效成绩", "-", "-"],
          exe_name + " 单人全缺考：学生名单显示无有效成绩 / - / -，不排第1")
    row = find_row(t, first="2023010102", ncols=7)
    check(row is not None and re.fullmatch(r"\d+\.\d", row[4]) is not None
          and re.fullmatch(r"\d+\.\d\d", row[5]) is not None and row[6].isdigit(),
          exe_name + " 单人全缺考：其余39名有效学生仍正常显示分数、GPA、名次")

    t = call(exe_name, exe, work, "one_absent_rank", "2\n5\n\n\n0\n")
    row = find_row(t, second=SID, ncols=7)
    check(row is not None and row[0] == "-" and row[4:] == ["无有效成绩", "-", "不评级"],
          exe_name + " 单人全缺考：成绩排名显示 - / 无有效成绩 / - / 不评级，不伪造星")
    vrow = find_row(t, second="2023010102", ncols=7)
    check(vrow is not None and vrow[0].isdigit() and vrow[6] != "不评级",
          exe_name + " 单人全缺考：其余有效学生排名仍正常")

    t = call(exe_name, exe, work, "one_absent_query", "1\n1\n%s\n2\nn\n0\n" % SID)
    check("期中考  2026-10-24  无有效成绩（缺考 6 门，未录入 0 门）" in t
          and "没有有效成绩（缺考 6 门，未录入 0 门）" in t,
          exe_name + " 单人全缺考：查询提示该生期中考无有效成绩、缺考6门")
    check("总评 0.00" not in t and "年级 1/" not in t,
          exe_name + " 单人全缺考：查询不给0总评或第1名")

    t = call(exe_name, exe, work, "one_absent_ai", "1\n11\n%s\n%s期中考排第几\n\n0\n" % (SID, NAME))
    check("%s 的期中考没有有效成绩，暂无排名。" % NAME in t,
          exe_name + " 单人全缺考：AI排名明确回答暂无排名")
    check("加权均分 0.00" not in t and "年级第 1" not in t,
          exe_name + " 单人全缺考：AI不报0分或假第一")
    check(data_state(db) == before, exe_name + " 单人全缺考：查询前后四张表数据内容一致（[2][3]由老师身份查看）")

    t = call(exe_name, exe, work, "one_absent_edit", "2\n8\n%s\n2\nq\n\n0\n" % SID)
    check("当前（期中考）无有效成绩，暂无加权均分" in t,
          exe_name + " 单人全缺考：录入页开场不打印当前加权0.00")
    t = call(exe_name, exe, work, "one_absent_export", "2\n10\n\n0\n")
    for token in ("√ 成绩总表：", "√ 三次对比：", "√ 分析报告："):
        check(token in t, exe_name + " 单人全缺考：导出" + token[2:])

    all_rows = rows(db / "成绩总表_期中考.csv")
    row = next(x for x in all_rows[1:] if x.startswith(SID + ","))
    check(row.endswith(",无有效成绩,-"), exe_name + " 单人全缺考：总表不写0.00/GPA0，改无有效成绩/-")
    check(row.split(",")[3:9] == ["缺考"] * 6, exe_name + " 单人全缺考：总表6科仍明确标缺考")
    cmp_rows = rows(db / "三次考试对比.csv")
    a = next(x for x in cmp_rows[1:] if x.startswith(SID + ",")).split(",")
    check(a[4] == "无有效成绩" and a[3] != "无有效成绩" and a[5] != "无有效成绩",
          exe_name + " 单人全缺考：对比表只把期中考加权写为无有效成绩")
    check(re.fullmatch(r"[+-]\d+\.\d\d", a[6]) is not None,
          exe_name + " 单人全缺考：开学与期末都有有效成绩，差值仍正常计算")
    report = read_text(db / "成绩分析报告_期中考.txt")
    check("总体均分 71.55  及格率 86.3%  优秀率 8.6%  标准差 13.46" in report,
          exe_name + " 单人全缺考：分析报告总体统计仍按233条有效成绩")
    check("期中考  参评 233  均分 71.55  及格率 86.3%  不及格 32 人次  缺考 7 条  未录入 0 条" in report,
          exe_name + " 单人全缺考：报告考试行区分233参评/7缺考")


def all_missing(exe_name, exe):
    work = fresh_work("all_missing_" + exe_name)
    db = work / "data-lite"
    hit = update_scores(db, None, 1, None)
    check(hit == 240, exe_name + " 整场未录入：删除期中考全部240条成绩")
    before = data_state(db)

    t = call(exe_name, exe, work, "missing_overview", "2\n2\n\n0\n")
    check("-       总体均分" in t and "-       及格率" in t,
          exe_name + " 整场未录入：总览顶部总体均分/及格率显示 -")
    check("本场有效记录 0 条（缺考 0 条，未录入 240 条） · 不及格 0 人次 · 优秀 0 人次 · 标准差 -" in t,
          exe_name + " 整场未录入：有效0/缺考0/未录入240，标准差显示 -")
    classes = [r for r in table_rows(t) if len(r) == 3 and r[0] in ("计算机2301", "计算机2302", "软件2301")]
    check(len(classes) == 3 and all(r[1].isdigit() and r[2] == "-" for r in classes),
          exe_name + " 整场未录入：三个班人数保留、班级加权均分均为 -")
    check(t.count("未录入") >= 7 and "缺考40 未录入0" not in t,
          exe_name + " 整场未录入：课程统计标未录入，不冒充缺考")

    t = call(exe_name, exe, work, "missing_list", "2\n3\n\n0\n")
    data_rows = [r for r in table_rows(t) if len(r) == 7 and r[0].startswith("2023")]
    check(len(data_rows) == 40 and all(r[4:] == ["无有效成绩", "-", "-"] for r in data_rows),
          exe_name + " 整场未录入：学生名单40人均不显示0.0/0.00/假名次")

    t = call(exe_name, exe, work, "missing_rank", "2\n5\n\n\n0\n")
    data_rows = [r for r in table_rows(t) if len(r) == 7 and r[1].startswith("2023")]
    check(len(data_rows) == 40 and all(r[0] == "-" and r[4:] == ["无有效成绩", "-", "不评级"] for r in data_rows),
          exe_name + " 整场未录入：排名40人都显示 - / 无有效成绩 / - / 不评级")
    check("名次" in t and not any(r[0].isdigit() for r in data_rows),
          exe_name + " 整场未录入：不再出现1..40的假名次")

    t = call(exe_name, exe, work, "missing_query", "1\n1\n%s\n2\nn\n0\n" % SID)
    check("期中考  2026-10-24  无成绩记录（未录入 6 门）" in t
          and "没有有效成绩（缺考 0 门，未录入 6 门）" in t,
          exe_name + " 整场未录入：查询区分无成绩记录与未录入6门")
    check("总评 " not in t, exe_name + " 整场未录入：查询不显示总评")

    t = call(exe_name, exe, work, "missing_detail", "1\n4\n%s\n\n0\n" % SID)
    check("期中考  无成绩记录（未录入 6 门）" in t and "加权均分 0.00" not in t,
          exe_name + " 整场未录入：学生档案三次总览显示无成绩记录，不算0分")

    t = call(exe_name, exe, work, "missing_course", "1\n6\nC01\n\n0\n")
    check("▲ 《高等数学》在期中考没有成绩记录（未录入 40 条）" in t,
          exe_name + " 整场未录入：课程分析区分没有成绩记录/未录入40条")

    t = call(exe_name, exe, work, "missing_ai", "1\n11\n%s\n%s期中考考得怎么样\n\n0\n" % (SID, NAME))
    check("▲ 这一场还没有成绩记录（未录入 6 门）。" in t,
          exe_name + " 整场未录入：AI回答无记录而非0分")
    t = call(exe_name, exe, work, "missing_ai_rank", "1\n11\n%s\n%s期中考排第几\n\n0\n" % (SID, NAME))
    check("%s 的期中考没有有效成绩，暂无排名。" % NAME in t,
          exe_name + " 整场未录入：AI排名回答暂无排名")

    t = call(exe_name, exe, work, "missing_trend", "1\n13\n%s\n\n0\n" % SID)
    row = find_row(t, first="高等数学", ncols=7)
    check(row is not None and row[2] == "未录入" and row[3] == "89.4",
          exe_name + " 整场未录入：趋势表单场标未录入，仍保留开学/期末真实值")
    check(data_state(db) == before, exe_name + " 整场未录入：查询前后四张表数据内容一致（[2][3]由老师身份查看）")

    t = call(exe_name, exe, work, "missing_export", "2\n10\n\n0\n")
    all_rows = [x.split(",") for x in rows(db / "成绩总表_期中考.csv")[1:]]
    check(len(all_rows) == 40 and all(r[3:9] == ["未录入"] * 6 for r in all_rows)
          and all(r[-2:] == ["无有效成绩", "-"] for r in all_rows),
          exe_name + " 整场未录入：成绩总表40行6科未录入，均分/GPA为无有效成绩/-")
    cmp_rows = [x.split(",") for x in rows(db / "三次考试对比.csv")[1:]]
    check(len(cmp_rows) == 40 and all(r[4] == "无有效成绩" for r in cmp_rows)
          and all(r[3] != "无有效成绩" and r[5] != "无有效成绩" for r in cmp_rows),
          exe_name + " 整场未录入：对比表期中考列无有效成绩，开学/期末列仍正常")
    check(all(re.fullmatch(r"[+-]\d+\.\d\d", r[6]) is not None for r in cmp_rows),
          exe_name + " 整场未录入：开学/期末均有效时差值仍可计算")
    report = read_text(db / "成绩分析报告_期中考.txt")
    check("总体：无有效成绩（缺考 0 条，未录入 240 条）" in report,
          exe_name + " 整场未录入：报告总体不写均分0.00")
    check("  期中考  无成绩记录（未录入 240 条）" in report,
          exe_name + " 整场未录入：报告考试行写无成绩记录/未录入240条")
    check("  高等数学  本场未录入（未录入 40 条）" in report,
          exe_name + " 整场未录入：报告课程行保留未录入")


def all_absent(exe_name, exe):
    work = fresh_work("all_absent_" + exe_name)
    db = work / "data-lite"
    hit = update_scores(db, None, 1, "-1.0")
    check(hit == 240, exe_name + " 整场全缺考：把期中考240条都改为 -1.0")
    before = data_state(db)

    t = call(exe_name, exe, work, "absent_overview", "2\n2\n\n0\n")
    check("-       总体均分" in t and "-       及格率" in t,
          exe_name + " 整场全缺考：总览顶部总体均分/及格率显示 -")
    check("本场有效记录 0 条（缺考 240 条，未录入 0 条） · 不及格 0 人次 · 优秀 0 人次 · 标准差 -" in t,
          exe_name + " 整场全缺考：有效0/缺考240/未录入0，标准差 -")
    classes = [r for r in table_rows(t) if len(r) == 3 and r[0] in ("计算机2301", "计算机2302", "软件2301")]
    check(len(classes) == 3 and all(r[1].isdigit() and r[2] == "-" for r in classes),
          exe_name + " 整场全缺考：三个班人数保留、班级均分为 -")
    check("全部缺考" in t and t.count("缺考40 未录入0") == 6,
          exe_name + " 整场全缺考：趋势写全部缺考，6门课写缺考40未录入0")

    t = call(exe_name, exe, work, "absent_list", "2\n3\n\n0\n")
    row = find_row(t, first=SID, ncols=7)
    check(row is not None and row[4:] == ["无有效成绩", "-", "-"],
          exe_name + " 整场全缺考：学生名单显示无有效成绩 / - / -")
    t = call(exe_name, exe, work, "absent_rank", "2\n5\n\n\n0\n")
    row = find_row(t, second=SID, ncols=7)
    check(row is not None and row[0] == "-" and row[4:] == ["无有效成绩", "-", "不评级"],
          exe_name + " 整场全缺考：排名显示 - / 无有效成绩 / - / 不评级")

    t = call(exe_name, exe, work, "absent_query", "1\n1\n%s\n2\nn\n0\n" % SID)
    check("无有效成绩（缺考 6 门，未录入 0 门）" in t and "总评 " not in t,
          exe_name + " 整场全缺考：查询明确缺考6门，不显示总评")
    t = call(exe_name, exe, work, "absent_course", "1\n6\nC01\n\n0\n")
    check("▲ 《高等数学》在期中考没有有效成绩（缺考 40 条，未录入 0 条）" in t,
          exe_name + " 整场全缺考：课程分析明确缺考40条、未录入0条")
    t = call(exe_name, exe, work, "absent_ai", "1\n11\n%s\n%s期中考考得怎么样\n\n0\n" % (SID, NAME))
    check("▲ 这一场没有有效成绩（缺考 6 门，未录入 0 门）。" in t,
          exe_name + " 整场全缺考：AI回答缺考6门而非未录入或0分")
    check(data_state(db) == before, exe_name + " 整场全缺考：查询前后四张表数据内容一致（[2][3]由老师身份查看）")

    t = call(exe_name, exe, work, "absent_export", "2\n10\n\n0\n")
    all_rows = [x.split(",") for x in rows(db / "成绩总表_期中考.csv")[1:]]
    check(len(all_rows) == 40 and all(r[3:9] == ["缺考"] * 6 for r in all_rows)
          and all(r[-2:] == ["无有效成绩", "-"] for r in all_rows),
          exe_name + " 整场全缺考：成绩总表40行6科缺考，均分/GPA为无有效成绩/-")
    cmp_rows = [x.split(",") for x in rows(db / "三次考试对比.csv")[1:]]
    check(len(cmp_rows) == 40 and all(r[4] == "无有效成绩" for r in cmp_rows),
          exe_name + " 整场全缺考：对比表期中考列无有效成绩")
    report = read_text(db / "成绩分析报告_期中考.txt")
    check("总体：无有效成绩（缺考 240 条，未录入 0 条）" in report
          and "  期中考  无有效成绩（缺考 240 条，未录入 0 条）" in report
          and "  高等数学  本场无有效成绩（缺考 40 条，未录入 0 条）" in report,
          exe_name + " 整场全缺考：报告总体/考试行/课程行均明确缺考，不写0.00")


def whole_student_missing(exe_name, exe):
    work = fresh_work("whole_missing_" + exe_name)
    db = work / "data-lite"
    path = db / "scores.csv"
    src = rows(path)
    out = [src[0]] + [l for l in src[1:] if not l.startswith(SID + ",")]
    write_text(path, "\n".join(out) + "\n")
    check(len(src) - len(out) == 18, exe_name + " 三场全无：删除一名学生的18条成绩")
    before = data_state(db)

    t = call(exe_name, exe, work, "whole_query", "1\n1\n%s\n2\nn\n0\n" % SID)
    check(t.count("无成绩记录（未录入 6 门）") >= 3,
          exe_name + " 三场全无：成绩查询三场都显示无成绩记录（未录入6门）")
    check("总评 " not in t, exe_name + " 三场全无：查询不显示总评")
    t = call(exe_name, exe, work, "whole_list", "2\n3\n\n0\n")
    row = find_row(t, first=SID, ncols=7)
    check(row is not None and row[4:] == ["无有效成绩", "-", "-"],
          exe_name + " 三场全无：名单不显示0.0/0.00/假名次")
    check(data_state(db) == before, exe_name + " 三场全无：查询前后四张表数据内容一致（[3]由老师身份查看）")

    t = call(exe_name, exe, work, "whole_export", "2\n10\n\n0\n")
    cmp_rows = [x.split(",") for x in rows(db / "三次考试对比.csv")[1:]]
    r = next(x for x in cmp_rows if x[0] == SID)
    check(r[3:6] == ["无有效成绩"] * 3,
          exe_name + " 三场全无：对比表三场加权列都写无有效成绩，不写0.00")
    check(r[6] == "-", exe_name + " 三场全无：期末-开学差值写 -，不伪造0.00")
    total = next(x.split(",") for x in rows(db / "成绩总表_期中考.csv")[1:] if x.startswith(SID + ","))
    check(total[-2:] == ["无有效成绩", "-"] and total[3:9] == ["未录入"] * 6,
          exe_name + " 三场全无：总表该生6科未录入，均分/GPA为无有效成绩/-")


def edit_after_all_missing(exe_name, exe):
    work = fresh_work("edit_recover_" + exe_name)
    db = work / "data-lite"
    update_scores(db, None, 1, None)
    before = rows(db / "scores.csv")
    check(len(before) == 481, exe_name + " 录回一门：删除期中考后剩表头+480条")
    t = call(exe_name, exe, work, "edit_recover", "2\n8\n%s\n2\n80\nq\n\n0\n" % SID)
    check("当前（期中考）无有效成绩，暂无加权均分" in t,
          exe_name + " 录回一门：开场不打印0.00，明确无有效成绩")
    check("√ 已录入 1 门，已写入 data-lite/scores.csv（跳过 0 门）" in t
          and "%s 的期中考加权均分：80.00" % NAME in t,
          exe_name + " 录回一门：录入后立即给出真实加权均分80.00")
    after = rows(db / "scores.csv")
    check(len(after) == 482 and after[-1] == "%s,C01,1,80.0" % SID,
          exe_name + " 录回一门：scores.csv 从480条恢复为481条并保留80.0")


def main():
    if SCRATCH.exists():
        shutil.rmtree(SCRATCH)
    SCRATCH.mkdir(parents=True)
    original = tree_hash(SRC_DATA)
    lines.append("v1.1 第7点 无效/空成绩状态显示测试结果（2026-12-17）")
    lines.append("=" * 64)
    lines.append("说明：全部在 c/_tmp/state_display_runs 的临时副本运行；交付 data-lite 只读。")
    lines.append("")

    for exe_name, exe in EXES:
        lines.append("## " + exe_name)
        zero_scores(exe_name, exe)
        single_absent(exe_name, exe)
        all_missing(exe_name, exe)
        all_absent(exe_name, exe)
        whole_student_missing(exe_name, exe)
        edit_after_all_missing(exe_name, exe)
        lines.append("")

    lines.append("## 主源码版 / 精简版逐字节对照")
    for key in sorted(set(ORDER)):
        check(OUTPUTS[("主源码版", key)] == OUTPUTS[("精简版", key)], key + "：两版输出一致")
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
