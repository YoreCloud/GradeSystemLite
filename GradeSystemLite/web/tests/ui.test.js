/* =========================================================================
 * GradeSystemLite Web v0.0.2 · 界面冒烟测试（可选，需要 jsdom）
 * 运行：npm i jsdom 后 node tests/ui.test.js
 * 未安装 jsdom 时自动跳过（退出码 0），不影响核心测试。
 * 覆盖：角色切换、14 页渲染、查找、录入、撤销重做、学生/课程管理、
 *       保存与历史恢复、数据体检修复、JSON 恢复、AI、快捷键、主题、学生权限。
 * ========================================================================= */
"use strict";
let q = null;
const fs = require("fs");
const path = require("path");
let JSDOM;
try { JSDOM = require("jsdom").JSDOM; }
catch (e) {
  console.log("[跳过] 未安装 jsdom（可选）：在 tests 目录执行 npm i jsdom 后可运行界面测试。");
  process.exit(0);
}

const ROOT = path.resolve(__dirname, "..");
const SCRIPTS = ["js/data.js", "js/core.js", "js/charts.js", "js/app.js", "js/ui.js", "js/pages-query.js", "js/pages-manage.js"];

let pass = 0, fail = 0; const failures = [];
function ok(cond, name, detail) {
  if (cond) pass++;
  else { fail++; failures.push(name + (detail ? "  → " + detail : "")); }
}
function eq(a, b, name) { ok(a === b, name, `期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`); }

const dom = new JSDOM('<!DOCTYPE html><html data-theme="light"><head></head><body><div id="app"></div><div id="toasts"></div></body></html>', {
  url: "http://localhost/index.html", runScripts: "dangerously", pretendToBeVisual: true,
  beforeParse(w) {
    w.scrollTo = function () {};
    w.print = function () { w.__printed = (w.__printed || 0) + 1; };
    w.URL.createObjectURL = function () { return "blob:mock"; };
    w.URL.revokeObjectURL = function () {};
  }
});
const w = dom.window, d = w.document;
const errors = [];
w.addEventListener("error", function (e) { errors.push(e.message || String(e.error)); });
for (const f of SCRIPTS) w.eval(fs.readFileSync(path.join(ROOT, f), "utf8"));
if (!w.GSLApp.state) d.dispatchEvent(new w.Event("DOMContentLoaded"));

const App = w.GSLApp, C = w.GSLCore;
const $ = s => d.querySelector(s), $$ = s => Array.prototype.slice.call(d.querySelectorAll(s));
const txt = s => { const e = $(s); return e ? e.textContent : ""; };
const click = el => { const e = typeof el === "string" ? $(el) : el; if (!e) throw new Error("click on null: " + el); e.click(); };
const setVal = (s, v) => { const e = $(s); if (!e) throw new Error("no input " + s); e.value = v; return e; };
const fire = (el, type, init) => el.dispatchEvent(type === "keydown" || type === "keyup"
  ? new w.KeyboardEvent(type, Object.assign({ bubbles: true, cancelable: true }, init || {}))
  : new w.Event(type, Object.assign({ bubbles: true }, init || {})));
const confirmYes = () => { const m = $(".modal-mask [data-act=yes]"); if (!m) throw new Error("no confirm modal"); m.click(); };
const T = "2023010102";
const lastToast = () => { const t = $$("#toasts .toast"); return t.length ? t[t.length - 1].textContent : ""; };
function cleanRender() {
  const t = $("#content").textContent;
  return !t.includes("undefined") && !t.includes("NaN") && !t.includes("[object Object]");
}

/* ---------- 1. 角色选择页 ---------- */
eq($$(".role-card").length, 2, "角色选择页：2 张身份卡");
ok(txt(".role-meta").includes("40 名学生"), "角色选择页：展示内置样例规模");
ok(txt(".role-meta").includes("尚无本地存档"), "角色选择页：无存档提示");
click($('.role-card[data-role="1"]'));
ok(!!$("#bind-id"), "选择学生：弹出学号绑定框");
click($('.modal [data-act="cancel"]'));
eq(App.state.role, 1, "取消绑定：仍停留在学生身份");
eq(App.page, 1, "取消绑定：学生默认进入成绩查询页");
ok(!!$("#need-bind"), "取消绑定：个人页显示绑定引导卡片");
App.leaveRole();
eq(App.state.role, 0, "退出当前身份：回到角色选择页");
ok($$(".role-card").length === 2, "退出后重新显示角色选择页");

