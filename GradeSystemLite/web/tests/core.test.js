/* =========================================================================
 * GradeSystemLite Web · 自动化测试
 * 运行：node tests/core.test.js   （或双击 运行测试.bat）
 * 两部分：
 *   A. 单元测试——校验规则、统计、排名、拟合、AI 路由
 *   B. 参考对照——与 C 程序 v1.1 在同一份数据上的实际输出逐项比对
 * ========================================================================= */
"use strict";
const fs = require("fs");
const path = require("path");
const C = require("../js/core.js");
const DATA = require("../js/data.js");

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, detail) {
  if (cond) { pass++; }
  else { fail++; failures.push(name + (detail ? "  → " + detail : "")); }
}
function eq(a, b, name) { ok(a === b, name, `期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`); }
function near(a, b, tol, name) { ok(Math.abs(a - b) <= tol, name, `期望 ${b}±${tol}，实际 ${a}`); }

const st = C.createState(DATA);
const T = "2023010102"; // 田清扬

/* ================= A. 单元测试 ================= */

/* --- parseScore --- */
const scoreCases = [
  ["", "none", 0], ["   ", "none", 0],
  ["0", "value", 0], ["0.0", "value", 0], ["100", "value", 100], ["100.0", "value", 100],
  ["88.85", "value", 88.9], ["88.84", "value", 88.8], ["61.1", "value", 61.1],
  [".5", "value", 0.5], ["5.", "value", 5],
  ["-1", "absent", -1], ["-1.0", "absent", -1], ["-1.00", "absent", -1],
  ["101", "invalid", 0], ["-2", "invalid", 0], ["-1.5", "invalid", 0], ["-0", "invalid", 0],
  ["abc", "invalid", 0], ["1.2.3", "invalid", 0], ["+5", "invalid", 0], ["1e2", "invalid", 0],
  ["100.001", "invalid", 0], ["99.999", "value", 100], [" 72.9 ", "value", 72.9],
  ["12a", "invalid", 0], ["--1", "invalid", 0],
];
for (const [inp, state, value] of scoreCases) {
  const r = C.parseScore(inp);
  ok(r.state === state && r.value === value, `parseScore(${JSON.stringify(inp)})`,
     `期望 ${state}/${value}，实际 ${r.state}/${r.value}`);
}

/* --- parseChoiceInt --- */
const choiceCases = [
  ["1", 0, 15, 1], ["0", 0, 15, 0], ["15", 0, 15, 15],
  ["+1", 0, 15, -1], ["1.5", 0, 15, -1], ["abc", 0, 15, -1],
  ["16", 0, 15, -1], ["-1", 0, 15, -1], ["", 0, 15, -1],
  ["99999999999999999999", 0, 15, -1], [" 1", 0, 15, -1],
  ["5", 1, 40, 5], ["0", 1, 40, -1], ["41", 1, 40, -1],
];
for (const [inp, lo, hi, want] of choiceCases)
  eq(C.parseChoiceInt(inp, lo, hi), want, `parseChoiceInt(${JSON.stringify(inp)},${lo},${hi})`);

/* --- dateIsValid --- */
const dateCases = [
  ["2026-10-24", true], ["2024-02-29", true], ["2000-02-29", true],
  ["2026-02-30", false], ["2023-02-29", false], ["1900-02-29", false],
  ["2026-13-01", false], ["2026-00-10", false], ["2026-1-01", false],
  ["1899-12-31", false], ["3000-01-01", false], ["2026-04-31", false],
  ["2026-09-05", true], ["2026/10/24", false], ["2026-10-24x", false],
];
for (const [inp, want] of dateCases) eq(C.dateIsValid(inp), want, `dateIsValid(${inp})`);

/* --- textIsValid / cleanText --- */
eq(C.cleanText("  张三 \t"), "张三", "cleanText 去首尾空白");
ok(C.textIsValid("张三"), "textIsValid 正常中文");
ok(!C.textIsValid("a,b"), "textIsValid 拒绝逗号");
ok(!C.textIsValid("a|b"), "textIsValid 拒绝竖线");
ok(!C.textIsValid(""), "textIsValid 拒绝空");
ok(!C.textIsValid("a\u0001b"), "textIsValid 拒绝控制字符");

