/* =========================================================================
 * GradeSystemLite Web v0.0.2 · 新增核心功能测试
 * 运行：node tests/v002.test.js
 * 覆盖：编码自动识别、事务式 CSV 导入、JSON 备份、数据体检与修复、
 *       分析辅助（班级/分布/前 N/不及格汇总/课程识别）、AI 新意图。
 * ========================================================================= */
"use strict";
const C = require("../js/core.js");
const DATA = require("../js/data.js");

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, detail) {
  if (cond) pass++;
  else { fail++; failures.push(name + (detail ? "  → " + detail : "")); }
}
function eq(a, b, name) { ok(a === b, name, `期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`); }
function near(a, b, tol, name) { ok(Math.abs(a - b) <= tol, name, `期望 ${b}±${tol}，实际 ${a}`); }
function st() { return C.createState(DATA); }

/* ================= 1. 编码自动识别 ================= */
{
  const utf8Bom = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from("学号,姓名\n2023010101,张三\n", "utf8")]);
  eq(C.decodeCsvBytes(utf8Bom), "学号,姓名\n2023010101,张三\n", "UTF-8 BOM：去 BOM 并正确解码中文");
  eq(C.decodeCsvBytes(Buffer.from("张三,男", "utf8")), "张三,男", "UTF-8 无 BOM：正确解码");
  // GBK 编码的「张三,男」= D5C5 C8FD 2C C4D0
  const gbk = Buffer.from([0xD5, 0xC5, 0xC8, 0xFD, 0x2C, 0xC4, 0xD0]);
  eq(C.decodeCsvBytes(gbk), "张三,男", "GBK：自动回退 GB18030 正确解码");
  // Uint8Array 带偏移的视图
  const big = new Uint8Array([0, 0, 0xE5, 0xBC, 0xA0, 0xE4, 0xB8, 0x89, 0, 0]);
  eq(C.decodeCsvBytes(big.subarray(2, 8)), "张三", "Uint8Array 子视图：按 byteOffset 正确解码");
  eq(C.decodeCsvBytes("  abc  "), "  abc  ", "字符串输入：原样返回（仅去 BOM）");
}