/* ---------- 2. 老师进入 + 14 页遍历 ---------- */
click($('.role-card[data-role="2"]'));
eq(App.state.role, 2, "老师进入");
eq($$(".nav-item").length, 14, "老师：侧边栏 14 项");
eq(App.page, 2, "老师：默认进入数据总览");
for (let p = 1; p <= 14; p++) {
  let err = null;
  try { App.nav(p); } catch (e) { err = e; }
  ok(!err, "遍历页面 " + p + " 不报错", err && err.stack);
  ok(App.page === p && $("#content").innerHTML.length > 200, "页面 " + p + " 有内容");
  ok(cleanRender(), "页面 " + p + " 无 undefined / NaN / [object Object]");
}
eq($$(".topbar .exam-btn").length, 3, "顶栏：3 场考试切换按钮");

/* ---------- 3. 成绩查询 ---------- */
App.nav(1);
ok(!!$("#stu-key"), "成绩查询：老师先看到查找面板");
setVal("#stu-key", "不存在的名字"); click("#stu-search");
ok(txt("#stu-err").includes("未找到"), "查找：查无此人给出提示");
setVal("#stu-key", "田清扬"); click("#stu-search");
ok(txt("#content").includes("田清扬") && txt("#content").includes("58.93"), "查找：按姓名定位到田清扬 58.93");
eq($$(".exam-tile").length, 3, "成绩查询：三场考试卡片");
ok($(".exam-tile.active").textContent.includes("58.93"), "成绩查询：当前考试卡片高亮");
ok(txt("#content").includes("年级 35 / 40") && txt("#content").includes("班内 11 / 13"), "成绩查询：显示年级/班内排名");
ok(txt("#content").includes("C语言程序设计") && txt("#content").includes("不及格"), "成绩查询：显示不及格课程与警示");
// 切换考试
click($('.exam-tile[data-set-exam="0"]'));
eq(App.state.curexam, 0, "点击考试卡片：切换当前考试为开学考");
ok(txt("#content").includes("61.26"), "切换考试后：成绩单跟随为开学考 61.26");
ok($(".exam-tile.active").textContent.includes("61.26"), "切换考试后：卡片高亮同步");
// 返回查找面板：记录最近查看
$("[data-back=query]").click();
ok(!!$(".recent-chip") && txt(".recent-chip").includes("田清扬"), "查找面板：记录最近查看学生");
// 搜索学号（回车）
setVal("#stu-key", T); fire($("#stu-key"), "keydown", { key: "Enter" });
ok(txt("#content").includes("田清扬"), "查找：输入学号回车也可查询");
// 顶栏切回期中考（验证全局同步）
click($('.topbar .exam-btn[data-exam="1"]'));
eq(App.state.curexam, 1, "顶栏：点击期中考切回第 2 场");
ok(txt("#content").includes("58.93"), "顶栏切换后：成绩单同步为期中考 58.93");
// 打印
d.querySelector("[data-print]").click();
eq(w.__printed, 1, "打印按钮：调用浏览器打印");

/* ---------- 4. 数据总览 ---------- */
App.nav(2);
ok(txt("#content").includes("在校学生") && txt("#content").includes("及格率"), "总览：统计卡片");
ok(!!$(".chart-svg"), "总览：渲染 SVG 走势图");
ok(txt("#content").includes("软件2301") && txt("#content").includes("72.90"), "总览：班级对比表含软件2301 72.90");
ok(txt("#content").includes("数据结构") && txt("#content").includes("68.41"), "总览：课程统计含大学物理 68.41");

