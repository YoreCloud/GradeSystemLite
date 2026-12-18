# -*- coding: utf-8 -*-
"""v1.1 身份选择 + 身份退出 + 学生受限只读 / 老师全功能 的自动化验收测试。

做法：每个场景都在临时目录中复制一份 data-lite，通过管道喂入按键，
检查 stdout（GBK 解码）、退出码、数据文件哈希，以及主源码版与精简版输出是否一致。
不修改 c 目录里的 data-lite，也不依赖控制台中文代码页。
"""
import hashlib
import shutil
import subprocess
from pathlib import Path

C_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = C_DIR / "GradeSystemLite-v1.1-src"
SRC_DATA = PROJECT_DIR / "data-lite"
EXES = [
    PROJECT_DIR / "bin" / "GradeSystemLite.exe",
    PROJECT_DIR / "bin" / "GradeSystemLite-slim.exe",
]
RESULTS = C_DIR / "tests" / "latest_results.txt"
SCRATCH = C_DIR / "_tmp" / "role_test_runs"
SAMPLE_ID = "2023010101"

PERMISSION = "当前身份是学生，只能使用查询功能。"
STUDENT_MENU = "当前身份：学生（仅查询功能）"
TEACHER_MENU = "当前身份：老师（全部功能）"
ROLE_PROMPT = "请选择身份："
ROLE_LOGOUT_ITEM = "[15] 退出当前身份（返回身份选择）"
STUDENT_LOGOUT_MSG = "已退出学生身份，请重新选择。"
TEACHER_LOGOUT_MSG = "已退出老师身份，数据已保存。"

ALLOWED_TITLES = {
    1: "成绩查询",
    4: "学生档案",
    5: "成绩排名",
    6: "课程分析",
    11: "AI 助手（本地规则版）",
    12: "切换考试",
    13: "成绩趋势预测",
}
RESTRICTED_TITLES = {
    2: "数据总览", 3: "学生名单", 7: "不及格预警",
    8: "成绩录入", 9: "学生管理", 10: "报表导出", 14: "课程管理",
}
# 主菜单上实际显示的文字（与进入页面后的页头标题不同）。
MENU_LABELS = {
    1: "成绩查询", 2: "数据总览", 3: "学生名单", 4: "学生档案",
    5: "成绩排名", 6: "课程分析", 7: "不及格预警", 11: "AI 助手",
    12: "切换考试", 13: "趋势预测",
}

lines = []
stats = {"total": 0, "failed": 0}
_case_no = 0


def check(ok, label):
    stats["total"] += 1
    if not ok:
        stats["failed"] += 1
        lines.append("  [FAIL] " + label)
    else:
        lines.append("  [PASS] " + label)


def snapshot(folder):
    out = {}
    for p in sorted(folder.rglob("*")):
        if p.is_file():
            out[p.relative_to(folder).as_posix()] = hashlib.sha256(p.read_bytes()).hexdigest()
    return out


def row_snapshot(folder):
    """只比较数据行；students.csv 的表头在 v1.0 保存时就会被改写（原有行为）。"""
    out = {}
    for p in sorted(folder.rglob("*")):
        if p.is_file():
            raw = p.read_bytes()
            if p.name == "students.csv":
                raw = b"\n".join(raw.splitlines()[1:])
            out[p.relative_to(folder).as_posix()] = hashlib.sha256(raw).hexdigest()
    return out


def rows_preserved(r):
    return (all(k in r["after"] for k in r["before"])
            and all(r["rows_before"].get(k) == r["rows_after"].get(k) for k in r["before"]))


def run_one(exe, payload):
    global _case_no
    if not exe.is_file():
        raise FileNotFoundError(str(exe))
    SCRATCH.mkdir(parents=True, exist_ok=True)
    _case_no += 1
    work = SCRATCH / ("case_%03d" % _case_no)
    if work.exists():
        shutil.rmtree(work)
    work.mkdir()
    try:
        data = work / "data-lite"
        shutil.copytree(SRC_DATA, data)
        before = snapshot(data)
        rows_before = row_snapshot(data)
        proc = subprocess.run(
            [str(exe)], cwd=str(work), input=payload,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30,
        )
        after = snapshot(data)
        rows_after = row_snapshot(data)
        result = {
            "rc": proc.returncode,
            "raw": proc.stdout,
            "err": proc.stderr,
            "text": proc.stdout.decode("gbk", "replace"),
            "before": before,
            "after": after,
            "rows_before": rows_before,
            "rows_after": rows_after,
            "new_files": sorted(set(after) - set(before)),
        }
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return result