/* ================= 2. 事务式 CSV 导入 ================= */
{
  const studentsCsv = "id,name,sex,major,class,year\n" +
    "S001,张三,男,计算机,计算机2301,2023\n" +
    "S002,李四,女,软件工程,软件2301,2023\n" +
    "S001,重复学号,男,计算机,计算机2301,2023\n" +
    "S003,缺年份,男,计算机,计算机2301,abc\n" +
    "S004\n";
  const s0 = st();
  const b1 = C.buildImport(s0, { students: studentsCsv });
  const rep = b1.report[0];
  eq(rep.read, 5, "学生表：读取 5 行数据");
  eq(rep.accepted, 3, "学生表：接受 3 行（S001/S002/S003）");
  eq(rep.skippedCount, 2, "学生表：跳过 2 行");
  ok(rep.skipped.some(x => x.reason.includes("学号重复")), "学生表：重复学号被跳过并说明原因");
  ok(rep.skipped.some(x => x.reason.includes("列数不足")), "学生表：列数不足被跳过");
  eq(b1.tables.students[2].year, 0, "学生表：非数字年份按 0 处理（与 C 导入一致）");
  eq(s0.students.length, 40, "buildImport 不修改原状态");

  // 全部非法 → 致命错误、不替换、不污染
  const s1 = st();
  const bBad = C.runImport(s1, { students: "id,name,sex,major,class,year\n坏行,只有两列\n" });
  eq(bBad.applied.length, 0, "整表非法：不应用任何表");
  ok(bBad.errors.length === 1 && bBad.errors[0].includes("学生表"), "整表非法：给出致命错误说明");
  eq(s1.students.length, 40, "整表非法：原学生数据保持不变");
  eq(s1.dirty, false, "整表非法：不标记 dirty");

  // 成绩表：类型错误逐行报告 + 重复/空值/参考校验
  const scoresCsv = "student_id,course_id,exam,score\n" +
    "S001,C01,0,88.85\n" +       // 接受，四舍五入 88.9
    "S001,C01,0,90\n" +          // 重复记录
    "S001,C01,1,abc\n" +         // 分数非法
    "S001,C01,3,80\n" +          // 场次越界
    "S001,C99,0,80\n" +          // 课程不存在
    "S999,C01,0,80\n" +          // 学生不存在
    "S002,C02,2,-1\n" +          // 缺考 接受
    "S002,C02,2,\n" +            // 空分数
    "S002,C02,2,100.001\n";      // 100.001 非法（不能靠舍入）
  const s2 = st();
  const b2 = C.runImport(s2, { students: studentsCsv, scores: scoresCsv });
  const rs = b2.report.find(x => x.key === "scores");
  eq(rs.read, 9, "成绩表：读取 9 行");
  eq(rs.accepted, 2, "成绩表：接受 2 行（88.85→88.9 与 -1）");
  eq(rs.skippedCount, 7, "成绩表：跳过 7 行");
  const reasons = rs.skipped.map(x => x.reason).join("|");
  ok(reasons.includes("重复记录"), "成绩表：重复记录被跳过");
  ok(reasons.includes("分数非法：abc"), "成绩表：abc 非法");
  ok(reasons.includes("分数非法：100.001"), "成绩表：100.001 非法");
  ok(reasons.includes("考试编号越界"), "成绩表：场次越界");
  ok(reasons.includes("课号不存在"), "成绩表：课号不存在");
  ok(reasons.includes("学号不存在"), "成绩表：学号不存在");
  ok(reasons.includes("分数为空"), "成绩表：空分数跳过");
  eq(b2.tables.scores.length, 2, "成绩表：仅保留接受的 2 条");
  eq(b2.tables.scores[0].sc, 88.9, "成绩表：88.85 舍入为 88.9");
  eq(b2.tables.scores[1].sc, -1, "成绩表：-1 记为缺考");
  eq(s2.scores.length, 2, "runImport：成绩表整体替换为 2 条");
  eq(s2.students.length, 3, "runImport：学生表同时替换为 3 人");
  eq(s2.dirty, true, "runImport：应用后标记 dirty");

  // 仅替换学生表、不导入成绩表 → 自动清理孤立成绩并说明
  const s3 = st();
  const b3 = C.runImport(s3, { students: "id,name,sex,major,class,year\n2023010101,秦天宇,女,计算机科学与技术,计算机2301,2023\n" });
  eq(s3.students.length, 1, "仅换学生表：学生数 1");
  ok(s3.scores.every(r => r.sid === "2023010101"), "仅换学生表：只保留新学生表中学生的成绩");
  ok(b3.notes.some(n => n.includes("已自动移除")), "仅换学生表：note 说明移除了孤立成绩");
  ok(s3.scores.length > 0 && s3.scores.length < 720, "仅换学生表：成绩被裁剪而非清空");
  eq(s3.courses.length, 6, "仅换学生表：课程表不变");

  // 考试表：部分更新、非法行跳过、全部非法不替换
  const s4 = st();
  const b4 = C.runImport(s4, { exams: "exam,name,date\n0,摸底考,2026-09-01\n1,期中考,2026-13-40\n9,越界,2026-01-01\n" });
  const re = b4.report[0];
  eq(re.accepted, 1, "考试表：接受 1 行");
  eq(re.skippedCount, 2, "考试表：跳过 2 行（日期非法/编号越界）");
  eq(s4.exams[0].name, "摸底考", "考试表：第 0 场更新成功");
  eq(s4.exams[1].name, "期中考", "考试表：非法行不影响第 1 场原值");
  eq(s4.exams[1].date, "2026-10-24", "考试表：第 1 场日期保持原值");
  const s5 = st();
  const b5 = C.runImport(s5, { exams: "exam,name,date\n0,坏日期,2026-02-30\n" });
  eq(b5.applied.length, 0, "考试表：全部非法 → 不应用");
  eq(s5.exams[0].name, "开学考", "考试表：全部非法 → 原值不变");

  // 空文件
  const s6 = st();
  const b6 = C.runImport(s6, { scores: "student_id,course_id,exam,score\n" });
  eq(b6.applied.length, 0, "空成绩文件：不应用");
  ok(b6.report[0].fatal.includes("没有数据行"), "空成绩文件：提示没有数据行");
}