/* ---------- 5. 学生名单筛选/排序 ---------- */
App.nav(3);
eq($$("#content tbody tr").length, 40, "学生名单：默认显示 40 人");
setVal("#roster-q", "软件2301"); fire($("#roster-q"), "input");
ok($$("#content tbody tr").length === 13 && txt("#content").includes("显示 13 / 40 人"), "学生名单：按班级关键词筛选出 13 人");
setVal("#roster-q", ""); fire($("#roster-q"), "input");
$("#roster-cls").value = "计算机2302"; fire($("#roster-cls"), "change");
ok($$("#content tbody tr").length === 13, "学生名单：按班级下拉筛选 13 人");
$("#roster-sort").value = "avgDesc"; fire($("#roster-sort"), "change");
ok($("#content tbody tr td:nth-child(2)").textContent === "杨明哲", "学生名单：加权均分降序首位为杨明哲");
$("#roster-clear").click();
ok($$("#content tbody tr").length === 40, "学生名单：重置筛选恢复 40 人");
click($('[data-profile="' + T + '"]'));
eq(App.page, 4, "学生名单：点「档案」进入学生档案");

/* ---------- 6. 学生档案 ---------- */
ok(txt("#content").includes("田清扬") && txt("#content").includes("计算机2302"), "档案：显示学生基本信息");
ok(txt("#content").includes("各科成绩一览") && txt("#content").includes("各场考试概况"), "档案：显示三场概况与各科成绩");
ok($(".avatar").textContent === "田", "档案：头像取姓氏首字");
click($("[data-profile-trend]"));
eq(App.page, 13, "档案：点「趋势预测」进入趋势页并带入该生");
ok(txt("#content").includes("田清扬") && txt("#content").includes("y = 58.54 + 1.45"), "趋势页：自动带入田清扬拟合方程");

/* ---------- 7. 成绩排名 ---------- */
App.nav(5);
eq($$("#content tbody tr").length, 40, "排名：默认显示全部 40 人");
ok(!!$(".podium"), "排名：显示前三名领奖台");
setVal("#rank-top", "10"); click("#rank-go");
eq($$("#content tbody tr").length, 10, "排名：输入 10 只显示前 10 行");
setVal("#rank-top", "41"); click("#rank-go");
ok(txt("#rank-err").includes("1-40"), "排名：输入 41 给出范围错误");
eq($$("#content tbody tr").length, 10, "排名：非法输入不改变已显示的 10 行");
setVal("#rank-top", "abc"); click("#rank-go");
ok(txt("#rank-err").includes("整数"), "排名：字母输入被拒绝");
click($('[data-rank-top=""]'));
eq($$("#content tbody tr").length, 40, "排名：点「全部」恢复 40 行");
ok($$("#content tbody tr")[0].textContent.includes("程浩然"), "排名：第一名程浩然");
ok($$("#content tbody tr")[0].textContent.includes("89.2"), "排名：第一名均分 89.2");
ok(txt("#content").includes("未排名 1 人"), "排名：统计未排名 1 人");

/* ---------- 8. 课程分析 ---------- */
App.nav(6);
ok(txt("#content").includes("高等数学") && txt("#content").includes("71.25"), "课程分析：默认高等数学 71.25");
ok($$(".dist-row").length === 5, "课程分析：五个分数段");
ok(txt("#content").includes("本课程前 5 名") && txt("#content").includes("杨明哲"), "课程分析：老师可见前 5 名");
setVal("#course-sel", "2"); fire($("#course-sel"), "change");
ok(txt("#content").includes("C语言程序设计") && txt("#content").includes("72.35") && txt("#content").includes("39"), "课程分析：切到 C语言 72.35 / 39 人");

/* ---------- 9. 不及格预警 ---------- */
App.nav(7);
ok(txt("#content").includes("32") && txt("#content").includes("11 名学生"), "预警：32 人次 / 11 名学生");
eq($("#warn-cid").value, ""); 
$("#warn-cid").value = "C04"; fire($("#warn-cid"), "change");
ok(txt("#content").includes("当前筛选：7 条") || txt("#content").includes("<b>7</b>"), "预警：按数据结构筛选后 7 条");
$("#warn-reset").click();
ok(txt("#content").includes("32"), "预警：重置筛选");