def page_shown(text, title):
    """页头特征：同一行同时出现页面标题和“当前考试：”。"""
    return any(title in ln and "当前考试：" in ln for ln in text.splitlines())


def run_scenario(name, payload):
    lines.append("")
    lines.append("== %s ==" % name)
    runs = []
    for exe in EXES:
        r = run_one(exe, payload)
        runs.append(r)
        check(r["rc"] == 0, "%s 退出码为 0（实际 %d）" % (exe.name, r["rc"]))
        check(r["err"] == b"", "%s stderr 为空" % exe.name)
    check(runs[0]["raw"] == runs[1]["raw"], "主源码版与精简版 stdout 逐字节一致")
    check(runs[0]["after"] == runs[1]["after"], "主源码版与精简版结束时数据文件一致")
    return runs[0]


# ---------- 1. 身份选择入口 ----------
r = run_scenario("学生菜单 + 退出（不保存）", b"1\n0\n")
t = r["text"]
check("请选择身份：" in t, "进入系统先显示身份选择")
check("[1] 学生（仅查询功能）" in t and "[2] 老师（全部功能）" in t and "[0] 退出" in t,
      "身份选项完整")
check(STUDENT_MENU in t, "显示当前身份：学生")
check(TEACHER_MENU not in t, "学生看不到“当前身份：老师”")
suffix = t.split(STUDENT_MENU, 1)[1] if STUDENT_MENU in t else ""
for n in sorted(ALLOWED_TITLES):
    check("[%d]" % n in suffix, "学生菜单保留 [%d]" % n)
for n, title in RESTRICTED_TITLES.items():
    check(title not in suffix, "学生菜单不显示 [%d] %s" % (n, title))
    check("[%d]" % n not in suffix, "学生菜单不包含 [%d] 的编号入口" % n)
check("保存并退出" not in suffix, "学生菜单不出现“保存并退出”")
check(ROLE_LOGOUT_ITEM in suffix, "学生菜单显示 [15] 退出当前身份")
check("[0] 退出系统" in suffix, "学生菜单保留 [0] 退出系统")
check("已退出，再见。" in t, "学生主菜单选 0 退出")
check("已保存" not in t, "学生退出不打印已保存")
check(r["before"] == r["after"], "学生退出后数据文件逐字节未变")

r = run_scenario("老师菜单 + 保存退出", b"2\n0\n")
t = r["text"]
check(TEACHER_MENU in t, "显示当前身份：老师")
check(STUDENT_MENU not in t, "老师菜单不显示学生身份行")
suffix = t.split(TEACHER_MENU, 1)[1] if TEACHER_MENU in t else ""
for n, title in {**MENU_LABELS, **RESTRICTED_TITLES}.items():
    check(title in suffix, "老师菜单保留 %s" % title)
check("[0] 保存并退出系统" in suffix, "老师菜单保留保存并退出系统")
check(ROLE_LOGOUT_ITEM in suffix, "老师菜单显示 [15] 退出当前身份")
check("已保存到 data-lite/ 目录，再见。" in t, "老师退出时执行保存")
check(rows_preserved(r) and not r["new_files"], "老师保存后四张原表仍存在且数据行不变")

r = run_scenario("身份输入非法文本后重选", b"abc\n9\n1\n0\n")
t = r["text"]
check(t.count("请输入有效的身份编号（0-2）。") >= 2, "非法文本/越界编号均提示重选")
check(STUDENT_MENU in t, "重选成功后进入学生菜单")
check(r["before"] == r["after"], "重选过程未改数据")

r = run_scenario("身份选择 0 退出", b"0\n")
t = r["text"]
check("请选择身份：" in t and STUDENT_MENU not in t and TEACHER_MENU not in t,
      "选 0 直接退出身份选择，不进入主菜单")
check(r["before"] == r["after"], "身份选择 0 不改数据")

r = run_scenario("身份选择遇 EOF 自动退出", b"")
check("输入已结束，自动退出。" in r["text"], "身份选择遇 EOF 正常退出")
check(r["before"] == r["after"], "身份选择 EOF 不改数据")

r = run_scenario("学生主循环遇 EOF 自动退出", b"1\n")
t = r["text"]
check("输入已结束，自动退出。" in t, "学生 EOF 自动退出")
check("已保存" not in t, "学生 EOF 不保存")
check(r["before"] == r["after"], "学生 EOF 不改数据")