/* ================= 3. JSON 备份 ================= */
{
  const s = st();
  const txt = C.exportBackup(s);
  const back = C.parseBackup(txt);
  ok(back.ok, "备份往返：解析成功");
  eq(back.data.students.length, 40, "备份往返：学生 40");
  eq(back.data.courses.length, 6, "备份往返：课程 6");
  eq(back.data.exams.length, 3, "备份往返：考试 3");
  eq(back.data.scores.length, 720, "备份往返：成绩 720");
  eq(back.data.curexam, 1, "备份往返：当前考试保留");
  eq(back.notes.length, 0, "备份往返：无忽略记录");

  const badJson = C.parseBackup("{不是 json");
  ok(!badJson.ok && badJson.error.includes("JSON"), "备份：非法 JSON 报错");
  const missing = C.parseBackup(JSON.stringify({ students: [], courses: [] }));
  ok(!missing.ok && missing.error.includes("缺少"), "备份：缺字段报错");
  const badExam = C.parseBackup(JSON.stringify({ students: [], courses: [], scores: [], exams: [{ name: "A", date: "2026-01-01" }] }));
  ok(!badExam.ok && badExam.error.includes("考试表"), "备份：考试不足 3 场报错");

  const dirty = JSON.parse(txt);
  dirty.scores.push({ sid: "不存在", cid: "C01", exam: 0, sc: 60 });          // 孤立 → 忽略
  dirty.scores.push({ sid: dirty.scores[0].sid, cid: dirty.scores[0].cid, exam: dirty.scores[0].exam, sc: 1 }); // 重复 → 忽略
  dirty.scores.push({ sid: "2023010101", cid: "C01", exam: 0, sc: 101 });     // 越界 → 忽略
  dirty.scores.push({ sid: "2023010101", cid: "C01", exam: 0, sc: -0.5 });    // 非法 → 忽略
  dirty.curexam = 99;
  dirty.students.push({ id: "2023010101", name: "重复学号", sex: "男", major: "", cls: "", year: 2023 });
  const cleaned = C.parseBackup(JSON.stringify(dirty));
  ok(cleaned.ok, "备份容错：仍可解析");
  eq(cleaned.data.scores.length, 720, "备份容错：忽略孤立/重复/越界/非法成绩");
  ok(cleaned.notes.join("").includes("成绩表"), "备份容错：说明成绩表忽略条数");
  ok(cleaned.notes.join("").includes("学生表"), "备份容错：说明学生表忽略条数");
  eq(cleaned.data.curexam, 1, "备份容错：curexam 越界回落为 1");
  eq(C.isDataShape(s), true, "isDataShape：样例数据合法");
  eq(C.isDataShape({ students: [], courses: [], exams: [], scores: [] }), false, "isDataShape：考试表为空判非法");
  eq(C.isDataShape(null), false, "isDataShape：null 判非法");
}