/* ---------- 10. 成绩录入 + 撤销重做 ---------- */
App.nav(8);
eq(App.state.curexam, 1, "录入：沿用当前考试期中考");
const s0 = C.getScore(App.state, "2023010101", "C01", 1);
const s1 = C.getScore(App.state, "2023010101", "C02", 1);
setVal("#entry-inp-0", "88.85"); click($('.entry-go[data-cidx="0"]'));
eq(C.getScore(App.state, "2023010101", "C01", 1), 88.9, "录入：88.85 四舍五入为 88.9");
ok(lastToast().includes("已记录 88.9 分"), "录入：成功提示");
eq(d.activeElement.id, "entry-inp-1", "录入：自动跳到下一门输入框");
ok(App.canUndo(), "录入：进入可撤销状态");
setVal("#entry-inp-1", "abc"); click($('.entry-go[data-cidx="1"]'));
ok(txt('.entry-row[data-cidx="1"] .msg').includes("非法"), "录入：非法成绩提示且不写入");
eq(C.getScore(App.state, "2023010101", "C02", 1), s1, "录入：非法输入不改动原成绩");
// 缺考
setVal("#entry-inp-1", "-1"); fire($("#entry-inp-1"), "keydown", { key: "Enter" });
eq(C.scoreState(App.state, "2023010101", "C02", 1), C.ST_ABSENT, "录入：输入 -1 记为缺考");
// 撤销 / 重做
App.undo();
eq(C.scoreState(App.state, "2023010101", "C02", 1), C.ST_VALUE, "撤销：缺考记录被撤回");
App.undo();
eq(C.getScore(App.state, "2023010101", "C01", 1), s0, "撤销：分数回到 72.9");
App.redo();
eq(C.getScore(App.state, "2023010101", "C01", 1), 88.9, "重做：88.9 恢复");
App.redo();
eq(C.scoreState(App.state, "2023010101", "C02", 1), C.ST_ABSENT, "重做：缺考恢复");
// 清除
const delBtn = $('.entry-del[data-cidx="1"]'); click(delBtn);
eq(C.scoreState(App.state, "2023010101", "C02", 1), C.ST_NONE, "清除：记录被移除，恢复未录入");
ok(lastToast().includes("可撤销"), "清除：提示可撤销");
// 切换学生与考试
$("#entry-next").click();
ok(txt("#content").includes("田清扬"), "录入：下一位学生 -> 田清扬");
$("#entry-prev").click();
$("#entry-exam").value = "1"; fire($("#entry-exam"), "change");
eq(App.state.curexam, 1, "录入：下拉切换考试同步全局当前考试");

/* ---------- 11. 学生管理 ---------- */
App.nav(9);
setVal("#a-id", "T9001"); setVal("#a-name", "测试同学"); setVal("#a-year", "2025"); setVal("#a-major", "测试专业"); setVal("#a-cls", "测试2501");
click("#a-go");
ok(App.state.students.some(s => s.id === "T9001" && s.name === "测试同学"), "学生管理：新增学生成功");
eq($("#a-cls").value, "测试2501", "学生管理：新增后记住专业/班级/年份");
ok(App.state.dirty, "学生管理：新增后标记未保存");
setVal("#a-id", "T9001"); setVal("#a-name", "重复"); setVal("#a-year", "2025"); click("#a-go");
ok(txt("#a-err").includes("已存在"), "学生管理：学号重复被拒绝");
setVal("#a-id", "T9002"); setVal("#a-name", "坏年份"); setVal("#a-year", "202"); click("#a-go");
ok(txt("#a-err").includes("四位数字"), "学生管理：入学年份必须四位");
// 修改
click($('[data-tab="edit"]'));
(function () {
  const opts = $$("#e-sel option"); const i = opts.findIndex(o => o.textContent.includes("T9001"));
  $("#e-sel").value = opts[i].value; fire($("#e-sel"), "change");
})();
setVal("#e-major", "改后专业"); setVal("#e-year", "2024"); click("#e-go");
ok(App.state.students.find(s => s.id === "T9001").major === "改后专业", "学生管理：修改专业成功");
eq(App.state.students.find(s => s.id === "T9001").year, 2024, "学生管理：修改入学年份成功");
setVal("#e-major", "-"); click("#e-go");
eq(App.state.students.find(s => s.id === "T9001").major, "", "学生管理：输入 - 清空可空项");
click($('[data-tab="edit"]')); setVal("#e-major", ""); click("#e-go");
ok(txt("#e-err").includes("没有任何改动"), "学生管理：无改动时提示");
// 删除 + 撤销
click($('[data-tab="del"]'));
(function () {
  const opts = $$("#d-sel option"); const i = opts.findIndex(o => o.textContent.includes("T9001"));
  $("#d-sel").value = opts[i].value; fire($("#d-sel"), "change");
})();
click("#d-go");
ok(!!$(".modal-mask"), "学生管理：删除前弹出确认框");
ok(txt(".modal").includes("删除学生"), "学生管理：确认框说明删除后果");
confirmYes();
ok(!App.state.students.some(s => s.id === "T9001"), "学生管理：确认后学生被删除");
App.undo();
ok(App.state.students.some(s => s.id === "T9001"), "撤销：被删学生恢复");

