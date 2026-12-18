# -*- coding: utf-8 -*-
"""v1.1 学生个人数据边界（问题 A）的自动化验收测试。

学生身份只在本次学生会话第一次进入涉及个人数据的页面前输入学号并绑定本人：
[1] 成绩查询、[4] 学生档案、[5] 成绩排名、[11] AI 助手、[13] 趋势预测。
绑定后只显示本人；[4] 课程分析只看汇总，不显示前 5 名名单；AI 学生身份
不允许查他人或“谁不及格”名单，但允许本人问题和匿名汇总。
所有试跑只在 c/_tmp/data_isolation_runs 的副本上进行，不写交付数据。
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
SCRATCH = C_DIR / "_tmp" / "data_isolation_runs"
RESULTS = C_DIR / "tests" / "data_isolation_results.txt"

SID = "2023010101"
SELF = "秦天宇"
OTHER = "田清扬"
OID = "2023010102"
BIND_PROMPT = "请输入你的学号"
BOUND = "已绑定本人：%s（%s）" % (SELF, SID)
REFUSE_OTHER = "学生身份仅可查看本人信息，不能查询其他同学。"
REFUSE_LIST = "学生身份仅可查看本人信息，不显示其他同学的不及格名单。"
PERSONAL_TITLES = {
    1: "成绩查询",
    4: "学生档案",
    5: "成绩排名",
    11: "AI 助手（本地规则版）",
    13: "成绩趋势预测",
}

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
        for p in sorted(folder.rglob("*")) if p.is_file()
    }


def table_rows(text):
    out = []
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("|") and s.endswith("|"):
            out.append([c.strip() for c in s[1:-1].split("|")])
    return out


def page_shown(text, title):
    return any(title in line and "当前考试：" in line for line in text.splitlines())


def run_scenario(key, title, payload, mutate=None, unchanged=True):
    """在两个 exe 上各跑一份独立副本，返回主源码版的结果。"""
    lines.append("")
    lines.append("== %s ==" % title)
    runs = []
    for tag, exe in EXES:
        work = SCRATCH / (key + "_" + ("main" if tag == "主源码版" else "slim"))
        if work.exists():
            shutil.rmtree(work)
        work.mkdir(parents=True)
        shutil.copytree(SRC_DATA, work / "data-lite")
        db = work / "data-lite"
        if mutate is not None:
            mutate(db)
        before = tree_hash(db)
        proc = subprocess.run(
            [str(exe)], cwd=str(work), input=payload.encode("gbk"),
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30,
        )
        after = tree_hash(db)
        runs.append({
            "tag": tag, "rc": proc.returncode, "raw": proc.stdout, "err": proc.stderr,
            "text": proc.stdout.decode("gbk", "replace"), "before": before, "after": after,
        })
        check(proc.returncode == 0, tag + "：" + title + "：退出码 0")
        check(proc.stderr == b"", tag + "：" + title + "：stderr 为空")
        if unchanged:
            check(before == after, tag + "：" + title + "：四张 CSV 逐字节未变")
    check(runs[0]["raw"] == runs[1]["raw"], title + "：主源码版/精简版 stdout 逐字一致")
    check(runs[0]["after"] == runs[1]["after"], title + "：主源码版/精简版结束后四表一致")
    return runs[0]


def payload(lines_):
    return "\n".join(lines_) + "\n"


def main():
    if SCRATCH.exists():
        shutil.rmtree(SCRATCH)
    SCRATCH.mkdir(parents=True)
    original = tree_hash(SRC_DATA)
    lines.append("v1.1 学生个人数据边界（问题 A）测试结果（2026-12-17）")
    lines.append("=" * 64)
    lines.append("说明：全部在 c/_tmp/data_isolation_runs 的副本运行；交付 data-lite 只读。")
    lines.append("学号是本人自报绑定，不是账号密码级安全认证；本测试验证界面与回答的数据边界。")

    # ---------- 1. 选学生不等于立即交学号 ----------
    r = run_scenario("initial", "学生刚选身份：不先要学号，菜单没有本人",
                     "1\n0\n")
    t = r["text"]
    check(BIND_PROMPT not in t, "未打开个人页前不出现学号绑定提示")
    check("已绑定本人" not in t and "本人：" not in t, "未绑定时菜单不显示“本人”")
    check("当前身份：学生（仅查询功能）" in t and "已退出，再见。" in t, "学生身份与退出正常")

    # ---------- 2. 首次打开个人页：空、错学号重输，正确后绑定 ----------
    p = payload(["1", "5", "", "0000000000", SID, "", "0"])
    r = run_scenario("bind_check", "学生 [5] 首次绑定：空/查无此号重输，正确学号成功", p)
    t = r["text"]
    check(t.count(BIND_PROMPT) == 3, "空学号、查无学号各重输一次，第三次成功（实际 %d 次）" % t.count(BIND_PROMPT))
    check("学号不能为空，请重新输入。" in t, "空学号被拒并提示")
    check("未找到学号「0000000000」，请重新输入。" in t, "不存在的学号被拒并提示")
    check(BOUND in t and "本次学生会话只显示你的信息" in t, "正确学号绑定到本人")
    check("成绩排名        当前考试：期中考（2026-10-24）" in t, "绑定后进入 [5] 成绩排名")
    check("学生身份：仅显示本人排名，不显示其他同学。" in t, "学生排名只显示本人的规则提示")
    rows = [x for x in table_rows(t) if len(x) == 7 and x[1] == SID]
    check(len(rows) == 1 and rows[0][0] == "11", "学生排名只显示本人 1 行，真实名次 11")
    check(OTHER not in t and OID not in t, "绑定验证过程没有暴露其他学生姓名/学号")

    # ---------- 3. 一次绑定，五个个人页面复用；不用再输学号/姓名 ----------
    p = payload([
        "1", "1", SID, "2", "n",       # [1] 成绩查询：输入一次学号，选期中考，退出该页
        "5", "",                        # [5] 排名：不再输入学号
        "4", "",                        # [4] 档案：不再输入学号
        "13", "",                       # [13] 趋势：不再输入学号
        "11", "我的期中考排第几", "",   # [11] AI：用“我”也可问本人
        "0",
    ])
    r = run_scenario("reuse", "学生绑定一次后复用五个个人页面", p)
    t = r["text"]
    check(t.count(BIND_PROMPT) == 1, "整个学生会话只在第一次个人页要求输入学号")
    check(t.count(BOUND) == 1, "整个学生会话只绑定一次（实际 %d 次）" % t.count(BOUND))
    check(t.count("请输入学号或姓名") == 0, "学生五个页面都不再问姓名/学号")
    for n, title in PERSONAL_TITLES.items():
        check(page_shown(t, title), "绑定后学生能进入 [%d] %s" % (n, title))
    check("当前身份：学生（仅查询功能）    本人：秦天宇（2023010101）" in t, "菜单显示学生本人")
    for note in ("仅显示本人成绩", "仅显示本人排名", "仅显示本人档案", "仅显示本人趋势"):
        check(note in t, "学生个人页只显示本人：" + note)
    check("不显示其他同学" in t and "不能查询其他同学" not in t, "本人问题可答、不误触发拒绝")
    check("班内 3/14" in t or "班级排名第 3 / 14" in t or "班内第 3" in t, "本人问题仍给出自己的排名（班内第3）")
    check(OTHER not in t and OID not in t, "五个个人页全程不含其他学生姓名/学号")
    check("本课程" not in t, "本次未选 [6]，不混入课程分析输出")
    check(t.count("已绑定本人") == 1, "退出学生身份前不再重复绑定")

    # ---------- 4. [6] 课程分析：无需绑定，但隐藏其他同学名单 ----------
    p = payload(["1", "6", "C01", "", "0"])
    r = run_scenario("course", "学生 [6] 课程分析：无需学号，只看统计、不显示前5名名单", p)
    t = r["text"]
    check(BIND_PROMPT not in t, "[6] 是匿名汇总，不强制绑定学号")
    check(page_shown(t, "课程分析"), "学生 [6] 正常进入课程分析")
    check("学生身份仅看课程统计，不显示其他同学的个人名单。" in t, "学生课程分析有隐私提示")
    check("本课程前 5 名" not in t, "学生课程分析不再输出“本课程前5名”")
    check(OTHER not in t and OID not in t, "学生课程分析不泄露同学姓名/学号")
    check("及格率" in t and "标准差" in t, "学生仍可看课程统计数字")

    # ---------- 5. [6] 之后 [12] 也不触发绑定，学生仍可切考试 ----------
    p = payload(["1", "6", "C01", "", "12", "1", "", "0"])
    r = run_scenario("switch", "学生 [6]→[12] 切考试：都不强制绑定", p)
    t = r["text"]
    check(BIND_PROMPT not in t, "课程分析与切换考试全程不要学号")
    check(page_shown(t, "课程分析") and page_shown(t, "切换考试"), "两个匿名/全局页都可进入")
    check("已绑定本人" not in t and "本人：" not in t, "未进入个人页不会产生绑定状态")

    # ---------- 6. 绑定阶段输入 0：返回菜单，不算绑定，[6] 仍可用 ----------
    p = payload(["1", "5", "0", "6", "C01", "", "0"])
    r = run_scenario("cancel", "绑定提示处输入 0：回菜单且不绑定，匿名 [6] 仍可用", p)
    t = r["text"]
    check(t.count(BIND_PROMPT) == 1, "取消绑定只出现一次提示")
    check("学生身份：仅显示本人排名" not in t and "成绩排名        当前考试：" not in t,
          "输入 0 没有进入排名页")
    check(page_shown(t, "课程分析"), "取消后可返回菜单继续用匿名 [6]")
    check("本人：" not in t and "已绑定本人" not in t, "取消后没有留下“本人”状态")

    # ---------- 7. 绑定输入遇到 EOF：正常退出、不写盘、不残留绑定 ----------
    r = run_scenario("eof", "绑定输入遇 EOF：学生正常退出、无需学号也能结束", "1\n5\n")
    t = r["text"]
    check(BIND_PROMPT in t and "输入已结束，自动退出。" in t, "绑定 EOF 后学生正常退出")
    check("已绑定本人" not in t and "学生身份：仅显示本人排名" not in t, "EOF 未进入个人页")
    check("已保存" not in t, "学生绑定 EOF 不保存")

    # ---------- 8. [15] 退出身份会清空绑定，重新选学生需重新绑定 ----------
    p = payload(["1", "4", SID, "", "15", "1", "4", OID, "", "0"])
    r = run_scenario("reset", "学生 [15] 退出身份清空本人绑定；重选学生要重新录学号", p)
    t = r["text"]
    check(t.count(BIND_PROMPT) == 2, "退出身份再选学生后再次要求学号（实际 %d 次）" % t.count(BIND_PROMPT))
    check(t.count(BOUND) == 1 and "已绑定本人：田清扬（2023010102）" in t, "重新绑定可换为另一名学生")
    check(t.count("学生身份：仅显示本人档案") == 2, "两次 [4] 都按各自绑定的本人显示档案")
    check("已退出学生身份，请重新选择。" in t, "学生 [15] 退出身份提示正常")
    check("学号 2023010102    姓名 田清扬" in t, "重新绑定后档案显示新本人的学号/姓名")
    check(t.count("学号 2023010101    姓名 秦天宇") == 1
          and t.rfind("学号 2023010101    姓名 秦天宇") < t.find("学号 2023010102    姓名 田清扬"),
          "旧绑定只留在退出前的输出，重绑后的档案已换成新本人")
    check("总评" not in t, "档案输出未混入旧本人信息")

    # ---------- 9. 学生退出改选老师：不需要学号，老师身份不受影响 ----------
    p = payload(["1", "15", "2", "5", "", "", "0"])
    r = run_scenario("to_teacher", "学生[15]→老师：老师不受学号绑定限制、看全体排名", p,
                     unchanged=False)
    t = r["text"]
    check(BIND_PROMPT not in t and "已绑定本人" not in t, "切到老师后不要求学号、不显示学生本人")
    check("当前身份：老师（全部功能）" in t and "老师" in t, "改选老师成功")
    rows = [x for x in table_rows(t) if len(x) == 7 and x[1].startswith("2023")]
    check(len(rows) == 40, "老师 [5] 仍显示全体 40 人排名（实际 %d 行）" % len(rows))
    check(rows and rows[0][0] == "1", "老师排名第一行仍为第 1 名")
    check("已保存到 data-lite/ 目录，再见。" in t, "老师正常保存退出")
    check(any(x[1] == OID and x[1] != SID for x in rows), "老师排名中包含其他学生（如田清扬）")

    # ---------- 10. AI 学生本人问题：按“我”/本人姓名/本人学号都能答 ----------
    r = run_scenario("ai_self", "AI 学生本人档案：“我的期中考考得怎么样”", payload([
        "1", "11", SID, "我的期中考考得怎么样", "", "0"]))
    t = r["text"]
    check("【学生档案】秦天宇 2023010101" in t, "AI 对“我的”问题回答本人档案")
    check("全年级排名第 11 / 40" in t and "班级排名第 3 / 14" in t, "AI 本人档案包含正确排名")
    check("各科成绩" in t and "高等数学" in t, "AI 本人档案包含各科成绩")
    check(OTHER not in t and OID not in t, "AI 本人档案不泄露其他学生")
    check(REFUSE_OTHER not in t, "本人问题没有被误拦截")

    r = run_scenario("ai_name", "AI 学生用本人姓名提问排名", payload([
        "1", "11", SID, "秦天宇期中考排第几", "", "0"]))
    t = r["text"]
    check("年级第 11（共 40 人）" in t and "班内第 3（共 14 人）" in t, "本人姓名提问得到自己的排名")
    check("加权均分 79.12" in t, "本人姓名提问使用当前期中考的加权均分")
    check(REFUSE_OTHER not in t and OTHER not in t and OID not in t, "本人姓名提问不误拦截也不泄露他人")

    r = run_scenario("ai_id", "AI 学生用本人学号提问排名", payload([
        "1", "11", SID, SID + "排第几", "", "0"]))
    t = r["text"]
    check("年级第 11（共 40 人）" in t, "本人学号提问得到自己的排名")
    check(REFUSE_OTHER not in t, "本人学号提问不误拦截")
    check(REFUSE_OTHER not in t and OTHER not in t and OID not in t, "本人学号问题没有泄露他人")

    r = run_scenario("ai_trend", "AI 学生预测自己的趋势", payload([
        "1", "11", SID, "预测我下次考多少分", "", "0"]))
    t = r["text"]
    check("三次加权均分" in t and "判定：" in t and "预测第 4 次" in t,
          "AI 学生预测自己的趋势仍可用")
    check(OTHER not in t and OID not in t, "AI 自己趋势不泄露他人")

    # ---------- 11. AI 匿名汇总仍可用 ----------
    r = run_scenario("ai_aggregate", "AI 学生可问全班/课程匿名汇总", payload([
        "1", "11", SID, "全班及格率多少", "", "11", "哪门课最难", "", "0"]))
    t = r["text"]
    check("期中考全班：" in t and "及格率" in t and "参评" in t, "AI 学生仍可问全班及格率")
    check("均分最低的是" in t, "AI 学生仍可问哪门课最难")
    check("【学生档案】" not in t and REFUSE_OTHER not in t and REFUSE_LIST not in t,
          "匿名汇总不被当成个人问题拦截")
    check(OTHER not in t and OID not in t, "匿名汇总不包含其他学生姓名/学号")

    # ---------- 12. AI 拒绝查其他同学（姓名 / 学号 / 名单）----------
    for key, title, question in [
        ("ai_block_name", "AI 拒绝其他同学姓名", OTHER + "期中考考得怎么样"),
        ("ai_block_id", "AI 拒绝其他同学学号", OID + "排第几"),
        ("ai_block_prefixname", "AI 拒绝本人姓名是他人的前缀：问更长的其他姓名", "秦天宇丰期中考考得怎么样"),
    ]:
        mutate = None
        if key == "ai_block_prefixname":
            def mutate(db):
                pth = db / "students.csv"
                text = pth.read_bytes().decode("gbk")
                pth.write_bytes(text.replace("田清扬", "秦天宇丰", 1).encode("gbk"))
        r = run_scenario(key, title, payload([
            "1", "11", SID, question, "", "0"]), mutate=mutate)
        t = r["text"]
        check(REFUSE_OTHER in t, title + "：出现只可查本人的拒绝提示")
        check("【学生档案】" not in t and "【学生档案】" not in t, title + "：不输出他人档案")
        check("加权均分" not in t and "排第" not in t, title + "：不输出他人排名/成绩")
        if key == "ai_block_name":
            check(OTHER not in t and OID not in t, title + "：名单实体不出现在输出")
        if key == "ai_block_id":
            check(OID not in t, title + "：他人学号不因拒答被回显")
        if key == "ai_block_prefixname":
            check("秦天宇丰" not in t, title + "：更长的他人姓名不被误认成本人姓名")

    r = run_scenario("ai_block_list", "AI 学生问“谁不及格”不再列他人名单", payload([
        "1", "11", SID, "谁不及格", "", "0"]))
    t = r["text"]
    check(REFUSE_LIST in t, "学生问谁不及格：提示不显示其他同学名单")
    check("不及格名单：" not in t and OTHER not in t and OID not in t, "输出没有不及格名单/其他学生")
    answer = t.split("-- 回答 --", 1)[-1]
    check("共 " not in answer and "不及格名单：" not in answer, "不输出“共 N 人次”名单统计")

    # 汇总
    lines.append("")
    lines.append("=" * 64)
    check(tree_hash(SRC_DATA) == original, "交付 data-lite 四张 CSV 未被测试修改（SHA-256 前后一致）")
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