/* ================= 4. 数据体检与修复 ================= */
{
  const clean = C.auditData(st());
  ok(clean.ok && clean.issues.length === 0, "体检：样例数据无任何问题");

  const s = st();
  s.students.push({ id: "2023010101", name: "重复学号", sex: "男", major: "测试", cls: "计算机2301", year: 2023 });
  s.students.push({ id: "", name: "空学号", sex: "男", major: "测试", cls: "计算机2301", year: 2023 });
  s.students.push({ id: "X1", name: "坏年份", sex: "男", major: "测试", cls: "计算机2301", year: 99 });
  s.courses.push({ id: "C01", name: "重复课", credit: 1, teacher: "x" });
  s.courses.push({ id: "C77", name: "零学分课", credit: 0, teacher: "x" });
  s.scores.push({ sid: "不存在", cid: "C01", exam: 0, sc: 80 });
  s.scores.push({ sid: "2023010101", cid: "不存在", exam: 0, sc: 80 });
  s.scores.push({ sid: "2023010101", cid: "C01", exam: 9, sc: 80 });
  s.scores.push({ sid: "2023010101", cid: "C02", exam: 0, sc: 120 });
  s.scores.push({ sid: "2023010101", cid: "C03", exam: 0, sc: 60 });   // 与样例中已有记录重复？
  const before = JSON.stringify(s);
  const audit = C.auditData(s);
  ok(!audit.ok, "体检：构造的坏数据被识别为不通过");
  const codes = audit.issues.map(x => x.code);
  ["students.dup_id", "students.empty_id", "students.bad_year", "courses.dup_id", "courses.bad_credit",
    "scores.orphan_sid", "scores.orphan_cid", "scores.bad_exam", "scores.bad_value"].forEach(code => {
    ok(codes.includes(code), "体检：识别 " + code, codes.join(","));
  });
  const dupIssue = audit.issues.find(x => x.code === "scores.dup");
  ok(!!dupIssue, "体检：识别重复成绩");

  const rep = C.repairData(s);
  eq(JSON.stringify(s), before, "修复：不修改原状态对象");
  const fixed = rep.fixed.join("；");
  ok(fixed.includes("重复的学生"), "修复：移除重复学号学生");
  ok(fixed.includes("入学年份"), "修复：异常年份改为 0");
  ok(fixed.includes("课号重复"), "修复：移除重复课程");
  ok(fixed.includes("非法学分"), "修复：非法学分暂按 1.0");
  ok(fixed.includes("孤立成绩"), "修复：移除孤立成绩");
  ok(fixed.includes("取值非法"), "修复：移除非法取值成绩");
  ok(fixed.includes("重复成绩"), "修复：移除重复成绩");
  const after = { students: rep.data.students, courses: rep.data.courses, exams: rep.data.exams, scores: rep.data.scores };
  const audit2 = C.auditData(after);
  ok(audit2.ok && audit2.issues.length === 0, "修复：修复后体检完全通过", JSON.stringify(audit2.issues));
  ok(rep.data.scores.every(r => r.exam >= 0 && r.exam < 3 && r.sc >= -1 && r.sc <= 100), "修复：成绩编号与取值全部合法");

  // 考试表缺失时补齐
  const s2 = st();
  s2.exams = [{ name: "", date: "bad" }, { name: "期中考", date: "2026-10-24" }];
  const rep2 = C.repairData(s2);
  eq(rep2.data.exams.length, 3, "修复：考试表补齐为 3 场");
  eq(rep2.data.exams[1].name, "期中考", "修复：保留合法考试");
  eq(rep2.data.exams[0].date, "2000-01-01", "修复：缺失考期用占位日期");
  ok(rep2.fixed.join("").includes("考试信息"), "修复：说明补齐了考试信息");
}