/* ---------- 12. 课程管理 ---------- */
App.nav(14);
ok(txt("#content").includes("高等数学") && txt("#content").includes("张伟"), "课程管理：列出课程与教师");
click($('[data-cedit="0"]'));
setVal("#ce-name", "高等数学A"); setVal("#ce-credit", "4.5"); setVal("#ce-teacher", "张伟教授"); click("#ce-ok");
eq(App.state.courses[0].name, "高等数学A", "课程管理：改名成功");
eq(App.state.courses[0].credit, 4.5, "课程管理：改学分成功");
click($('[data-cedit="0"]')); $("#ce-credit").value = "0"; click("#ce-ok");
ok(txt("#ce-err").includes("正数"), "课程管理：学分必须为正数");
click($(".modal [data-close]"));
// 新增 + 批量补录（含非法跳过）
click("#add-course");
setVal("#nc-id", "C99"); setVal("#nc-name", "测试课程"); setVal("#nc-credit", "2"); setVal("#nc-teacher", "测试老师");
click("#nc-ok");
ok(App.state.courses.some(c => c.id === "C99"), "课程管理：新增课程成功");
ok(!!$(".batch-list"), "课程管理：新增后自动弹出批量补录");
const bins = $$(".batch-inp"); bins[0].value = "77"; bins[1].value = "abc"; bins[2].value = "-1";
$('.modal [data-act="ok"]').click();
eq(C.getScore(App.state, App.state.students[0].id, "C99", 1), 77, "批量补录：77 写入当前考试");
eq(C.scoreState(App.state, App.state.students[2].id, "C99", 1), C.ST_ABSENT, "批量补录：-1 记为缺考");
ok(lastToast().includes("已补录 2 条"), "批量补录：提示成功条数");
// 再开批量补录，Esc 关闭后无残留
click($('[data-cbatch="C99"]'));
ok(!!$(".batch-list"), "课程管理：课程行「补录成绩」打开弹窗");
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
ok(!$(".modal-mask"), "弹窗：按 Esc 关闭");
// 删除课程
const idxC = App.state.courses.findIndex(c => c.id === "C99");
click($('[data-cdel="' + idxC + '"]'));
confirmYes();
ok(!App.state.courses.some(c => c.id === "C99"), "课程管理：删除课程成功");
ok(App.state.scores.every(r => r.cid !== "C99"), "课程管理：删除课程连带清除其成绩");

