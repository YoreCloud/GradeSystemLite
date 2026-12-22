/* =========================================================================
 * GradeSystemLite Web v0.0.2 · app.js
 * 应用框架：状态、持久化、撤销/重做、本地存档历史、身份权限、主题、
 * 快捷键、导入导出、弹窗与提示。页面渲染器在 pages.js 中注册到 GSLApp.pages。
 * ========================================================================= */
(function () {
  "use strict";
  const C = window.GSLCore;
  const SAVE_KEY = "gsl_web_save_v1";     // 与 v0.0.1 同键，旧存档可直接沿用
  const HIST_KEY = "gsl_web_hist_v2";
  const THEME_KEY = "gsl_web_theme";
  const VERSION = "0.0.2";
  const MAX_HIST = 6;
  const HIST_MAX_CHARS = 2200000;

  const PAGES = [
    { id: 1, name: "成绩查询", icon: "🔍", group: 0, desc: "单人成绩单：三场概况、逐科成绩、等级与掌握情况" },
    { id: 2, name: "数据总览", icon: "📊", group: 0, desc: "当前考试的总体统计、三次走势、课程与班级对比" },
    { id: 3, name: "学生名单", icon: "📋", group: 0, desc: "全校花名册：筛选、排序、一键打开档案" },
    { id: 4, name: "学生档案", icon: "🗂️", group: 0, desc: "单个学生的资料、三场概况与各科成绩一览" },
    { id: 5, name: "成绩排名", icon: "🏅", group: 0, desc: "按加权均分排名：同分同名次，缺科不参评" },
    { id: 6, name: "课程分析", icon: "📈", group: 0, desc: "单科统计、分数段分布、班级对比与前 5 名" },
    { id: 7, name: "不及格预警", icon: "⚠️", group: 0, desc: "按课程 / 班级 / 学生汇总不及格人次，定位重点对象" },
    { id: 8, name: "成绩录入", icon: "✏️", group: 1, desc: "逐门录入成绩：0-100 有效、-1 缺考、留空跳过" },
    { id: 9, name: "学生管理", icon: "👥", group: 1, desc: "新增学生、删除学生（连带成绩）、修改资料" },
    { id: 14, name: "课程管理", icon: "📚", group: 1, desc: "课程改名 / 学分 / 教师，新增课程并批量补录成绩" },
    { id: 10, name: "报表导出", icon: "📤", group: 1, desc: "报表下载、本地存档历史、JSON / CSV 备份与数据体检" },
    { id: 11, name: "AI 助手", icon: "🤖", group: 2, desc: "离线规则问答：成绩、排名、统计、预警与趋势预测" },
    { id: 12, name: "切换考试", icon: "🔁", group: 2, desc: "切换当前查看的考试，所有统计与排名随之联动" },
    { id: 13, name: "趋势预测", icon: "📉", group: 2, desc: "三次加权均分最小二乘拟合，外推第 4 次并给出参考区间" }
  ];
  const GROUPS = ["查询与分析", "数据维护", "智能与工具"];
  const STUDENT_PAGES = [1, 4, 5, 6, 11, 12, 13];

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function pad2(n) { return n < 10 ? "0" + n : "" + n; }

  const App = {
    VERSION: VERSION,
    SAVE_KEY: SAVE_KEY,
    HIST_KEY: HIST_KEY,
    C: C,
    pages: {},
    state: null,
    page: 2,
    aiLog: [],
    aiCtx: null,
    ui: {},
    undoStack: [],
    redoStack: [],
    history: [],
    lastSavedAt: null,
    theme: "light",
    _modals: [],
    _scrollTop: false,

    /* ---------- 基础工具 ---------- */
    esc(s) {
      return String(s == null ? "" : s)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    },
    $(sel, root) { return (root || document).querySelector(sel); },
    $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); },
    fmtDateTime(iso) {
      const d = iso ? new Date(iso) : new Date();
      if (isNaN(d.getTime())) return "-";
      return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " +
        pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    },
    fmtTime(iso) {
      const d = iso ? new Date(iso) : new Date();
      if (isNaN(d.getTime())) return "";
      return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    },
    fmtStamp(iso) {
      const d = iso ? new Date(iso) : new Date();
      return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "_" + pad2(d.getHours()) + pad2(d.getMinutes());
    },
    pageMeta(id) { return PAGES.find(function (p) { return p.id === id; }); },

    /* ---------- 提示与弹窗 ---------- */
    toast(msg, kind) {
      const box = document.getElementById("toasts");
      if (!box) return;
      while (box.children.length >= 4) box.removeChild(box.firstChild);
      const el = document.createElement("div");
      el.className = "toast " + (kind || "info");
      el.setAttribute("role", "status");
      el.textContent = msg;
      box.appendChild(el);
      setTimeout(function () { el.style.opacity = "0"; el.style.transform = "translateX(12px)"; }, 2800);
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 3200);
    },

    modal(html, onMount, onClose) {
      const mask = document.createElement("div");
      mask.className = "modal-mask";
      mask.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' + html + "</div>";
      let closed = false;
      const close = function () {
        if (closed) return;
        closed = true;
        const i = App._modals.indexOf(mask);
        if (i >= 0) App._modals.splice(i, 1);
        if (mask.parentNode) mask.parentNode.removeChild(mask);
        if (onClose) onClose();
      };
      mask.addEventListener("click", function (e) { if (e.target === mask) close(); });
      document.body.appendChild(mask);
      App._modals.push(mask);
      const m = mask.querySelector(".modal");
      App.$all("[data-close]", m).forEach(function (b) { b.onclick = close; });
      if (onMount) onMount(m, close);
      setTimeout(function () {
        const f = m.querySelector("input:not([type=file]):not([disabled]), select, textarea");
        if (f) { try { f.focus(); if (f.select) f.select(); } catch (e) { /* ignore */ } }
      }, 30);
      return close;
    },

    closeTopModal() {
      if (!App._modals.length) return;
      App._modals[App._modals.length - 1].click();
    },

    confirm(title, bodyHtml, onYes, yesLabel, kind) {
      App.modal(
        '<div class="modal-head"><h3>' + App.esc(title) + "</h3></div>" +
        '<p class="confirm-body">' + bodyHtml + "</p>" +
        '<div class="actions"><button class="btn gray" data-act="no">取消</button>' +
        '<button class="btn ' + (kind === "primary" ? "" : "danger") + '" data-act="yes">' +
        App.esc(yesLabel || "确定") + "</button></div>",
        function (m, close) {
          m.querySelector('[data-act="no"]').onclick = close;
          m.querySelector('[data-act="yes"]').onclick = function () { close(); onYes(); };
        });
    },

    /* ---------- 快照 / 撤销 / 重做 ---------- */
    snapshot() {
      const st = App.state;
      return {
        students: clone(st.students), courses: clone(st.courses),
        exams: clone(st.exams), scores: clone(st.scores)
      };
    },
    applySnap(snap) {
      const st = App.state;
      st.students = clone(snap.students);
      st.courses = clone(snap.courses);
      st.exams = clone(snap.exams);
      st.scores = clone(snap.scores);
      if (st.selfIdx >= st.students.length) st.selfIdx = -1;
      App.ui.batch = null;
    },
    maxUndo() { return (App.state && App.state.scores.length > 5000) ? 8 : 24; },
    /* 包装一切数据修改：自动快照、比较是否真有变化、维护撤销栈 */
    change(label, fn) {
      const before = App.snapshot();
      const beforeStr = JSON.stringify(before);
      const ret = fn();
      if (ret === false) return false;
      const after = App.snapshot();
      if (JSON.stringify(after) === beforeStr) return false;
      App.undoStack.push({ label: label, snap: before });
      if (App.undoStack.length > App.maxUndo()) App.undoStack.shift();
      App.redoStack = [];
      App.state.dirty = true;
      App.refreshChrome();
      return ret === undefined ? true : ret;
    },
    canUndo() { return App.state && App.state.role === C.ROLE_TEACHER && App.undoStack.length > 0; },
    canRedo() { return App.state && App.state.role === C.ROLE_TEACHER && App.redoStack.length > 0; },
    undo() {
      if (!App.canUndo()) { App.toast("没有可以撤销的操作", "warn"); return; }
      const item = App.undoStack.pop();
      App.redoStack.push({ label: item.label, snap: App.snapshot() });
      App.applySnap(item.snap);
      App.state.dirty = true;
      App.toast("已撤销：" + item.label, "ok");
      App.render();
    },
    redo() {
      if (!App.canRedo()) { App.toast("没有可以重做的操作", "warn"); return; }
      const item = App.redoStack.pop();
      App.undoStack.push({ label: item.label, snap: App.snapshot() });
      App.applySnap(item.snap);
      App.state.dirty = true;
      App.toast("已重做：" + item.label, "ok");
      App.render();
    },

    /* ---------- 本地存档历史（localStorage 环形缓冲） ---------- */
    loadHistory() {
      try {
        const arr = JSON.parse(localStorage.getItem(HIST_KEY) || "[]");
        if (!Array.isArray(arr)) return [];
        return arr.filter(function (x) { return x && x.at && x.data && C.isDataShape(x.data); }).slice(0, MAX_HIST);
      } catch (e) { return []; }
    },
    getHistory() { return App.history || []; },
    persistHistory() {
      try { localStorage.setItem(HIST_KEY, JSON.stringify(App.history || [])); return true; }
      catch (e) { return false; }
    },
    pushHistory(note, data) {
      const st = App.state;
      const src = data || { students: st.students, courses: st.courses, exams: st.exams, scores: st.scores, curexam: st.curexam };
      const entry = {
        at: new Date().toISOString(), note: note || "保存",
        data: {
          students: clone(src.students), courses: clone(src.courses), exams: clone(src.exams),
          scores: clone(src.scores), curexam: typeof src.curexam === "number" ? src.curexam : 1
        }
      };
      let arr = App.history || [];
      if (arr.length && JSON.stringify(arr[0].data) === JSON.stringify(entry.data)) return;
      arr.unshift(entry);
      while (arr.length > MAX_HIST) arr.pop();
      while (arr.length > 1 && JSON.stringify(arr).length > HIST_MAX_CHARS) arr.pop();
      App.history = arr;
      App.persistHistory();
    },
    restoreHistory(index) {
      const item = (App.history || [])[index];
      if (!item) return;
      App.confirm("恢复本地历史版本",
        "将把当前数据恢复为 <b>" + App.esc(App.fmtDateTime(item.at)) + "</b> 的版本（" + App.esc(item.note) + "）。<br>" +
        "当前修改会先自动存为一个历史版本，并进入撤销栈，仍可撤回。",
        function () {
          const st = App.state;
          const cur = App.snapshot();
          App.pushHistory("恢复前自动存档", { students: st.students, courses: st.courses, exams: st.exams, scores: st.scores, curexam: st.curexam });
          App.undoStack.push({ label: "恢复历史版本（" + App.fmtTime(item.at) + "）", snap: cur });
          if (App.undoStack.length > App.maxUndo()) App.undoStack.shift();
          App.redoStack = [];
          const d = clone(item.data);
          st.students = d.students; st.courses = d.courses; st.exams = d.exams; st.scores = d.scores;
          if (typeof d.curexam === "number" && d.curexam >= 0 && d.curexam < C.MAX_EXAMS) st.curexam = d.curexam;
          st.selfIdx = -1; st.dirty = true;
          App.ui = {}; App.aiLog = []; App.aiCtx = null;
          App.toast("已恢复历史版本（" + App.fmtTime(item.at) + "）", "ok");
          App.render();
        }, "恢复", "primary");
    },
    deleteHistory(index) {
      const arr = App.history || [];
      if (!arr[index]) return;
      arr.splice(index, 1);
      App.history = arr;
      App.persistHistory();
      App.toast("已删除该历史版本", "ok");
      App.render();
    },

    /* ---------- 持久化 ---------- */
    save(silent, note) {
      const st = App.state;
      if (!st || st.role !== C.ROLE_TEACHER) return false;
      try {
        const payload = {
          v: 2, savedAt: new Date().toISOString(),
          students: st.students, courses: st.courses, exams: st.exams,
          scores: st.scores, curexam: st.curexam
        };
        localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
        st.dirty = false;
        App.lastSavedAt = payload.savedAt;
        App.pushHistory(note || "手动保存", payload);
        if (!silent) {
          App.toast("已保存到浏览器本地存储", "ok");
          App.refreshChrome();
          if (App.page === 10) App.render();   // 报表导出页展示存档历史，保存后立即刷新列表
        }
        return true;
      } catch (e) {
        if (!silent) App.toast("保存失败：" + e.message + "（可到「报表导出」下载 JSON 备份）", "err");
        return false;
      }
    },
    loadSaved() {
      try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return null;
        const d = JSON.parse(raw);
        if (C.isDataShape(d)) return d;
      } catch (e) { /* 损坏的存档忽略 */ }
      return null;
    },
    resetData() {
      App.confirm("重置为内置样例数据",
        "将丢弃当前所有修改，恢复到内置的 40 人样例数据。<br>当前数据会先自动保存为一个本地历史版本，可在「报表导出」页找回。",
        function () {
          const st = App.state;
          App.pushHistory("重置前自动存档", { students: st.students, courses: st.courses, exams: st.exams, scores: st.scores, curexam: st.curexam });
          try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
          const role = st.role, self = st.selfIdx;
          const fresh = C.createState(window.GSL_DATA);
          fresh.role = role;
          fresh.selfIdx = (role === C.ROLE_STUDENT && self >= 0 && self < fresh.students.length) ? self : -1;
          fresh.dirty = false;
          App.state = fresh;
          App.undoStack = []; App.redoStack = [];
          App.ui = {}; App.aiLog = []; App.aiCtx = null;
          App.lastSavedAt = null;
          App.toast("已恢复为内置样例数据", "ok");
          App.render();
        }, "重置", "danger");
    },

    /* ---------- 身份与权限 ---------- */
    chooseRole(role) {
      const st = App.state;
      st.role = role;
      st.selfIdx = -1;
      App.page = role === C.ROLE_STUDENT ? 1 : 2;
      App.ui = {};
      App.aiLog = []; App.aiCtx = null;
      App.undoStack = []; App.redoStack = [];
      App._scrollTop = true;
      App.render();
      if (role === C.ROLE_STUDENT) App.bindSelf(function () { App.render(); });
    },
    leaveRole() {
      const st = App.state;
      if (st.role === C.ROLE_TEACHER && st.dirty) App.save(true, "退出身份前自动保存");
      st.role = C.ROLE_NONE;
      st.selfIdx = -1;
      App.ui = {};
      App.aiLog = []; App.aiCtx = null;
      App.undoStack = []; App.redoStack = [];
      App._scrollTop = true;
      App.render();
    },
    exitApp() {
      const st = App.state;
      const wasTeacher = st.role === C.ROLE_TEACHER;
      if (wasTeacher && st.dirty) App.save(true, "退出系统前自动保存");
      st.role = C.ROLE_NONE;
      st.selfIdx = -1;
      App.ui = {};
      App.aiLog = []; App.aiCtx = null;
      App.undoStack = []; App.redoStack = [];
      App.toast(wasTeacher ? "已保存，再见" : "已退出，再见", "ok");
      App._scrollTop = true;
      App.render();
    },
    canOpen(pageId) {
      const st = App.state;
      if (st.role === C.ROLE_TEACHER) return true;
      if (st.role === C.ROLE_STUDENT) return C.isQueryPage(pageId);
      return false;
    },
    nav(pageId) {
      const st = App.state;
      if (!App.canOpen(pageId)) {
        App.toast("学生身份只能使用查询功能", "warn");
        return;
      }
      if (st.role === C.ROLE_STUDENT && C.isPersonalPage(pageId) && st.selfIdx < 0) {
        App.bindSelf(function () { App.page = pageId; App._scrollTop = true; App.render(); });
        return;
      }
      App.page = pageId;
      App._scrollTop = true;
      App.render();
    },
    setExam(k, silent) {
      if (!(k >= 0 && k < C.MAX_EXAMS)) return;
      const st = App.state;
      if (st.curexam === k) {
        if (!silent) App.toast("当前考试已是：" + st.exams[k].name, "info");
        return;
      }
      st.curexam = k;
      if (!silent) App.toast("当前考试：" + st.exams[k].name, "info");
      App.render();
    },
    openProfile(sid) {
      const st = App.state;
      if (st.role === C.ROLE_STUDENT) { App.nav(4); return; }
      if (C.findStudentById(st, sid) < 0) { App.toast("该学生已不存在", "warn"); return; }
      App.ui.profile = { sid: sid };
      App.page = 4;
      App._scrollTop = true;
      App.render();
    },
    touchRecent(sid) {
      const arr = App.ui.recent || [];
      const next = [sid].concat(arr.filter(function (x) { return x !== sid; })).slice(0, 5);
      App.ui.recent = next;
    },
    quickSearch(q) {
      const st = App.state;
      if (st.role !== C.ROLE_TEACHER) return;
      const key = C.cleanText(q);
      if (!key) { App.toast("请输入学号或姓名", "warn"); return; }
      const idx = C.findStudent(st, key);
      if (idx < 0) { App.toast("未找到「" + key + "」", "err"); return; }
      const stu = st.students[idx];
      App.ui.query = { sid: stu.id };
      App.touchRecent(stu.id);
      App.page = 1;
      App._scrollTop = true;
      App.render();
      App.toast("已定位：" + stu.name + "（" + stu.id + "）", "ok");
    },
    bindSelf(onDone) {
      App.modal(
        '<div class="modal-head"><h3>绑定本人学号</h3></div>' +
        '<p class="muted mb">学生身份查看个人数据前，请输入本人学号（例如 2023010101）。绑定仅在本次会话有效，之后只显示该生信息。</p>' +
        '<div class="field"><label>学号</label><input class="input" id="bind-id" placeholder="输入完整学号，输入 0 取消" autocomplete="off"></div>' +
        '<div class="err-msg" id="bind-err" style="display:none"></div>' +
        '<div class="actions"><button class="btn gray" data-act="cancel">取消</button><button class="btn" data-act="ok">绑定</button></div>',
        function (m, close) {
          const inp = m.querySelector("#bind-id"), err = m.querySelector("#bind-err");
          const fail = function (msg) {
            err.textContent = msg; err.style.display = "block";
            inp.classList.add("err"); inp.focus(); inp.select();
          };
          const tryBind = function () {
            const key = C.cleanText(inp.value);
            if (key === "0") { close(); return; }
            if (key === "") { fail("请输入学号（输入 0 取消）"); return; }
            const idx = C.findStudentById(App.state, key);
            if (idx < 0) { fail("未找到该学号，请重新输入（输入 0 取消）"); return; }
            App.state.selfIdx = idx;
            close();
            App.toast("已绑定：" + App.state.students[idx].name, "ok");
            if (onDone) onDone();
          };
          m.querySelector('[data-act="ok"]').onclick = tryBind;
          m.querySelector('[data-act="cancel"]').onclick = close;
          inp.onkeydown = function (e) { if (e.key === "Enter") tryBind(); };
        });
    },

    /* ---------- 主题 ---------- */
    initTheme() {
      let t = "light";
      try { t = localStorage.getItem(THEME_KEY) || "light"; } catch (e) { /* ignore */ }
      App.theme = t === "dark" ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", App.theme);
    },
    toggleTheme() {
      App.theme = App.theme === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", App.theme);
      try { localStorage.setItem(THEME_KEY, App.theme); } catch (e) { /* ignore */ }
      App.updateThemeBtn();
    },
    updateThemeBtn() {
      const b = document.getElementById("btn-theme");
      if (b) {
        b.textContent = App.theme === "dark" ? "☀️" : "🌙";
        b.title = App.theme === "dark" ? "切换到浅色主题" : "切换到深色主题";
      }
    },

    /* ---------- 渲染 ---------- */
    render(opts) {
      opts = opts || {};
      const st = App.state;
      const root = document.getElementById("app");
      const ae = document.activeElement;
      let focus = null;
      if (opts.focusId) focus = { id: opts.focusId };
      else if (ae && ae.id && root.contains(ae)) {
        focus = { id: ae.id };
        try {
          if (typeof ae.selectionStart === "number") { focus.s = ae.selectionStart; focus.e = ae.selectionEnd; }
        } catch (e) { /* ignore */ }
      }

      if (st.role === C.ROLE_NONE) {
        root.className = "is-role";
        root.innerHTML = App.roleScreen();
        window.scrollTo(0, 0);
        App.mountRoleScreen();
        return;
      }

      const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
      root.className = "";
      root.innerHTML =
        '<aside class="sidebar" id="sidebar">' + App.sidebar() + "</aside>" +
        '<div class="sidebar-scrim" id="sidebar-scrim"></div>' +
        '<div class="main"><header class="topbar" id="topbar">' + App.topbar() + "</header>" +
        '<main class="content" id="content"></main></div>';
      App.mountSidebar();
      App.mountTopbar();

      const content = document.getElementById("content");
      const renderer = App.pages[App.page];
      if (st.role === C.ROLE_STUDENT && C.isPersonalPage(App.page) && st.selfIdx < 0) {
        content.innerHTML = '<div class="card"><div class="empty"><div class="empty-icon">🔐</div>' +
          '<h3>需要先绑定本人学号</h3><p>学生身份查看个人数据前，请先绑定学号，之后只显示该生信息。</p>' +
          '<button class="btn" id="need-bind">绑定本人学号</button></div></div>';
        document.getElementById("need-bind").onclick = function () { App.bindSelf(function () { App.render(); }); };
      } else if (renderer) {
        renderer(content, App);
      } else {
        content.innerHTML = '<div class="card"><div class="empty"><div class="empty-icon">🧭</div><h3>页面不存在</h3><p>请从左侧导航重新选择功能。</p></div></div>';
      }
      App.bindGlobal(content);
      App.renderSidebarFoot();
      App.updateUndoButtons();

      const toTop = opts.scrollTop === true || App._scrollTop === true;
      App._scrollTop = false;
      if (toTop) window.scrollTo(0, 0);
      else window.scrollTo(window.scrollX || 0, scrollY);

      if (focus && focus.id) {
        const el = document.getElementById(focus.id);
        if (el && typeof el.focus === "function") {
          try { el.focus({ preventScroll: true }); } catch (e2) { el.focus(); }
          if (focus.s != null && typeof el.setSelectionRange === "function") {
            try { el.setSelectionRange(focus.s, focus.e); } catch (e3) { /* ignore */ }
          }
        }
      }
    },
    bindGlobal(content) {
      App.$all("[data-go]", content).forEach(function (el) {
        el.onclick = function () { App.nav(+el.dataset.go); };
      });
      App.$all("[data-set-exam]", content).forEach(function (el) {
        el.onclick = function () { App.setExam(+el.dataset.setExam, true); };
      });
      App.$all("[data-profile]", content).forEach(function (el) {
        el.onclick = function (ev) { if (ev) ev.stopPropagation(); App.openProfile(el.dataset.profile); };
      });
      App.$all("[data-back]", content).forEach(function (el) {
        el.onclick = function () { App.ui[el.dataset.back] = null; App.render(); };
      });
      App.$all("[data-print]", content).forEach(function (el) {
        el.onclick = function () { App.print(); };
      });
    },

    roleScreen() {
      const saved = App.loadSaved();
      let hint;
      if (saved) {
        hint = '<span class="dot ok"></span>检测到上次保存：' + App.esc(App.fmtDateTime(saved.savedAt)) +
          "（" + (saved.students ? saved.students.length : 0) + " 人 / " + (saved.courses ? saved.courses.length : 0) +
          " 课 / " + (saved.scores ? saved.scores.length : 0) + " 条）· 进入后自动恢复";
      } else {
        hint = '<span class="dot"></span>尚无本地存档，进入后使用内置 40 人样例数据';
      }
      return '<div class="role-screen"><div class="role-box">' +
        '<div class="role-hero">' +
        '<div class="logo">🎓</div>' +
        "<h1>学生成绩管理系统</h1>" +
        '<div class="ver">大一上学期版 · Web v' + VERSION + " · 本地离线运行 · 零依赖</div>" +
        '<p class="role-lead">三次考试 · 六门课程 · 成绩查询 / 排名 / 预警 / 趋势拟合 / 规则助手，<br>全部在浏览器本地完成。</p>' +
        "</div>" +
        '<div class="role-cards">' +
        '<button class="role-card student" data-role="1">' +
        '<div class="icon">🧑‍🎓</div><h2>学生</h2>' +
        "<p>7 个查询页 · 绑定本人学号后只显示本人数据</p>" +
        '<span class="role-go">进入学生视图 →</span></button>' +
        '<button class="role-card teacher" data-role="2">' +
        '<div class="icon">🧑‍🏫</div><h2>老师</h2>' +
        "<p>全部 14 项功能 · 可录入、管理、保存与导出数据</p>" +
        '<span class="role-go">进入教师视图 →</span></button>' +
        "</div>" +
        '<div class="role-meta"><span>内置样例：40 名学生 · 6 门课程 · 3 场考试 · 720 条成绩</span><span id="saved-hint">' + hint + "</span></div>" +
        '<div class="role-note">身份选择不设密码，仅用于区分页面范围，不是账号级安全认证。<br>数据保存在本浏览器（localStorage）；老师保存时写回，学生退出不会保存。</div>' +
        "</div></div>";
    },
    mountRoleScreen() {
      App.$all(".role-card").forEach(function (el) {
        el.onclick = function () { App.chooseRole(+el.dataset.role); };
      });
    },

    sidebar() {
      const st = App.state;
      const isT = st.role === C.ROLE_TEACHER;
      let html = '<div class="brand">' +
        '<div class="brand-logo">🎓</div>' +
        '<div class="brand-text"><h1>成绩管理系统</h1><div class="sub">大一上 · Web v' + VERSION + "</div></div></div>";
      html += '<div class="role-badge ' + (isT ? "teacher" : "student") + '">' +
        '<div class="role-line">' + (isT ? "🧑‍🏫 老师 · 全部功能" : "🧑‍🎓 学生 · 仅查询") + "</div>";
      if (!isT && st.selfIdx >= 0) {
        html += '<div class="who"><span>本人：' + App.esc(st.students[st.selfIdx].name) + "（" + App.esc(st.students[st.selfIdx].id) + "）</span>" +
          '<button class="link-btn" id="btn-rebind" title="换绑其他学号">换绑</button></div>';
      } else if (!isT) {
        html += '<div class="who"><span>尚未绑定学号</span><button class="link-btn" id="btn-rebind">绑定</button></div>';
      }
      html += "</div>";

      html += '<nav class="nav" aria-label="功能导航">';
      for (let g = 0; g < GROUPS.length; g++) {
        const items = PAGES.filter(function (p) {
          if (p.group !== g) return false;
          if (!isT && STUDENT_PAGES.indexOf(p.id) < 0) return false;
          return true;
        });
        if (!items.length) continue;
        html += '<div class="nav-group"><div class="nav-title">' + GROUPS[g] + "</div>";
        for (const p of items) {
          html += '<button class="nav-item' + (App.page === p.id ? " active" : "") + '" data-page="' + p.id + '" title="' + App.esc(p.desc) + '">' +
            '<span class="num">' + p.id + '</span><span class="nav-ico">' + p.icon + '</span><span class="nav-name">' + App.esc(p.name) + "</span></button>";
        }
        html += "</div>";
      }
      html += "</nav>";

      html += '<div class="sidebar-foot"><div class="save-state" id="save-state"></div>';
      if (isT) {
        html += '<button class="side-btn primary" id="btn-save" title="保存到浏览器本地存储 (Ctrl+S)"><span>💾 保存数据</span><kbd>Ctrl S</kbd></button>' +
          '<button class="side-btn" id="btn-import"><span>📥 导入 CSV / 恢复 JSON</span></button>';
      }
      html += '<button class="side-btn" id="btn-leave"><span>🔄 退出当前身份</span><kbd>15</kbd></button>' +
        '<button class="side-btn danger" id="btn-exit"><span>⏻ 退出系统</span><kbd>0</kbd></button>';
      if (isT) html += '<button class="side-btn ghost-danger" id="btn-reset"><span>♻️ 重置样例数据</span></button>';
      html += '<div class="side-links"><button class="link-btn" id="btn-shortcuts">⌨ 快捷键</button><span>·</span><button class="link-btn" id="btn-about">ℹ 关于</button></div>';
      html += "</div>";
      return html;
    },

    topbar() {
      const st = App.state;
      const isT = st.role === C.ROLE_TEACHER;
      const meta = App.pageMeta(App.page) || { name: "", desc: "", icon: "" };
      let html = '<button class="icon-btn menu-btn" id="menu-btn" title="展开/收起导航" aria-label="展开或收起导航">☰</button>';
      html += '<div class="page-title"><h2><span class="pt-ico">' + meta.icon + "</span>" + App.esc(meta.name) + "</h2>" +
        '<p class="page-desc">' + App.esc(meta.desc) + "</p></div>";
      html += '<div class="topbar-tools">';
      html += '<span class="stats-chip" title="当前数据规模">' + st.students.length + " 人 · " + st.courses.length + " 课 · " + st.scores.length + " 条</span>";
      if (isT) {
        html += '<div class="quick-search"><input class="input" id="quick-search" placeholder="快速查找：学号 / 姓名" title="快速查找学生（按 / 键聚焦）" autocomplete="off" aria-label="快速查找学生">' +
          '<button class="btn sm" id="quick-go">定位</button></div>';
        html += '<div class="undo-group">' +
          '<button class="icon-btn" id="btn-undo" title="撤销 (Ctrl+Z)" aria-label="撤销">↶</button>' +
          '<button class="icon-btn" id="btn-redo" title="重做 (Ctrl+Y)" aria-label="重做">↷</button></div>';
      }
      html += '<div class="exam-switch" role="group" aria-label="切换当前考试">';
      for (let e = 0; e < C.MAX_EXAMS; e++) {
        html += '<button class="exam-btn' + (st.curexam === e ? " active" : "") + '" data-exam="' + e + '" title="' +
          App.esc(st.exams[e].name + " · " + st.exams[e].date) + '">' + App.esc(st.exams[e].name) + "</button>";
      }
      html += "</div>";
      html += '<button class="icon-btn" id="btn-theme" title="切换主题" aria-label="切换主题">' + (App.theme === "dark" ? "☀️" : "🌙") + "</button>";
      html += "</div>";
      return html;
    },

    renderSidebarFoot() {
      const el = document.getElementById("save-state");
      if (!el) return;
      const st = App.state;
      if (st.role !== C.ROLE_TEACHER) {
        el.className = "save-state";
        el.textContent = "学生身份 · 只读不保存";
        return;
      }
      if (st.dirty) {
        el.className = "save-state dirty";
        el.textContent = "● 有未保存的修改";
      } else {
        el.className = "save-state ok";
        el.textContent = "✓ 已保存" + (App.lastSavedAt ? " · " + App.fmtTime(App.lastSavedAt) : "");
      }
    },
    updateUndoButtons() {
      const u = document.getElementById("btn-undo"), r = document.getElementById("btn-redo");
      if (u) {
        const ok = App.canUndo();
        u.disabled = !ok;
        u.classList.toggle("undo-off", !ok);
        u.title = ok ? "撤销：" + App.undoStack[App.undoStack.length - 1].label + " (Ctrl+Z)" : "没有可撤销的操作 (Ctrl+Z)";
      }
      if (r) {
        const ok2 = App.canRedo();
        r.disabled = !ok2;
        r.classList.toggle("undo-off", !ok2);
        r.title = ok2 ? "重做：" + App.redoStack[App.redoStack.length - 1].label + " (Ctrl+Y)" : "没有可重做的操作 (Ctrl+Y)";
      }
    },
    refreshChrome() {
      App.renderSidebarFoot();
      App.updateUndoButtons();
    },

    mountSidebar() {
      App.$all(".nav-item").forEach(function (el) { el.onclick = function () { App.nav(+el.dataset.page); }; });
      const on = function (id, fn) { const el = document.getElementById(id); if (el) el.onclick = fn; };
      on("btn-save", function () { if (App.save()) App.refreshChrome(); });
      on("btn-import", function () { App.importDialog(); });
      on("btn-leave", function () { App.leaveRole(); });
      on("btn-exit", function () { App.exitApp(); });
      on("btn-reset", function () { App.resetData(); });
      on("btn-rebind", function () { App.bindSelf(function () { App.render(); }); });
      on("btn-shortcuts", function () { App.shortcutsDialog(); });
      on("btn-about", function () { App.aboutDialog(); });
    },
    mountTopbar() {
      App.$all(".exam-btn").forEach(function (el) { el.onclick = function () { App.setExam(+el.dataset.exam); }; });
      const on = function (id, fn) { const el = document.getElementById(id); if (el) el.onclick = fn; };
      on("btn-theme", function () { App.toggleTheme(); });
      on("btn-undo", function () { App.undo(); });
      on("btn-redo", function () { App.redo(); });
      on("menu-btn", function () {
        const root = document.getElementById("app");
        root.classList.toggle("sidebar-open");
      });
      const scrim = document.getElementById("sidebar-scrim");
      if (scrim) scrim.onclick = function () { document.getElementById("app").classList.remove("sidebar-open"); };
      const qs = document.getElementById("quick-search");
      if (qs) {
        qs.onkeydown = function (e) { if (e.key === "Enter") App.quickSearch(qs.value); };
      }
      on("quick-go", function () { const q = document.getElementById("quick-search"); if (q) App.quickSearch(q.value); });
    },

    /* ---------- 导入 / 导出 ---------- */
    async readFileText(file, decodeBytes) {
      if (decodeBytes && typeof file.arrayBuffer === "function") {
        const buf = await file.arrayBuffer();
        return C.decodeCsvBytes(buf);
      }
      if (typeof file.text === "function") {
        const t = await file.text();
        return decodeBytes ? C.decodeCsvBytes(t) : t.replace(/^\uFEFF/, "");
      }
      return "";
    },
    importDialog() {
      const fileRow = function (key, label, hint) {
        return '<label class="file-row"><span class="file-info"><b>' + label + '</b><em>' + hint + "</em></span>" +
          '<input type="file" accept=".csv,text/csv" data-t="' + key + '"></label>';
      };
      const html =
        '<div class="modal-head"><h3>📥 导入数据</h3><button class="icon-btn modal-x" data-close title="关闭" aria-label="关闭">✕</button></div>' +
        '<section class="import-section"><h4>① 导入 CSV 表（替换对应表）</h4>' +
        '<p class="muted small">自动识别 UTF-8 与 GBK/ANSI 编码。只勾选要替换的表；校验不通过的表不会改动原数据，完成后给出逐表报告。</p>' +
        '<div class="import-grid">' +
        fileRow("students", "学生表 students.csv", "id,name,sex,major,class,year") +
        fileRow("courses", "课程表 courses.csv", "id,name,credit,teacher") +
        fileRow("scores", "成绩表 scores.csv", "student_id,course_id,exam,score") +
        fileRow("exams", "考试表 exams.csv", "exam,name,date") +
        "</div>" +
        '<div class="err-msg" id="imp-err" style="display:none"></div>' +
        '<div class="actions left"><button class="btn" id="imp-csv-go">开始导入 CSV</button></div></section>' +
        '<section class="import-section"><h4>② 从 JSON 备份恢复</h4>' +
        '<p class="muted small">选择本系统「报表导出」页下载的 JSON 备份，恢复全部学生、课程、考试与成绩。</p>' +
        '<input type="file" id="imp-json" accept=".json,application/json" class="input">' +
        '<div class="actions left"><button class="btn gray" id="imp-json-go">恢复 JSON 备份</button></div></section>' +
        '<div class="actions"><button class="btn gray" data-close>关闭</button></div>';
      App.modal(html, function (m, close) {
        const errEl = m.querySelector("#imp-err");
        m.querySelector("#imp-csv-go").onclick = async function () {
          const btn = this;
          errEl.style.display = "none";
          const files = {};
          try {
            for (const inp of App.$all("input[type=file][data-t]", m)) {
              if (inp.files && inp.files[0]) files[inp.dataset.t] = await App.readFileText(inp.files[0], true);
            }
          } catch (e) {
            errEl.textContent = "读取文件失败：" + e.message; errEl.style.display = "block"; return;
          }
          if (!Object.keys(files).length) {
            errEl.textContent = "请先至少选择一个 CSV 文件（可多选）。"; errEl.style.display = "block"; return;
          }
          btn.disabled = true;
          const st = App.state;
          let built = null;
          App.change("导入 CSV", function () {
            built = C.runImport(st, files);
            return built.applied.length > 0;
          });
          if (built.applied.indexOf("students") >= 0 || built.applied.indexOf("scores") >= 0) {
            st.selfIdx = -1;
            App.ui = {}; App.aiLog = []; App.aiCtx = null;
          }
          close();
          App.showImportReport(built);
          App.render();
        };
        m.querySelector("#imp-json-go").onclick = async function () {
          const f = m.querySelector("#imp-json").files[0];
          if (!f) { errEl.textContent = "请先选择 JSON 备份文件。"; errEl.style.display = "block"; return; }
          let txt = "";
          try { txt = await App.readFileText(f, false); }
          catch (e) { errEl.textContent = "读取文件失败：" + e.message; errEl.style.display = "block"; return; }
          close();
          App.restoreBackupText(txt);
        };
      });
    },
    showImportReport(built) {
      let html = '<div class="modal-head"><h3>导入报告</h3><button class="icon-btn modal-x" data-close title="关闭" aria-label="关闭">✕</button></div>';
      if (!built.applied.length) html += '<div class="alert error">没有应用任何数据表，原数据保持不变。</div>';
      else html += '<div class="alert ok">已应用：' + built.applied.map(function (k) {
        return { students: "学生表", courses: "课程表", exams: "考试表", scores: "成绩表" }[k] || k;
      }).join("、") + "。导入后尚未保存，点左侧「保存数据」写回本地。</div>";
      for (const rep of built.report) {
        const cls = rep.fatal ? "bad" : (rep.skippedCount ? "warn" : "good");
        const ico = rep.fatal ? "✕" : (rep.skippedCount ? "!" : "✓");
        html += '<div class="import-rep ' + cls + '"><div class="rep-head"><span class="rep-ico">' + ico + "</span><b>" + App.esc(rep.label) + "</b>" +
          '<span class="rep-num">读取 ' + rep.read + " 行 · 接受 " + rep.accepted + " 行" + (rep.skippedCount ? " · 跳过 " + rep.skippedCount + " 行" : "") + "</span></div>";
        if (rep.fatal) html += '<div class="rep-fatal">' + App.esc(rep.fatal) + "，已保留原数据。</div>";
        if (rep.skipped.length) {
          html += '<ul class="skip-list">';
          for (const sk of rep.skipped.slice(0, 8)) html += "<li>第 " + sk.line + " 行：" + App.esc(sk.reason) + "</li>";
          if (rep.skippedCount > 8) html += '<li class="muted">… 其余 ' + (rep.skippedCount - 8) + " 行略</li>";
          html += "</ul>";
        }
        html += "</div>";
      }
      if (built.notes && built.notes.length) {
        html += '<div class="alert warn">' + built.notes.map(function (n) { return "▲ " + App.esc(n); }).join("<br>") + "</div>";
      }
      html += '<div class="actions"><button class="btn" data-close>知道了</button></div>';
      App.modal(html, null);
    },
    restoreBackupText(text) {
      const parsed = C.parseBackup(text);
      if (!parsed.ok) { App.toast("备份无法恢复：" + parsed.error, "err"); return; }
      const d = parsed.data;
      App.confirm("恢复 JSON 备份",
        "将用备份替换当前全部数据：<b>" + d.students.length + "</b> 名学生 · <b>" + d.courses.length + "</b> 门课程 · <b>" + d.scores.length + "</b> 条成绩。<br>" +
        "当前数据会保留在撤销记录中，可随时 Ctrl+Z 撤回。" +
        (parsed.notes.length ? "<br><span class='muted small'>" + parsed.notes.map(App.esc).join("；") + "</span>" : ""),
        function () {
          const st = App.state;
          const ok = App.change("恢复 JSON 备份", function () {
            st.students = d.students; st.courses = d.courses; st.exams = d.exams; st.scores = d.scores;
            st.curexam = d.curexam;
          });
          if (ok) { st.selfIdx = -1; App.ui = {}; App.aiLog = []; App.aiCtx = null; }
          App.toast(ok ? "已恢复备份" : "备份内容与当前数据一致", ok ? "ok" : "info");
          App.render();
        }, "恢复", "primary");
    },
    download(filename, text, mime) {
      const m = mime || "text/csv";
      const body = (m === "application/json") ? text : "\uFEFF" + text;
      const blob = new Blob([body], { type: m + ";charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2500);
    },
    print() { window.print(); },

    shortcutsDialog() {
      const rows = [
        ["Ctrl / ⌘ + S", "保存当前数据（老师）"],
        ["Ctrl / ⌘ + Z", "撤销上一步数据修改（对话框外、非输入状态）"],
        ["Ctrl / ⌘ + Y 或 Ctrl + Shift + Z", "重做"],
        ["/", "聚焦顶栏「快速查找学生」（老师）"],
        ["Esc", "关闭当前弹窗"],
        ["点击顶栏三场考试", "切换当前考试，所有页面联动"],
        ["成绩录入中按 Enter", "保存当前课程并跳到下一门"]
      ];
      App.modal('<div class="modal-head"><h3>⌨ 快捷键</h3><button class="icon-btn modal-x" data-close>✕</button></div>' +
        '<div class="table-wrap"><table class="tbl compact"><tbody>' +
        rows.map(function (r) { return '<tr><td><kbd>' + App.esc(r[0]) + "</kbd></td><td>" + App.esc(r[1]) + "</td></tr>"; }).join("") +
        '</tbody></table></div><div class="actions"><button class="btn" data-close>知道了</button></div>', null);
    },
    aboutDialog() {
      App.modal('<div class="modal-head"><h3>ℹ 关于本系统</h3><button class="icon-btn modal-x" data-close>✕</button></div>' +
        '<p class="mb"><b>学生成绩管理系统 · 大一上学期版（Web v' + VERSION + '）</b></p>' +
        '<p class="muted small mb">本页面是 C 语言课程项目 GradeSystemLite v1.1 的本地网页版：同一套数据、同一套算法、同一套业务规则，纯静态、零依赖、可离线双击运行。</p>' +
        '<ul class="about-list">' +
        "<li><b>数据</b>：40 名学生 / 6 门课程 / 3 场考试 / 720 条成绩（含 9 条缺考），保存在浏览器 localStorage；换浏览器或清除站点数据会回到内置样例。</li>" +
        "<li><b>导出</b>：CSV / TXT 带 UTF-8 BOM，可直接用 Excel 打开；下载位置由浏览器决定。</li>" +
        "<li><b>验证</b>：核心逻辑与 C 程序参考输出逐项对照；界面交互由 jsdom 冒烟测试覆盖（可选运行）。</li>" +
        "<li><b>边界</b>：身份选择与学号绑定不设密码，不是账号级安全认证；AI 助手为离线规则版，不调用大模型。</li>" +
        "</ul>" +
        '<div class="actions"><button class="btn" data-close>关闭</button></div>', null);
    },

    /* ---------- 键盘 ---------- */
    _isTyping(el) {
      if (!el) return false;
      const t = el.tagName;
      return t === "INPUT" || t === "TEXTAREA" || t === "SELECT" || el.isContentEditable === true;
    },
    onKeydown(e) {
      if (e.key === "Escape") {
        if (App._modals.length) {
          e.preventDefault();
          App.closeTopModal();
        }
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const st = App.state;
      if (!st) return;
      const typing = App._isTyping(e.target);
      if (mod && (e.key === "s" || e.key === "S")) {
        if (st.role === C.ROLE_TEACHER) {
          e.preventDefault();
          if (!App._modals.length) { if (App.save()) App.refreshChrome(); }
          else App.toast("请先关闭弹窗再保存", "info");
        }
        return;
      }
      if (mod && (e.key === "z" || e.key === "Z") && !e.shiftKey) {
        if (!typing && App.canUndo() && !App._modals.length) { e.preventDefault(); App.undo(); }
        return;
      }
      if ((mod && (e.key === "y" || e.key === "Y")) || (mod && e.shiftKey && (e.key === "z" || e.key === "Z"))) {
        if (!typing && App.canRedo() && !App._modals.length) { e.preventDefault(); App.redo(); }
        return;
      }
      if (e.key === "/" && !typing && !mod && st.role === C.ROLE_TEACHER && !App._modals.length) {
        const el = document.getElementById("quick-search");
        if (el) { e.preventDefault(); el.focus(); }
      }
    },

    /* ---------- 启动 ---------- */
    init() {
      if (App._inited) return;
      App._inited = true;
      App.initTheme();
      const saved = App.loadSaved();
      App.state = C.createState(saved || window.GSL_DATA);
      if (saved) {
        if (typeof saved.curexam === "number" && saved.curexam >= 0 && saved.curexam < C.MAX_EXAMS) App.state.curexam = saved.curexam;
        App.lastSavedAt = saved.savedAt || null;
      }
      App.history = App.loadHistory();
      App.page = 2;
      App.undoStack = []; App.redoStack = []; App._modals = [];
      window.addEventListener("beforeunload", function () {
        if (App.state && App.state.role === C.ROLE_TEACHER && App.state.dirty) App.save(true, "关闭页面前自动保存");
      });
      document.addEventListener("keydown", App.onKeydown);
      App.render();
    }
  };

  window.GSLApp = App;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", App.init);
  else App.init();
})();