/* ================= 5. 分析辅助 ================= */
{
  const s = st();
  const cls = C.classStats(s, 1);
  eq(cls.length, 3, "classStats：3 个班级");
  eq(cls[0].cls, "软件2301", "classStats：按加权均分降序，第一为软件2301");
  near(cls[0].avg, 72.90, 0.01, "classStats：软件2301 均分 72.90");
  near(cls[1].avg, 72.08, 0.01, "classStats：计算机2301 均分 72.08");
  near(cls[2].avg, 69.90, 0.01, "classStats：计算机2302 均分 69.90");
  eq(cls[0].cnt, 13, "classStats：软件2301 13 人");
  eq(cls[0].scoreCnt, 77, "classStats：软件2301 有效单科成绩 77 条");
  eq(cls[0].minSc, 31.5, "classStats：软件2301 单科最低 31.5");
  eq(cls[0].maxSc, 100, "classStats：软件2301 单科最高 100");

  const dist = C.courseDistribution(s, 0, 1);
  const cs = C.statCourse(s, 0, 1);
  eq(dist.total, cs.cnt, "courseDistribution：总数等于 statCourse.cnt");
  eq(dist.segs.reduce((a, b) => a + b, 0), cs.cnt, "courseDistribution：五段之和等于参评人数");
  eq(dist.segs[4], cs.fail, "courseDistribution：不及格段等于 fail");
  near(dist.pcts.reduce((a, b) => a + b, 0), 100, 1e-9, "courseDistribution：百分比之和 100");
  eq(dist.names.length, 5, "courseDistribution：5 个分段名");

  // 并列边界：前 5 名遇到同分应一起纳入
  const sTie = C.createState(DATA);
  for (let i = 0; i < 6; i++) {
    const sid = sTie.students[i].id;
    for (const crs of sTie.courses) C.setScore(sTie, sid, crs.id, 1, 90);
  }
  const topTie = C.courseTop(sTie, 0, 1, 5);
  let n90 = 0;
  for (const stt of sTie.students) if (C.getScore(sTie, stt.id, "C01", 1) === 90) n90++;
  ok(topTie.length >= 6, "courseTop：第 5 名同分并列时一并返回", "返回 " + topTie.length);
  eq(topTie.filter(x => x.sc === 90).length, 6, "courseTop：第 5 名边界的 6 个同分全部保留");
  eq(topTie.length, 9, "courseTop：前 5 名含边界并列后共 9 人（97.3、96.5、90.5 + 6 个 90 分）");
  ok(topTie.every((x, i) => i === 0 || topTie[i - 1].sc >= x.sc), "courseTop：结果按分数降序");
  const top0 = C.courseTop(sTie, 0, 1, 0);
  eq(top0.length, 0, "courseTop：n=0 返回空");
  const bottom = C.courseBottom(s, 0, 1, 3);
  ok(bottom.length >= 3 && bottom[0].sc <= bottom[bottom.length - 1].sc, "courseBottom：按分数升序返回");
  eq(bottom[0].sc, C.statCourse(s, 0, 1).min, "courseBottom：首位为最低分");

  const fs = C.failSummary(s, 1);
  eq(fs.total, 32, "failSummary：期中不及格 32 人次");
  eq(fs.rows.length, 32, "failSummary：明细 32 行");
  eq(fs.students.length, 11, "failSummary：涉及 11 名学生");
  eq(fs.students[0].cnt, 6, "failSummary：最严重学生 6 门不及格");
  eq(fs.students[0].min, 31.5, "failSummary：最严重学生最低分 31.5");
  eq(fs.courses[0].cnt, 7, "failSummary：最严重课程 7 人次");
  eq(fs.courses[0].name, "数据结构", "failSummary：最严重课程为数据结构（同 7 人次按课号序）");
  eq(fs.classes.reduce((a, c) => a + c.cnt, 0), 32, "failSummary：班级人次之和等于总人次");
  eq(fs.classes[0].cls, "计算机2302", "failSummary：计算机2302 不及格人次最多");

  eq(C.courseInQuestion(s, "高等数学怎么样"), 0, "courseInQuestion：完整课程名");
  eq(C.courseInQuestion(s, "C语言难吗"), 2, "courseInQuestion：唯一前缀 C语言 → C03");
  eq(C.courseInQuestion(s, "C01 谁最高"), 0, "courseInQuestion：课号");
  eq(C.courseInQuestion(s, "大学"), -1, "courseInQuestion：公共前缀「大学」不歧义匹配");
  eq(C.courseInQuestion(s, "线性怎么样"), 4, "courseInQuestion：线性 → 线性代数");
  eq(C.courseInQuestion(s, "今天天气"), -1, "courseInQuestion：无关问题返回 -1");

  /* 考试 CSV 往返 */
  const examsCsv = C.saveExamsCsv(s);
  ok(examsCsv.startsWith("exam,name,date"), "saveExamsCsv：表头");
  const sE = st();
  C.importExams(sE, examsCsv);
  eq(sE.exams[2].name, "期末考", "saveExamsCsv → importExams 往返");
}