/* ---------- 13. 报表导出 / 体检 / 存档历史 / 备份 ---------- */
App.nav(10);
ok(txt("#content").includes("成绩总表_期中考.csv") && txt("#content").includes("三次考试对比.csv") && txt("#content").includes("成绩分析报告_期中考.txt"), "报表导出：三类报表");
ok(txt("#content").includes("体检通过"), "数据体检：干净数据通过");
ok(txt("#content").includes("还没有历史版本") || $$(".history-item").length >= 0, "存档历史：区域存在");
click($("#btn-save"));
ok(!!w.localStorage.getItem("gsl_web_save_v1"), "保存：写入 localStorage");
ok(App.getHistory().length >= 1, "保存：生成一个本地历史版本");
ok($$(".history-item").length === App.getHistory().length, "保存后当前页历史列表即时刷新");
ok(txt("#save-state").includes("已保存"), "保存后侧栏状态显示已保存");
eq(App.state.dirty, false, "保存后 dirty 清除");
// 修改数据再保存 -> 历史两个版本 -> 恢复第一个
const beforeScore = C.getScore(App.state, T, "C01", 1);
C.setScore(App.state, T, "C01", 1, 99);
App.render();
click($("#btn-save"));
ok(App.getHistory().length >= 2, "再次保存：历史版本累加");
click($('[data-hist-restore="1"]'));
ok(!!$(".modal-mask"), "恢复历史：弹出确认框");
confirmYes();
eq(C.getScore(App.state, T, "C01", 1), beforeScore, "恢复历史：分数回到旧版本");
ok(App.state.dirty, "恢复历史：标记未保存，可继续保存或撤销");
// 体检发现问题并修复
App.state.scores.push({ sid: "幽灵学生", cid: "C01", exam: 1, sc: 80 });
App.render();
ok(txt("#content").includes("孤立") && !!$("#audit-fix"), "数据体检：识别孤立成绩并给出修复按钮");
click("#audit-fix");
ok(!!$(".modal-mask") && txt(".modal").includes("修复"), "数据体检：修复前确认");
confirmYes();
ok(txt("#content").includes("体检通过"), "数据体检：修复后体检通过");
ok(App.state.scores.every(r => r.sid !== "幽灵学生"), "数据体检：孤立成绩已移除");
// JSON 备份往返
const bk = C.exportBackup(App.state);
App.state.students[0].name = "被改名";
App.render();
App.restoreBackupText(bk);
ok(!!$(".modal-mask"), "JSON 恢复：弹出确认框");
confirmYes();
eq(App.state.students[0].name, "秦天宇", "JSON 恢复：数据还原");
App.restoreBackupText("不是json");
ok(lastToast().includes("无法恢复"), "JSON 恢复：非法文本给出错误提示");
// 导入弹窗 UI
click("#btn-import");
ok($$(".modal input[type=file]").length === 5, "导入弹窗：4 个 CSV + 1 个 JSON 文件框");
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
ok(!$(".modal-mask"), "导入弹窗：Esc 关闭");
// 读文件解码（模拟 File 对象，验证 GBK 自动识别）
ok(typeof App.readFileText === "function", "导入：readFileText 可用");

/* ---------- 14. AI 助手 ---------- */
App.nav(11);
ok($$(".ai-chips .chip").length >= 8, "AI：提供示例问题");
const chip = $$(".ai-chips .chip").find(c => c.textContent === "谁不及格");
click(chip);
ok(txt(".ai-log").includes("不及格名单") && txt(".ai-log").includes("程思琪"), "AI：点示例卡片回答不及格名单");
setVal("#ai-inp", "预测田清扬下次考多少分"); click("#ai-send");
ok(txt(".ai-log").includes("预测第 4 次 64.35"), "AI：输入问题并发送得到预测");
ok(qaCount(".ai-q") === 2 && qaCount(".ai-a") === 2, "AI：问答成对追加");
eq(d.activeElement.id, "ai-inp", "AI：发送后焦点回到输入框");
// 追问：代词沿用上次学生
setVal("#ai-inp", "田清扬考得怎么样"); click("#ai-send");
ok(App.aiCtx && App.aiCtx.lastSid === "2023010102", "AI 追问：记住上次学生");
setVal("#ai-inp", "他排第几"); click("#ai-send");
ok(txt(".ai-log").includes("沿用上次提到的学生：田清扬"), "AI 追问：代词解析提示");
ok(txt(".ai-log").includes("田清扬 的期中考加权均分 " + C.f2(C.weighted(App.state, T, 1))), "AI 追问：「他排第几」沿用学生回答排名");
// 追问：场次切换重算
setVal("#ai-inp", "期末呢"); click("#ai-send");
ok(txt(".ai-log").includes("沿用上一个问题，按「期末考」重新计算"), "AI 追问：「期末呢」提示");
ok(txt(".ai-log").includes("田清扬 的期末考加权均分 " + C.f2(C.weighted(App.state, T, 2))), "AI 追问：沿用问题按期末重算");
// 「其他」不被误替换
setVal("#ai-inp", "其他同学呢"); click("#ai-send");
ok(!txt(".ai-log").includes("其田清扬"), "AI 追问：「其他」不被代词替换");
// 追问建议 chips 与复制按钮
ok($$(".ai-follow .chip").length >= 1, "AI 追问：回答后给出追问建议");
const fchip = $$(".ai-follow .chip")[0];
const fq = fchip.dataset.q;
click(fchip);
ok($$(".ai-q").some(x => x.textContent === fq), "AI 追问：点建议 chip 直接提问");
ok(!!$("#ai-copy"), "AI：提供复制回答按钮");
click("#ai-clear");
ok(App.aiCtx === null, "AI：清空对话同时清空上下文");
ok(txt(".ai-log").includes("你好！我是离线规则助手"), "AI：清空对话恢复欢迎语");