r = run_scenario("老师主循环遇 EOF 自动保存退出", b"2\n")
t = r["text"]
check("输入已结束，自动保存退出。" in t, "老师 EOF 自动保存退出")
check(rows_preserved(r) and not r["new_files"], "老师 EOF 保存后四张表仍在且数据行不变")

# ---------- 2. 学生手动输入未开放/老师编号，权限兜底生效 ----------
for n, title in RESTRICTED_TITLES.items():
    lines.append("")
    lines.append("-- 学生尝试越权 [%d] %s --" % (n, title))
    r = run_scenario("学生输入 [%d]" % n, ("1\n%d\n\n0\n" % n).encode("ascii"))
    t = r["text"]
    check(PERMISSION in t, "学生 [%d] 被拦截并提示" % n)
    check(not page_shown(t, title), "学生 [%d] 没有进入页面" % n)
    check(r["before"] == r["after"], "学生 [%d] 被拦截且数据文件逐字节未变" % n)
    check(not r["new_files"], "学生 [%d] 没有生成新文件" % n)

# ---------- 3. 学生能正常打开并完成允许的 7 个查询页（只读） ----------
student_payloads = {
    1: ("1\n1\n%s\n1\nn\n0\n" % SAMPLE_ID).encode("ascii"),
    4: ("1\n4\n%s\n\n0\n" % SAMPLE_ID).encode("ascii"),
    5: ("1\n5\n%s\n\n0\n" % SAMPLE_ID).encode("ascii"),
    6: b"1\n6\nC01\n\n0\n",
    11: ("1\n11\n%s\n我的期中考考得怎么样\n\n0\n" % SAMPLE_ID).encode("gbk"),
    12: b"1\n12\n1\n\n0\n",
    13: ("1\n13\n%s\n\n0\n" % SAMPLE_ID).encode("ascii"),
}
for n, title in ALLOWED_TITLES.items():
    lines.append("")
    lines.append("-- 学生使用查询页 [%d] %s --" % (n, title))
    r = run_scenario("学生页 [%d]" % n, student_payloads[n])
    t = r["text"]
    check(STUDENT_MENU in t, "学生页 [%d] 有学生身份行" % n)
    check(page_shown(t, title), "学生页 [%d] 显示出 %s 页头" % (n, title))
    check(PERMISSION not in t, "学生页 [%d] 没有被误拦截" % n)
    check(r["before"] == r["after"], "学生页 [%d] 执行前后数据文件逐字节未变" % n)
    check(not r["new_files"], "学生页 [%d] 没有生成新文件" % n)

# ---------- 4. 老师仍能进入学生被禁页及四个专属页 ----------
teacher_payloads = {
    2: b"2\n2\n\n0\n",
    3: b"2\n3\n\n0\n",
    7: b"2\n7\n\n0\n",
    8: b"2\n8\n\n0\n",
    9: b"2\n9\n0\n0\n",
    10: b"2\n10\n\n0\n",
    14: b"2\n14\n0\n0\n",
}
for n, title in RESTRICTED_TITLES.items():
    lines.append("")
    lines.append("-- 老师使用专属页 [%d] %s --" % (n, title))
    r = run_scenario("老师页 [%d]" % n, teacher_payloads[n])
    t = r["text"]
    check(page_shown(t, title), "老师页 [%d] 显示出 %s 页头" % (n, title))
    check(PERMISSION not in t, "老师页 [%d] 没有被学生权限误拦截" % n)
    check(rows_preserved(r), "老师页 [%d] 执行后四张原表仍存在且数据行不变" % n)
    if n == 10:
        check(len(r["new_files"]) == 3, "老师 [10] 导出 3 个文件（实际 %d）" % len(r["new_files"]))

# ---------- 5. 身份退出：回到身份选择，可重选身份继续使用 ----------
r = run_scenario("学生 [15] 身份退出 → 回到身份选择 → 再选学生",
                 b"1\n15\n1\n0\n")
t = r["text"]
check(t.count(ROLE_PROMPT) == 2, "学生身份退出后再次显示身份选择（实际 %d 次）" % t.count(ROLE_PROMPT))
check(STUDENT_LOGOUT_MSG in t, "学生身份退出有提示")
check(t.count(STUDENT_MENU) == 2, "退出后重选学生能再次进入学生菜单")
check(t.find(STUDENT_LOGOUT_MSG) < t.find(ROLE_PROMPT, t.find(STUDENT_LOGOUT_MSG)),
      "学生身份退出之后才出现重选提示")