/* ================= 6. AI 新意图 ================= */
{
  const s = st();
  const T = C.findStudentById(s, "2023010102");
  const ai = (q, role, self) => C.aiAnswer(s, q, role === undefined ? C.ROLE_TEACHER : role, self === undefined ? -1 : self, 1).lines.join("\n");

  ok(ai("谁缺考").includes("缺考名单") && ai("谁缺考").includes("邹逸凡"), "AI：谁缺考（教师）列出名单");
  ok(ai("谁缺考", C.ROLE_STUDENT, T).includes("不显示其他同学的缺考名单"), "AI：学生问谁缺考被拒");
  ok(ai("缺考多少人").includes("缺考 1 条"), "AI：缺考统计（教师，不列名单）");
  ok(ai("缺考几条", C.ROLE_STUDENT, T).includes("缺考 1 条"), "AI：学生可看缺考汇总数");
  ok(ai("各班级均分对比").includes("软件2301") && ai("各班级均分对比").includes("72.90"), "AI：班级对比（教师）");
  ok(ai("各班级均分对比", C.ROLE_STUDENT, T).includes("各班加权均分对比"), "AI：班级对比（学生可看汇总）");
  ok(ai("进步最大的是谁").includes("邹逸凡") && ai("进步最大的是谁").includes("+28.59"), "AI：进步榜（教师）");
  ok(ai("进步最大的是谁", C.ROLE_STUDENT, T).includes("不显示其他同学的进步"), "AI：学生问进步榜被拒");
  ok(ai("谁需要补考").includes("32 人次不及格") && ai("谁需要补考").includes("数据结构"), "AI：补考建议（教师）");
  ok(ai("不及格多少人").includes("共有 32 人次不及格"), "AI：不及格人数统计（不列名单）");
  ok(ai("我的补考建议", C.ROLE_STUDENT, T).includes("3 门不及格"), "AI：学生个人补考建议");
  ok(ai("高等数学怎么样").includes("《高等数学》") && ai("高等数学怎么样").includes("71.25") && ai("高等数学怎么样").includes("前三名"), "AI：单科问答（教师含前三名）");
  ok(!ai("高等数学怎么样", C.ROLE_STUDENT, T).includes("前三名"), "AI：单科问答（学生不含他人名单）");
  ok(ai("最高分是谁").includes("程浩然"), "AI：最高分（教师）");
  ok(ai("最高分是谁", C.ROLE_STUDENT, T).includes("学生身份不显示其他同学") && ai("最高分是谁", C.ROLE_STUDENT, T).includes("58.93"), "AI：最高/最低（学生仅本人）");
  ok(ai("我的GPA", C.ROLE_STUDENT, T).includes("GPA 0.61"), "AI：学生问本人 GPA");
  ok(ai("田清扬的GPA").includes("GPA 0.61"), "AI：指定学生 GPA");
  ok(ai("田清扬进步了吗").includes("判定：稳步上升"), "AI：指定学生趋势（含进步关键词）");
  ok(ai("田清扬期中考考得怎么样").includes("【学生档案】"), "AI：原档案意图不受新分支影响");
  ok(ai("谁不及格").includes("不及格名单"), "AI：原不及格名单意图不受影响");
  ok(ai("全班及格率多少").includes("及格率 86.6%"), "AI：原及格率意图不受影响");
  ok(ai("哪门课最难").includes("均分最低的是"), "AI：原最难课程意图不受影响");
  ok(ai("预测田清扬下次考多少分").includes("预测第 4 次 64.35"), "AI：原预测意图不受影响");
  ok(ai("田清扬排第几").includes("年级第 35"), "AI：原排名意图不受影响");
  ok(ai("今天天气如何").includes("离线运行") && ai("今天天气如何").includes("可以问"), "AI：兜底回答仍提示离线并给出示例");

  /* ---- v0.0.2 增强意图 ---- */
  ok(ai("哪门课最简单").includes("均分最高（最容易）的是《大学英语》") && ai("哪门课最简单").includes("74.71"), "AI：最容易课程（不再误答最难）");
  ok(ai("哪门课最容易").includes("大学英语"), "AI：最容易同义问法");
  ok(ai("哪门课挂科最多").includes("不及格最多的是《数据结构》") && ai("哪门课挂科最多").includes("7 人次"), "AI：挂科最多课程");
  ok(ai("前3名").includes("1. 程浩然（2023010113）89.17 分") && ai("前3名").includes("3. 余一鸣"), "AI：前 N 名榜单");
  ok(ai("前三名").includes("前 3 名"), "AI：中文数字前 N 名");
  ok(ai("谁第一").includes("加权均分最高：程浩然"), "AI：谁第一");
  ok(ai("期末考谁第一").includes("期末考加权均分最高：程浩然") && ai("期末考谁第一").includes("99.28"), "AI：问句内指定期末考");
  ok(ai("田清扬第三次考得怎么样").includes("期末考（2026-11-28）"), "AI：第 N 次识别为对应考试");
  ok(ai("中位数多少").includes("中位数 72.3") && ai("中位数多少").includes("标准差 13.34"), "AI：中位数 / 标准差");
  ok(ai("全班优秀率多少").includes("优秀率 8.4%"), "AI：优秀率");
  ok(ai("分数段分布").includes("90-100 优秀：20 条（8.4%）"), "AI：分数段分布");
  ok(ai("高等数学的分数段分布").includes("《高等数学》") && ai("高等数学的分数段分布").includes("分数段分布："), "AI：单科分布追加");
  ok(ai("计算机2301班怎么样").includes("【班级】计算机2301") && ai("计算机2301班怎么样").includes("加权均分 72.08"), "AI：单班统计");
  ok(ai("2301班怎么样").includes("计算机2301"), "AI：班级数字简称");
  ok(!ai("计算机2301班怎么样", C.ROLE_STUDENT, T).includes("班内最高"), "AI：单班统计（学生不显示他人姓名）");
  ok(ai("秦天宇和田清扬谁考得好").includes("【对比】秦天宇 vs 田清扬") && ai("秦天宇和田清扬谁考得好").includes("+20.19"), "AI：双人对比");
  ok(ai("秦天宇和田清扬谁考得好").includes("逐科对比"), "AI：双人对比含逐科");
  ok(ai("田清扬挂了几科").includes("3 门不及格：C语言程序设计 56.0"), "AI：指定学生挂科简答");
  ok(ai("我挂了几科", C.ROLE_STUDENT, T).includes("3 门不及格"), "AI：学生问本人挂科");
  ok(ai("田清扬哪科最差").includes("最薄弱：大学物理 52.5") && ai("田清扬哪科最差").includes("最强：高等数学 64.7"), "AI：学生最强/最弱科");
  ok(ai("邹逸凡缺考了吗").includes("缺考 1 门：C语言程序设计"), "AI：指定学生缺考简答");
  ok(ai("有多少学生").includes("40 名学生（3 个班级）") && ai("有多少学生").includes("720 条成绩记录"), "AI：数据概况");
  ok(ai("全班多少人").includes("40 名学生"), "AI：全班人数");
  ok(ai("你好").includes("离线规则助手"), "AI：问候");
  ok(ai("谢谢").includes("不客气"), "AI：致谢");
  ok(ai("帮助").includes("离线规则助手") && ai("帮助").includes("追问"), "AI：帮助清单");
  ok(ai("帮助", C.ROLE_STUDENT, T).includes("我的排名"), "AI：帮助（学生版）");
  ok(ai("前10名", C.ROLE_STUDENT, T).includes("学生身份不显示其他同学的名次") && ai("前10名", C.ROLE_STUDENT, T).includes("年级第 35"), "AI：前 N 名（学生仅本人）");
  ok(ai("今天天气如何").includes("输入「帮助」"), "AI：兜底提示帮助命令");
  ok(ai("排名怎么查").includes("试试这样问"), "AI：兜底按关键词推荐问法");
  eq(C.cnNum("十五"), 15, "cnNum：十五");
  eq(C.cnNum("二十"), 20, "cnNum：二十");
  eq(C.examInQuestion(s, "第2场"), 1, "examInQuestion：第 2 场");
  eq(C.classInQuestion(s, "软件2301班情况"), "软件2301", "classInQuestion：完整班级名");
  const forced = C.aiAnswer(s, "田清扬排第几", C.ROLE_TEACHER, -1, 1, { forceExam: 2 }).lines.join("\n");
  ok(forced.includes("期末考") && forced.includes("年级第 33"), "AI：forceExam 覆盖当前考试");
  const meta = C.aiAnswer(s, "田清扬考得怎么样", C.ROLE_TEACHER, -1, 1);
  eq(meta.intent, "profile", "AI：返回 intent 元数据");
  eq(meta.studentIdx, T, "AI：返回 studentIdx 元数据");
  ok(Array.isArray(meta.followUps) && meta.followUps.length >= 2, "AI：返回追问建议");
  const metaC = C.aiAnswer(s, "高等数学怎么样", C.ROLE_TEACHER, -1, 1);
  eq(metaC.courseIdx, 0, "AI：返回 courseIdx 元数据");
}

/* ================= 汇总 ================= */
console.log("========================================");
console.log(`v0.0.2 新增测试：通过 ${pass} 项，失败 ${fail} 项`);
if (failures.length) {
  console.log("\n失败明细：");
  for (const f of failures) console.log("  × " + f);
  process.exit(1);
} else {
  console.log("全部通过 ✔");
  process.exit(0);
}