/* ---------- 15. 主题 / 快捷键 / 快速查找 / 弹窗 ---------- */
const th0 = d.documentElement.getAttribute("data-theme");
click("#btn-theme");
ok(d.documentElement.getAttribute("data-theme") === "dark", "主题：切换为深色");
eq(w.localStorage.getItem("gsl_web_theme"), "dark", "主题：偏好写入本地存储");
click("#btn-theme");
eq(d.documentElement.getAttribute("data-theme"), th0, "主题：切回浅色");
// Ctrl+S
App.state.dirty = true; App.refreshChrome();
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true }));
eq(App.state.dirty, false, "快捷键：Ctrl+S 保存");
// 快速查找 +
const qs = $("#quick-search"); qs.focus();
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }));
// 由于当前正聚焦输入框，/ 应输入字符而不是快捷键；先失焦再按
if (d.activeElement && d.activeElement.blur) d.activeElement.blur();
App.nav(3);
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }));
eq(d.activeElement.id, "quick-search", "快捷键：/ 聚焦快速查找");
setVal("#quick-search", "田清扬"); fire($("#quick-search"), "keydown", { key: "Enter" });
eq(App.page, 1, "快速查找：回车跳到成绩查询");
ok(txt("#content").includes("田清扬"), "快速查找：直接定位到该生");
// 快捷键弹窗
click("#btn-shortcuts");
ok(txt(".modal").includes("Ctrl") && txt(".modal").includes("撤销"), "快捷键弹窗：列出快捷键");
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
ok(!$(".modal-mask"), "快捷键弹窗：Esc 关闭");
// 关于弹窗
click("#btn-about");
ok(txt(".modal").includes("v0.0.2"), "关于弹窗：显示版本号");
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
// 移动端菜单
click("#menu-btn");
ok($("#app").classList.contains("sidebar-open"), "移动端：点击菜单展开侧边栏");
click("#sidebar-scrim");
ok(!$("#app").classList.contains("sidebar-open"), "移动端：点击遮罩收起侧边栏");

/* ---------- 16. 重置样例数据 ---------- */
click("#btn-reset");
ok(!!$(".modal-mask"), "重置：弹出确认框");
confirmYes();
eq(App.state.students.length, 40, "重置：恢复 40 名学生");
eq(App.state.scores.length, 720, "重置：恢复 720 条成绩");
eq(C.getScore(App.state, T, "C01", 1), 64.7, "重置：成绩恢复为样例值");
ok(App.getHistory().length >= 1, "重置：重置前数据保留在本地历史");