/* --- 绩点表 --- */
const gpCases = [[90, 4.0], [89.9, 3.7], [85, 3.7], [82, 3.3], [78, 3.0], [75, 2.7],
  [72, 2.3], [68, 2.0], [64, 1.5], [60, 1.0], [59.9, 0], [0, 0]];
for (const [s, gp] of gpCases) eq(C.scoreToGp(s), gp, `scoreToGp(${s})`);

/* --- 等级 --- */
eq(C.gradeText(90), "优秀", "gradeText 90");
eq(C.gradeText(80), "良好", "gradeText 80");
eq(C.gradeText(70), "中等", "gradeText 70");
eq(C.gradeText(60), "及格", "gradeText 60");
eq(C.gradeText(59.9), "不及格", "gradeText 59.9");

/* --- calcStat --- */
const s1 = C.calcStat([60, 70, 80, 90, 100]);
eq(s1.cnt, 5, "calcStat cnt");
near(s1.avg, 80, 1e-9, "calcStat avg");
near(s1.median, 80, 1e-9, "calcStat median 奇数");
near(s1.stddev, Math.sqrt(200), 1e-9, "calcStat 总体标准差");
near(s1.passrate, 100, 1e-9, "calcStat passrate");
near(s1.excellentrate, 40, 1e-9, "calcStat excellentrate");
const s2 = C.calcStat([10, 20, 30, 40]);
near(s2.median, 25, 1e-9, "calcStat median 偶数");
const s0 = C.calcStat([]);
eq(s0.cnt, 0, "calcStat 空数组");
eq(s0.avg, 0, "calcStat 空数组均分 0");
const sz = C.calcStat([0, 0, 0]);
near(sz.avg, 0, 1e-9, "全 0 均分为 0");
near(sz.passrate, 0, 1e-9, "全 0 及格率 0");

/* --- 三态 --- */
eq(C.scoreState(st, T, "C01", 1), C.ST_VALUE, "田清扬 C01 期中有分数");
// 找一个缺考记录
const absentRec = st.scores.find(r => r.sc < 0);
ok(absentRec && C.scoreState(st, absentRec.sid, absentRec.cid, absentRec.exam) === C.ST_ABSENT,
   "缺考记录判为 absent");
eq(C.scoreState(st, T, "C99", 1), C.ST_NONE, "不存在课程判为 none");

/* --- 加权 / GPA / 学分（基准：田清扬期中 58.93 / 0.61 / 10.5） --- */
near(C.weighted(st, T, 1), 58.93, 0.005, "田清扬期中加权均分 58.93");
near(C.gpa(st, T, 1), 0.61, 0.005, "田清扬期中 GPA 0.61");
near(C.creditEarned(st, T, 1), 10.5, 1e-9, "田清扬期中已获学分 10.5");
near(C.creditTotal(st), 20.5, 1e-9, "总学分 20.5");

/* --- 排名资格 --- */
ok(C.rankReady(st, T, 1), "田清扬期中全科有效，可排名");
// 构造只录一门的学生
const st2 = C.createState(DATA);
st2.students.push({ id: "T999", name: "测试生", sex: "男", major: "测试", cls: "计算机2301", year: 2023 });
C.setScore(st2, "T999", "C01", 1, 89);
ok(!C.rankReady(st2, "T999", 1), "只录一门不可排名");
const rk2 = C.buildRank(st2, 1);
eq(rk2.rankv[st2.students.length - 1], 0, "只录一门 rankv=0（未排名）");
eq(rk2.order[rk2.order.length - 1], st2.students.length - 1, "未排名者排末尾");
// 补录其余五门后应可排名
for (const cid of ["C02", "C03", "C04", "C05", "C06"]) C.setScore(st2, "T999", cid, 1, 80);
ok(C.rankReady(st2, "T999", 1), "补录全科后可排名");
// 0 分也算有效
const st3 = C.createState(DATA);
st3.students.push({ id: "T998", name: "零分生", sex: "女", major: "测试", cls: "计算机2301", year: 2023 });
for (const cid of ["C01", "C02", "C03", "C04", "C05", "C06"]) C.setScore(st3, "T998", cid, 1, 0);
ok(C.rankReady(st3, "T998", 1), "全 0 分可排名");
// 同分同名次
const st4 = C.createState(DATA);
st4.students.push({ id: "T997", name: "同分生", sex: "男", major: "测试", cls: "计算机2301", year: 2023 });
const wT = C.weighted(st, T, 1);
for (const crs of st4.courses) {
  const s = C.getScore(st, T, crs.id, 1);
  C.setScore(st4, "T997", crs.id, 1, s);
}
const rk4 = C.buildRank(st4, 1);
const iT = st4.students.findIndex(x => x.id === T);
const iN = st4.students.findIndex(x => x.id === "T997");
eq(rk4.rankv[iT], rk4.rankv[iN], "同分同名次");