check(r["before"] == r["after"], "学生身份退出并重选学生后数据逐字节未变")
check(not r["new_files"], "学生身份退出不生成新文件")

r = run_scenario("学生 [15] → 改选老师 → 使用专属页 [14]",
                 b"1\n15\n2\n14\n0\n0\n")
t = r["text"]
check(t.count(ROLE_PROMPT) == 2, "学生退出后可改选老师")
check(STUDENT_LOGOUT_MSG in t, "改选老师前打印学生身份退出提示")
check(t.find(STUDENT_LOGOUT_MSG) < t.find(TEACHER_MENU), "改选后进入老师菜单")
check(page_shown(t, RESTRICTED_TITLES[14]), "改选老师后可进入专属页 [14] 课程管理")
check("已保存到 data-lite/ 目录，再见。" in t, "改选老师后 [0] 仍保存退出")
check(rows_preserved(r) and not r["new_files"], "改选老师保存后四张原表仍在且数据行不变")

r = run_scenario("学生 [15] 后在身份选择页选 0 结束",
                 b"1\n15\n0\n")
t = r["text"]
check(t.count(ROLE_PROMPT) == 2, "学生退出后回到身份选择并可从那里结束")
check(t.count(STUDENT_MENU) == 1, "身份选择页选 0 不再进入学生菜单")
check("已退出，再见。" not in t, "身份选择页选 0 不是学生主菜单的退出文案")
check(r["before"] == r["after"] and not r["new_files"], "身份选择页结束不改数据")

r = run_scenario("学生 [15] 后身份选择遇 EOF",
                 b"1\n15\n")
t = r["text"]
check(STUDENT_LOGOUT_MSG in t and "输入已结束，自动退出。" in t,
      "学生退出后重选时遇 EOF 能正常退出")
check(r["before"] == r["after"] and not r["new_files"], "重选遇 EOF 不改数据")

r = run_scenario("老师 [15] 身份退出 → 回到身份选择 → 改选学生",
                 b"2\n15\n1\n0\n")
t = r["text"]
check(t.count(ROLE_PROMPT) == 2, "老师身份退出后再次显示身份选择")
check(TEACHER_LOGOUT_MSG in t, "老师身份退出提示已保存")
check(t.count(TEACHER_MENU) == 1 and t.count(STUDENT_MENU) == 1, "老师退出后可改选学生")
check(t.find(TEACHER_LOGOUT_MSG) < t.find(STUDENT_MENU), "老师退出提示之后才进入学生菜单")
check(rows_preserved(r) and not r["new_files"], "老师身份退出保存后四张原表仍在且数据行不变")
check("已退出，再见。" in t and "已保存" in t, "老师退出已保存、随后学生退出不保存")

r = run_scenario("学生/老师来回切换身份",
                 b"1\n15\n2\n15\n1\n0\n")
t = r["text"]
check(t.count(ROLE_PROMPT) == 3, "两次身份退出后身份选择共出现 3 次")
check(t.count(STUDENT_MENU) == 2 and t.count(TEACHER_MENU) == 1, "学生→老师→学生切换后菜单跟随新身份")
check(STUDENT_LOGOUT_MSG in t and TEACHER_LOGOUT_MSG in t, "两种身份退出均显示提示")
check(rows_preserved(r) and not r["new_files"], "来回切换身份后四张原表仍在且数据行不变")
check(PERMISSION not in t, "来回切换身份过程中没有被误拦截")

r = run_scenario("老师 [15] 后身份选择遇 EOF",
                 b"2\n15\n")
t = r["text"]
check(TEACHER_LOGOUT_MSG in t and "输入已结束，自动退出。" in t,
      "老师退出后重选时遇 EOF 能正常退出")
check(rows_preserved(r) and not r["new_files"], "老师退出后遇 EOF 四张原表仍在且数据行不变")

# ---------- 汇总 ----------
lines.append("")
lines.append("总计检查：%d 项，失败：%d 项" % (stats["total"], stats["failed"]))
if stats["failed"] == 0:
    lines.append("结论：全部通过")
RESULTS.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("checks=%d failed=%d" % (stats["total"], stats["failed"]))
if stats["failed"]:
    raise SystemExit(1)