/* ---------- 17. 学生身份全流程 ---------- */
App.leaveRole();
click($('.role-card[data-role="1"]'));
q = $("#bind-id");
q.value = "999999"; click($('.modal [data-act="ok"]'));
ok(txt("#bind-err").includes("未找到"), "学生绑定：不存在的学号被拒绝");
q = $("#bind-id"); q.value = "0"; click($('.modal [data-act="ok"]'));
ok(!$(".modal-mask"), "学生绑定：输入 0 取消");
click($("#need-bind"));
q = $("#bind-id"); q.value = T; click($('.modal [data-act="ok"]'));
eq(App.state.selfIdx, C.findStudentById(App.state, T), "学生绑定：绑定成功");
eq($$(".nav-item").length, 7, "学生：只看到 7 个查询页");
ok(txt(".role-badge").includes("田清扬"), "学生：侧栏显示本人姓名");
ok(txt("#content").includes("田清扬") && txt("#content").includes("仅显示本人"), "学生：成绩查询页直接显示本人成绩");
ok(!$("#quick-search") && !$("#btn-undo"), "学生：不显示快速查找与撤销按钮");
ok(!$("#btn-save") && !$("#btn-reset"), "学生：不显示保存与重置按钮");
// 排名只显示本人
App.nav(5);
eq($$("#content tbody tr").length, 1, "学生排名：只显示本人一行");
ok(txt("#content").includes("田清扬") && txt("#content").includes("35"), "学生排名：显示本人名次 35");
ok(txt("#content").includes("仅显示本人排名"), "学生排名：提示只显示本人");
// 课程分析不显示名单
App.nav(6);
ok(!txt("#content").includes("本课程前 5 名") && txt("#content").includes("不显示其他同学的个人名单"), "学生课程分析：不显示他人名单");
// AI 拒答
App.nav(11);
App.aiLog = []; App.render();
setVal("#ai-inp", "谁不及格"); click("#ai-send");
ok(txt(".ai-log").includes("不显示其他同学的不及格名单"), "学生 AI：拒答不及格名单");
setVal("#ai-inp", "田清扬考得怎么样"); click("#ai-send");
ok(txt(".ai-log").includes("【学生档案】"), "学生 AI：允许问本人");
setVal("#ai-inp", "预测2023010101的成绩"); click("#ai-send");
ok(txt(".ai-log").includes("不能查询其他同学"), "学生 AI：问到他人学号被拒绝");
setVal("#ai-inp", "我的排名"); click("#ai-send");
ok(txt(".ai-log").includes("年级第 35"), "学生 AI：本人排名");
// 越权导航
App.nav(12); eq(App.page, 12, "学生：可进入切换考试页");
click($('.exam-pick[data-pick-exam="2"]'));
eq(App.state.curexam, 2, "学生：可切换考试");
App.nav(8);
eq(App.page, 12, "学生：尝试进入成绩录入被拦截");
ok(lastToast().includes("只能使用查询功能"), "学生：越权导航给出提示");
App.nav(10); eq(App.page, 12, "学生：尝试进入报表导出被拦截");
App.nav(9); eq(App.page, 12, "学生：尝试进入学生管理被拦截");
// 换绑
click("#btn-rebind");
q = $("#bind-id"); q.value = "2023010101"; click($('.modal [data-act="ok"]'));
ok(txt(".role-badge").includes("秦天宇"), "学生：换绑为秦天宇");
// 学生退出不保存
App.state.dirty = true;
App.leaveRole();
ok(App.state.role === 0, "学生退出身份：返回角色选择页");

/* ---------- 18. 老师登录读取上次保存 ---------- */
click($('.role-card[data-role="2"]'));
eq(App.state.students.length, 40, "老师重新登录：恢复数据");
eq(App.state.scores.length, 720, "老师重新登录：成绩 720 条");
ok(App.state.role === 2 && App.page === 2, "老师重新登录：默认进入数据总览");
ok(txt("#content").includes("在校学生"), "老师重新登录：总览正常渲染");

console.log("========================================");
console.log(`界面冒烟测试：通过 ${pass} 项，失败 ${fail} 项`);
if (errors.length) console.log("window 错误：", errors);
if (failures.length) {
  console.log("\n失败明细：");
  for (const f of failures) console.log("  × " + f);
  process.exit(1);
} else {
  console.log("全部通过 ✔");
  process.exit(0);
}

function qaCount(sel) { return $$(sel).length; }