/* --- 拟合 --- */
const f1 = C.fitLine([60, 70, 80], [1, 1, 1]);
near(f1.b, 10, 1e-9, "完全线性斜率 10");
near(f1.a, 50, 1e-9, "完全线性截距 50");
near(f1.r2, 1, 1e-9, "完全线性 R2=1");
near(f1.rmse, 0, 1e-9, "完全线性残差 0");
const f2 = C.fitLine([70, 0, 0], [1, 0, 0]);
eq(f2.n, 1, "单点拟合 n=1");
near(f2.a, 70, 1e-9, "单点 a=均值");
eq(f2.b, 0, "单点 b=0");
const f3 = C.fitLine([0, 0, 0], [0, 0, 0]);
eq(f3.n, 0, "无数据 n=0");

/* --- AI 路由 --- */
const aiT = C.aiAnswer(st, "田清扬期中考考得怎么样", C.ROLE_TEACHER, -1, 1);
ok(aiT.lines.some(l => l.includes("学分加权平均分 58.93")), "AI 教师档案分支");
const aiFailT = C.aiAnswer(st, "谁不及格", C.ROLE_TEACHER, -1, 1);
ok(aiFailT.lines.some(l => l.includes("不及格名单")), "AI 教师不及格名单");
const selfIdx = C.findStudentById(st, T);
const aiFailS = C.aiAnswer(st, "谁不及格", C.ROLE_STUDENT, selfIdx, 1);
ok(aiFailS.lines.some(l => l.includes("不显示其他同学")), "AI 学生拒答他人名单");
const aiOtherS = C.aiAnswer(st, "田清扬考得怎么样", C.ROLE_STUDENT, selfIdx, 1);
// 问本人姓名应允许
ok(aiOtherS.lines.some(l => l.includes("学生档案")), "AI 学生问本人允许");
const aiOther2 = C.aiAnswer(st, "2023010101考得怎么样", C.ROLE_STUDENT, selfIdx, 1);
ok(aiOther2.lines.some(l => l.includes("不能查询其他同学")), "AI 学生问他人拒绝");
const aiMe = C.aiAnswer(st, "我的排名", C.ROLE_STUDENT, selfIdx, 1);
ok(aiMe.lines.some(l => l.includes("年级第")), "AI 学生问本人排名");
const aiHard = C.aiAnswer(st, "哪门课最难", C.ROLE_TEACHER, -1, 1);
ok(aiHard.lines.some(l => l.includes("均分最低")), "AI 最难课程分支");
const aiUnknown = C.aiAnswer(st, "今天天气如何", C.ROLE_TEACHER, -1, 1);
ok(aiUnknown.lines.some(l => l.includes("离线运行")), "AI 未知问题兜底");

/* --- 权限 --- */
ok(C.isQueryPage(1) && C.isQueryPage(13), "学生白名单含 1/13");
ok(!C.isQueryPage(2) && !C.isQueryPage(8) && !C.isQueryPage(14), "学生白名单不含 2/8/14");
ok(C.isPersonalPage(1) && C.isPersonalPage(11), "个人页含 1/11");
ok(!C.isPersonalPage(6) && !C.isPersonalPage(12), "课程分析/切换考试非个人页");

/* ================= B. 与 C 程序参考输出对照 ================= */
const REF = path.join(__dirname, "reference");
function ref(name) {
  const p = path.join(REF, name + ".txt");
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, "utf-8");
}
function hasRef(name, sub) {
  const t = ref(name);
  if (t === null) { ok(false, `参考文件 ${name}.txt 存在`); return; }
  ok(t.includes(sub), `C 输出含「${sub}」(${name})`);
}
/* 从 C 的 ASCII 表格行提取单元格 */
function tableRows(text) {
  return text.split(/\r?\n/).filter(l => l.trim().startsWith("|"))
    .map(l => l.split("|").slice(1, -1).map(c => c.trim()));
}

if (ref("overview")) {
  /* 总览关键数字 */
  const se1 = C.statExam(st, 1);
  hasRef("overview", `本场有效记录 ${se1.cnt} 条`);
  hasRef("overview", `不及格 ${se1.fail} 人次`);
  hasRef("overview", `标准差 ${C.f2(se1.stddev)}`);
  hasRef("overview", `缺考 ${C.countExamState(st, 1, C.ST_ABSENT)} 条`);
  /* 三次考试走势表 */
  const rows = tableRows(ref("overview"));
  for (let e = 0; e < 3; e++) {
    const es = C.statExam(st, e);
    const row = rows.find(r => r[0] && r[0].startsWith(st.exams[e].name));
    if (!row) { ok(false, `总览表含 ${st.exams[e].name} 行`); continue; }
    eq(row[1], String(es.cnt), `总览 ${st.exams[e].name} 参评`);
    eq(row[2], C.f2(es.avg), `总览 ${st.exams[e].name} 均分`);
    eq(row[3], C.f1(es.passrate) + "%", `总览 ${st.exams[e].name} 及格率`);
    eq(row[4], String(es.fail), `总览 ${st.exams[e].name} 不及格`);
  }
  /* 课程统计表 */
  for (let i = 0; i < st.courses.length; i++) {
    const cs = C.statCourse(st, i, 1);
    const row = rows.find(r => r[0] === st.courses[i].name);
    if (!row) { ok(false, `课程统计含 ${st.courses[i].name}`); continue; }
    eq(row[2], C.f2(cs.avg), `课程 ${st.courses[i].name} 均分`);
    eq(row[3], C.f1(cs.max), `课程 ${st.courses[i].name} 最高`);
    eq(row[4], C.f1(cs.min), `课程 ${st.courses[i].name} 最低`);
    eq(row[5], C.f1(cs.passrate) + "%", `课程 ${st.courses[i].name} 及格率`);
  }
}

if (ref("ranking")) {
  const rk = C.buildRank(st, 1);
  const rows = tableRows(ref("ranking")).filter(r => r.length === 7 && r[1] && /^2023/.test(r[1]));
  eq(rows.length, st.students.length, "排名表行数=学生数");
  let mism = 0;
  for (let i = 0; i < rk.order.length && i < rows.length; i++) {
    const sidx = rk.order[i], stu = st.students[sidx], row = rows[i];
    const wantName = stu.name;
    const wantAvg = C.countValid(st, stu.id, 1) === 0 ? "无有效成绩" : C.f1(C.weighted(st, stu.id, 1));
    if (row[2] !== wantName || row[4] !== wantAvg) mism++;
  }
  eq(mism, 0, "排名表逐行姓名+均分一致");
  /* 田清扬名次 35 */
  const iT = C.findStudentById(st, T);
  eq(rk.rankv[iT], 35, "田清扬期中年级第 35");
  const rc = C.rankInClass(st, iT, 1);
  eq(rc.rank, 11, "田清扬班内第 11");
  eq(rc.total, 13, "田清扬班级人数 13");
}

if (ref("query")) {
  hasRef("query", "总评 58.93");
  hasRef("query", "班内 11/13");
  hasRef("query", "年级 35/40");
  const rows = tableRows(ref("query")).filter(r => r.length === 7);
  for (let i = 0; i < st.courses.length; i++) {
    const sc = C.getScore(st, T, st.courses[i].id, 1);
    const cs = C.statCourse(st, i, 1);
    const row = rows.find(r => r[0] === st.courses[i].name);
    if (!row) { ok(false, `成绩单含 ${st.courses[i].name}`); continue; }
    eq(row[2], C.f1(sc), `成绩单 ${st.courses[i].name} 成绩`);
    eq(row[3], C.gradeText(sc), `成绩单 ${st.courses[i].name} 等级`);
    eq(row[4], C.f1(cs.avg), `成绩单 ${st.courses[i].name} 课程均分`);
    eq(row[5], C.p1(sc - cs.avg), `成绩单 ${st.courses[i].name} 相对`);
  }
}

/* AI 各分支：core 生成的每一行都应出现在 C 输出中 */
const aiRefs = [
  ["ai_profile", "田清扬期中考考得怎么样", C.ROLE_TEACHER, -1],
  ["ai_fail", "谁不及格", C.ROLE_TEACHER, -1],
  ["ai_passrate", "全班及格率多少", C.ROLE_TEACHER, -1],
  ["ai_hard", "哪门课最难", C.ROLE_TEACHER, -1],
  ["ai_predict", "预测田清扬下次考多少分", C.ROLE_TEACHER, -1],
  ["ai_rank", "田清扬排第几", C.ROLE_TEACHER, -1],
];
for (const [name, q, role, self] of aiRefs) {
  const t = ref(name);
  if (t === null) { ok(false, `参考文件 ${name}.txt 存在`); continue; }
  const ans = C.aiAnswer(st, q, role, self, 1);
  for (const line of ans.lines) {
    /* C 输出每行带缩进，去掉首尾空白后比对 */
    ok(t.split(/\r?\n/).some(l => l.trim() === line.trim()),
       `AI(${name}) 行一致`, line.slice(0, 50));
  }
}

if (ref("trend")) {
  const iT = C.findStudentById(st, T);
  const f = C.fitStudentTrend(st, iT);
  hasRef("trend", `斜率 b = ${C.p2(f.b)}`);
  hasRef("trend", `R2 = ${C.f3(f.r2)}`);
  hasRef("trend", `残差 ${C.f2(f.rmse)}`);
  hasRef("trend", C.f2(C.predictNext(f)));
  /* 逐科趋势表 */
  const rows = tableRows(ref("trend")).filter(r => r.length === 7);
  for (let i = 0; i < st.courses.length; i++) {
    const cf = C.fitCourseTrend(st, iT, i);
    const row = rows.find(r => r[0] === st.courses[i].name);
    if (!row) { ok(false, `趋势表含 ${st.courses[i].name}`); continue; }
    if (cf.n >= 2) {
      eq(row[4], C.p1(cf.b), `趋势 ${st.courses[i].name} 斜率`);
      eq(row[5], C.f2(cf.r2), `趋势 ${st.courses[i].name} R2`);
    }
  }
}

if (ref("course")) {
  const cs = C.statCourse(st, 0, 1);
  hasRef("course", `参评人数 ${cs.cnt}`);
  hasRef("course", `平均分 ${C.f2(cs.avg)}`);
  hasRef("course", `中位数 ${C.f1(cs.median)}`);
  hasRef("course", `标准差 ${C.f2(cs.stddev)}`);
  hasRef("course", `及格率 ${C.f1(cs.passrate)}%`);
  hasRef("course", `优秀率 ${C.f1(cs.excellentrate)}%`);
}

if (ref("stu_rank")) {
  const t = ref("stu_rank");
  ok(t.includes("仅显示本人排名"), "学生排名提示仅本人");
  ok(!t.includes("2023010101"), "学生排名不泄露他人学号");
}
if (ref("stu_ai_refuse")) {
  const t = ref("stu_ai_refuse");
  ok(t.includes("不显示其他同学的不及格名单"), "学生 AI 拒答名单");
  ok(t.includes("不能查询其他同学"), "学生 AI 拒答他人");
}

/* ================= 汇总 ================= */
console.log("========================================");
console.log(`通过 ${pass} 项，失败 ${fail} 项`);
if (failures.length) {
  console.log("\n失败明细：");
  for (const f of failures) console.log("  × " + f);
  process.exit(1);
} else {
  console.log("全部通过 ✔");
  process.exit(0);
}