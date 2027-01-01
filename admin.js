(() => {
  const $ = (id) => document.getElementById(id);
  const panels = ["loadingPanel", "signInPanel", "deniedPanel", "dashboard"];

  let data = null;
  let sortKey = "created_at";
  let sortDir = "desc";

  const EASE = "cubic-bezier(0.22, 0.8, 0.2, 1)";
  const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function show(id) {
    const changed = $(id).hidden;
    panels.forEach((panel) => { $(panel).hidden = panel !== id; });
    // The dashboard has its own entrance (playEntrance).
    if (changed && id !== "dashboard" && !calm()) {
      $(id).animate(
        [{ opacity: 0, transform: "translateY(18px)" }, { opacity: 1, transform: "none" }],
        { duration: 620, easing: EASE },
      );
    }
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  const pad = (n) => String(n).padStart(2, "0");

  function formatDate(value, withTime = true) {
    if (!value) return "—";
    const date = new Date(value);
    const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    return withTime ? `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}` : day;
  }

  function relative(value) {
    if (!value) return "";
    const days = Math.floor((Date.now() - new Date(value).getTime()) / 86400000);
    if (days <= 0) return "今天";
    if (days === 1) return "昨天";
    return `${days} 天前`;
  }

  const number = (value) => Number(value || 0).toLocaleString("zh-CN");

  // WeRead covers come in sizes by prefix; ask for the large one.
  function sharpCover(url) {
    const value = String(url || "");
    if (!/^https?:\/\/[^/]*(weread\.qq\.com|myqcloud\.com)\//.test(value)) return value;
    return value.replace(/\/(s|t[0-8])_([^/]+)$/, "/t9_$2").replace(/^http:/, "https:");
  }

  // Accounts made with a username are stored as u<base32>@users.reading-room.invalid
  // (see app.js); show the username instead.
  const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
  function usernameFromEmail(email) {
    const match = /^u([a-z2-7]+)@users\.reading-room\.invalid$/i.exec(String(email || ""));
    if (!match) return "";
    let bits = 0;
    let value = 0;
    const bytes = [];
    for (const char of match[1].toLowerCase()) {
      value = (value << 5) | BASE32.indexOf(char);
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    try { return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes)); } catch { return ""; }
  }
  const userLabel = (u) => usernameFromEmail(u.email) || u.email || "";

  const TOKEN_KEY = "brooke-bookshelf:admin-token";

  function readToken() {
    try { return window.localStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
  }

  function writeToken(token) {
    try {
      if (token) window.localStorage.setItem(TOKEN_KEY, token);
      else window.localStorage.removeItem(TOKEN_KEY);
    } catch {}
  }

  function functionsUrl() {
    const url = String(window.BROOKE_SUPABASE_URL || "").replace(/\/+$/, "");
    return url ? `${url}/functions/v1/admin-passcode?forceFunctionRegion=ap-northeast-2` : "";
  }

  async function callAdmin(payload) {
    const response = await fetch(functionsUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: String(window.BROOKE_SUPABASE_ANON_KEY || "") },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(body.error || `admin-passcode ${response.status}`), { code: body.error });
    return body;
  }

  function setGreeting() {
    const now = new Date();
    const hour = now.getHours();
    $("greeting").textContent = `${hour < 11 ? "早上好" : hour < 18 ? "下午好" : "晚上好"}`;
    $("today").textContent = now.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" });
  }

  function showDashboard(overview) {
    const opening = $("dashboard").hidden;
    data = overview;
    $("headerActions").hidden = false;
    $("signedInAs").textContent = "管理员";
    show("dashboard");
    if (opening) counted.clear();
    render();
    renderTraffic();
    if (opening) playEntrance();
    syncNav();
  }

  // ---- Motion ----

  let syncNav = () => {};
  let revealObserver = null;

  // Each block rises in as it scrolls into view, a beat after the one before.
  function playEntrance() {
    revealObserver?.disconnect();
    const blocks = [...document.querySelectorAll("#dashboard .kpi, #dashboard .card")];
    blocks.forEach((el) => el.classList.remove("reveal", "is-in"));
    if (calm() || !("IntersectionObserver" in window)) return;
    blocks.forEach((el) => el.classList.add("reveal"));
    revealObserver = new IntersectionObserver((entries) => {
      entries.filter((entry) => entry.isIntersecting).forEach((entry, i) => {
        const el = entry.target;
        revealObserver.unobserve(el);
        el.style.setProperty("--d", `${Math.min(i, 8) * 70}ms`);
        el.classList.add("is-in");
        setTimeout(() => el.classList.remove("reveal", "is-in"), 2800);
      });
    });
    blocks.forEach((el) => revealObserver.observe(el));
  }

  // Big numbers roll from the last value shown (0 at first) to the new one.
  const counted = new Map();
  function countUp(el, key, value, format) {
    const from = counted.get(key) || 0;
    counted.set(key, value);
    if (from === value || calm() || document.hidden) return;
    const digits = Number.isInteger(value) ? 1 : 10;
    const started = performance.now();
    const step = (now) => {
      if (!el.isConnected) return;
      const p = Math.min(1, Math.max(0, now - started) / 1100);
      const eased = 1 - (1 - p) ** 4;
      el.textContent = format(p === 1 ? value : Math.round((from + (value - from) * eased) * digits) / digits);
      if (p < 1) requestAnimationFrame(step);
    };
    el.textContent = format(from);
    requestAnimationFrame(step);
  }

  // Redraws the table rows and slides each one from its old place to its new.
  function glideRows(body, draw) {
    if (calm() || document.hidden) { draw(); return; }
    const rows = () => [...body.querySelectorAll("tr[data-user]")].slice(0, 40);
    const before = new Map(rows().map((tr) => [tr.dataset.user, tr.getBoundingClientRect().top]));
    draw();
    if (!before.size) return;
    const moves = rows().map((tr) => [tr, before.get(tr.dataset.user), tr.getBoundingClientRect().top]);
    moves.forEach(([tr, from, to]) => {
      if (from === undefined) tr.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360, easing: "ease" });
      else if (Math.abs(from - to) > 1) {
        tr.animate([{ transform: `translateY(${from - to}px)` }, { transform: "none" }], { duration: 560, easing: EASE });
      }
    });
  }

  async function load() {
    const token = readToken();
    if (!token) {
      $("headerActions").hidden = true;
      show("signInPanel");
      $("signInPasscode").focus();
      return;
    }
    // Refreshing keeps the numbers on screen and rolls them to the new ones.
    const refreshing = Boolean(data) && !$("dashboard").hidden;
    if (refreshing) $("refreshButton").disabled = true;
    else show("loadingPanel");
    try {
      const result = await callAdmin({ token });
      if (readToken() !== token) return; // signed out meanwhile
      showDashboard(result.data);
    } catch (error) {
      if (readToken() !== token) return;
      if (error.code === "signed_out") {
        writeToken("");
        return load();
      }
      if (refreshing) {
        $("generatedAt").textContent = `刷新失败，显示的还是之前的数据：${error.message}`;
        window.alert("刷新失败，请稍后再试。");
        return;
      }
      $("deniedText").textContent = `加载失败：${error.message}`;
      show("deniedPanel");
    } finally {
      $("refreshButton").disabled = false;
    }
  }

  // ---- Rendering ----

  function render() {
    const t = data.totals || {};
    const conversion = t.visitors_30d ? Math.round((t.new_30d / t.visitors_30d) * 1000) / 10 : null;
    const kpis = [
      ["visit", "今日访客", t.visitors_today, `${number(t.visits_today)} 次访问`],
      ["week", "近 7 天访客", t.visitors_7d, `${number(t.visits_7d)} 次访问`],
      ["users", "注册用户", t.users, `近 7 天新增 ${number(t.new_7d)}`],
      ["rate", "注册转化率", conversion === null ? "—" : `${conversion}%`, "30 天新注册 ÷ 访客"],
    ];
    $("overview").innerHTML = kpis.map(([icon, label, value, note]) => `
      <div class="kpi kpi-${icon}">
        <span class="kpi-icon" aria-hidden="true">${ICONS[icon]}</span>
        <div>
          <small>${label}</small>
          <strong>${typeof value === "number" ? number(value) : escapeHtml(value)}</strong>
          <em>${escapeHtml(note)}</em>
        </div>
      </div>`).join("");
    $("overview").querySelectorAll("strong").forEach((el, i) => {
      const [key, , value] = kpis[i];
      if (key !== "rate") countUp(el, key, Number(value || 0), number);
      else if (conversion !== null) countUp(el, key, conversion, (v) => `${v}%`);
    });

    renderTraffic();
    renderUsage();
    renderUsers();
    renderRank("searchList", (data.top_searches || []).map((row) => [row.query, `${row.times} 次`]), "还没有搜索记录");
    renderRank("referrerList", (data.referrers || []).map((row) => [row.source, `${row.visits} 次`]), "还没有访问记录");
    renderBooks();
    $("generatedAt").textContent = `数据时间：${formatDate(data.generated_at)}${t.first_visit ? ` · 访问统计从 ${formatDate(t.first_visit, false)} 开始` : ""}`;
  }

  const ICONS = {
    visit: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
    week: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    users: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.9.8 3.1 2.5 3.5 5.2"/></svg>',
    rate: '<svg viewBox="0 0 24 24"><path d="M4 19 10 12l4 4 6-8"/><path d="M15 8h5v5"/></svg>',
  };

  function renderTraffic() {
    const days = data.daily || [];
    const max = Math.max(1, ...days.map((d) => Math.max(d.visitors, d.signups)));
    // Draw at the card's real pixel size so labels stay readable, and fill
    // the card's height (it stretches to match the usage card beside it).
    const box = $("trafficChart");
    box.innerHTML = "";
    const width = Math.max(300, Math.round(box.clientWidth || 720));
    const card = box.parentElement.getBoundingClientRect();
    const total = days.reduce((sum, d) => sum + d.visitors, 0);
    const room = Math.round(card.bottom - box.getBoundingClientRect().top - 22 - (total ? 0 : 28));
    const height = window.matchMedia("(max-width: 1180px)").matches ? 240 : Math.max(220, Math.min(420, room));
    const top = 16;
    const bottom = 28;
    const left = 26; // room for the axis numbers
    const slot = (width - left) / Math.max(days.length, 1);
    const barWidth = Math.max(4, Math.min(12, slot * 0.34));
    const y = (value) => height - bottom - ((height - top - bottom) * value) / max;
    const bars = days.map((d, i) => {
      const x = left + i * slot + (slot - barWidth) / 2;
      const barTop = y(d.visitors);
      return `<rect class="bar-visitors${i === days.length - 1 ? " is-today" : ""}" style="--i:${i}" x="${x.toFixed(1)}" y="${barTop.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(0, height - bottom - barTop).toFixed(1)}" rx="${(barWidth / 2).toFixed(1)}"><title>${d.day}：访客 ${d.visitors}，访问 ${d.visits}，注册 ${d.signups}</title></rect>`;
    }).join("");
    // Join neighbouring days only where someone signed up, so the line
    // doesn't run along the baseline and hide the bars.
    const cx = (i) => (left + i * slot + slot / 2).toFixed(1);
    const segments = days.slice(1).map((d, i) => (d.signups || days[i].signups
      ? `M${cx(i)},${y(days[i].signups).toFixed(1)}L${cx(i + 1)},${y(d.signups).toFixed(1)}`
      : "")).join("");
    const dots = days.map((d, i) => (d.signups
      ? `<circle class="dot-signups" cx="${(left + i * slot + slot / 2).toFixed(1)}" cy="${y(d.signups).toFixed(1)}" r="4"><title>${d.day}：注册 ${d.signups}</title></circle>`
      : "")).join("");
    const step = width < 520 ? 7 : 5;
    const labels = days.map((d, i) => ((i % step === 0 && days.length - 1 - i >= step / 2) || i === days.length - 1
      ? `<text x="${(left + i * slot + slot / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle">${d.day.slice(5).replace("-", "/")}</text>`
      : "")).join("");
    const grid = [...new Set([0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f)))].filter(Boolean).map((value) => {
      return `<line x1="0" x2="${width}" y1="${y(value).toFixed(1)}" y2="${y(value).toFixed(1)}"/><text class="axis" x="0" y="${(y(value) - 4).toFixed(1)}">${value}</text>`;
    }).join("");
    $("trafficChart").innerHTML = total || days.some((d) => d.signups)
      ? `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="最近 30 天每天的访客和注册">
          <g class="grid">${grid}</g>
          ${bars}
          <path class="line-signups" d="${segments}" />
          ${dots}
          <g class="labels">${labels}</g>
        </svg>${total ? "" : '<p class="chart-note">访问统计刚开启，之后有人打开网站就会出现柱子。</p>'}`
      : `<p class="empty">访问统计刚刚开启，还没有数据。网站有人访问后这里就会出现。</p>`;
  }

  function renderUsage() {
    const t = data.totals || {};
    const share = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
    const rows = [
      ["近 7 天活跃用户", t.active_7d, share(t.active_7d, t.users)],
      ["近 30 天活跃用户", t.active_30d, share(t.active_30d, t.users)],
      ["房间里有书的用户", t.users_with_books, share(t.users_with_books, t.users)],
      ["连接了微信读书", t.weread_connected, share(t.weread_connected, t.users)],
    ];
    $("usageList").innerHTML = rows.map(([label, value, percent], i) => `
      <li>
        <div class="usage-row"><span>${label}</span><b>${number(value)}</b></div>
        <div class="meter"><i style="width:${percent}%;--i:${i}"></i></div>
        <small>占注册用户 ${percent}%</small>
      </li>`).join("") + `
      <li class="usage-pair">
        <div><small>书架上的书</small><b>${number(t.books)}</b></div>
        <div><small>近 7 天搜索</small><b>${number(t.searches_7d)}</b></div>
      </li>`;
  }

  function filteredUsers() {
    const q = $("userFilter").value.trim().toLowerCase();
    const users = (data?.users || []).filter((u) => !q
      || userLabel(u).toLowerCase().includes(q)
      || String(u.room_name || "").toLowerCase().includes(q));
    const dir = sortDir === "asc" ? 1 : -1;
    return users.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "number" || typeof av === "boolean") return (Number(av) - Number(bv)) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
  }

  function renderUsers() {
    const users = filteredUsers();
    $("userCount").textContent = `${users.length} / ${(data.users || []).length}`;
    document.querySelectorAll("#userTable th[data-sort]").forEach((th) => {
      th.tabIndex = 0;
      if (th.dataset.sort === sortKey) th.setAttribute("aria-sort", sortDir === "asc" ? "ascending" : "descending");
      else th.removeAttribute("aria-sort");
    });
    const body = $("userTable").querySelector("tbody");
    if (!users.length) {
      body.innerHTML = `<tr><td colspan="6" class="empty">${(data.users || []).length ? "没有匹配的用户" : "还没有用户注册"}</td></tr>`;
      return;
    }
    glideRows(body, () => { body.innerHTML = users.map((u) => `
      <tr data-user="${escapeHtml(u.id)}">
        <td><div class="person">
          <span class="avatar is-${clothFor(u.id)}" aria-hidden="true">${escapeHtml(Array.from(userLabel(u) || "?")[0].toUpperCase())}</span>
          <span class="who"><b>${escapeHtml(userLabel(u))}</b><small>${usernameFromEmail(u.email) ? "用户名账号" : "邮箱账号"}</small></span>
        </div></td>
        <td title="${escapeHtml(u.created_at)}">${formatDate(u.created_at, false)}</td>
        <td title="${escapeHtml(u.last_sign_in_at)}">${u.last_sign_in_at ? relative(u.last_sign_in_at) : "—"}</td>
        <td class="num">${u.books}</td>
        <td>${u.weread_connected ? '<span class="pill pill-on">已连接</span>' : '<span class="pill">未连接</span>'}</td>
        <td class="num"><button type="button" class="row-action" data-reset-user="${escapeHtml(u.id)}" data-reset-name="${escapeHtml(userLabel(u))}">重置密码</button></td>
      </tr>`).join(""); });
  }

  // The same person keeps the same book colour however the table is sorted.
  function clothFor(id) {
    return Array.from(String(id)).reduce((sum, c) => sum + c.charCodeAt(0), 0) % 4;
  }

  function renderRank(id, rows, emptyText) {
    const max = Math.max(1, ...rows.map(([, value]) => parseInt(value, 10) || 0));
    $(id).innerHTML = rows.length
      ? rows.map(([label, value], i) => `
        <li>
          <span class="rank-label">${escapeHtml(label)}</span>
          <span class="rank-value">${escapeHtml(value)}</span>
          <i style="width:${((parseInt(value, 10) || 0) / max) * 100}%;--i:${i}"></i>
        </li>`).join("")
      : `<li class="empty">${emptyText}</li>`;
  }

  function renderBooks() {
    const books = data.top_books || [];
    $("bookList").innerHTML = books.length
      ? books.map((b, i) => `
        <li style="--i:${i}">
          <span class="cover">${b.cover ? `<img src="${escapeHtml(sharpCover(b.cover))}" alt="" loading="lazy" />` : `<span>${escapeHtml(String(b.title).slice(0, 2))}</span>`}</span>
          <b>${escapeHtml(b.title)}</b>
          <small>${escapeHtml(b.author || "")}</small>
          <em>${b.savers} 人收藏</em>
        </li>`).join("")
      : '<li class="empty">还没有人收藏书</li>';
  }

  // ---- CSV ----

  function downloadCsv(filename, header, rows) {
    const cell = (v) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  // ---- Sign-in ----

  let passcodeSlots = null;
  let signingIn = false;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function signIn(passcode) {
    if (signingIn) return;
    signingIn = true;
    const input = $("signInPasscode");
    input.readOnly = true;
    $("signInNote").textContent = "正在验证…";
    let result = null;
    try {
      result = await callAdmin({ passcode });
    } catch (error) {
      passcodeSlots.setStatus("error");
      $("signInNote").textContent = error.code === "wrong_passcode"
        ? "密码不对。"
        : error.code === "locked"
          ? "错误次数太多，请一小时后再试。"
          : `登录失败：${error.message}`;
      // Let the shake play, then empty the slots for another try.
      await wait(700);
      if (passcodeSlots.status === "error") {
        passcodeSlots.clear();
        passcodeSlots.focus();
      }
      input.readOnly = false;
      signingIn = false;
      return;
    }
    writeToken(result.token);
    $("signInNote").textContent = "";
    passcodeSlots.setStatus("success");
    await wait(500);
    passcodeSlots.clear();
    passcodeSlots.setStatus("idle");
    input.readOnly = false;
    signingIn = false;
    showDashboard(result.data);
  }

  // ---- Events ----

  function bindEvents() {
    passcodeSlots = window.CodeSlots($("signInPasscode"), {
      length: Number(window.BROOKE_ADMIN_PASSCODE_LENGTH) || 6,
      onChange: () => {
        passcodeSlots.setStatus("idle");
        $("signInNote").textContent = "";
      },
      onComplete: signIn,
      // Page palette: linen slots, pine cloth with cream digits once accepted.
      accentColor: "#2f4a3a",
      inkColor: "#151515",
      slotColor: "#e6ddd0",
      digitColor: "#f8f0e5",
      dangerColor: "#b8402f",
      slotSize: 44,
      gap: 8,
      radius: 8,
      bounce: 0.2,
      settle: 0.3,
      rise: 8,
      cascade: 20,
    });

    $("signInForm").addEventListener("submit", (event) => {
      event.preventDefault();
      if (passcodeSlots.value.length === Number(window.BROOKE_ADMIN_PASSCODE_LENGTH || 6)) signIn(passcodeSlots.value);
    });

    $("refreshButton").addEventListener("click", load);
    $("signOutButton").addEventListener("click", () => { writeToken(""); load(); });
    $("userFilter").addEventListener("input", renderUsers);

    // 重置密码: the user tells you they forgot; you set a new 6-digit one
    // and pass it on to them.
    $("userTable").addEventListener("click", async (event) => {
      const button = event.target instanceof Element ? event.target.closest("[data-reset-user]") : null;
      if (!button) return;
      const name = button.dataset.resetName || "这个用户";
      const password = window.prompt(`给「${name}」设一个新的 6 位数字密码：`, "");
      if (password === null) return;
      if (!/^\d{6}$/.test(password.trim())) {
        window.alert("新密码要 6 位数字。");
        return;
      }
      button.disabled = true;
      try {
        await callAdmin({ token: readToken(), resetPassword: { userId: button.dataset.resetUser, password: password.trim() } });
        window.alert(`「${name}」的密码已改成 ${password.trim()}，请转告对方。`);
      } catch (error) {
        console.error(error);
        window.alert(error.code === "signed_out" ? "后台登录已过期，请重新登录。" : "重置失败，请稍后再试。");
      } finally {
        button.disabled = false;
      }
    });

    document.querySelectorAll("#userTable th[data-sort]").forEach((th) => {
      const sort = () => {
        const key = th.dataset.sort;
        if (sortKey === key) sortDir = sortDir === "asc" ? "desc" : "asc";
        else { sortKey = key; sortDir = key === "email" ? "asc" : "desc"; }
        renderUsers();
      };
      th.addEventListener("click", sort);
      th.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sort(); } });
    });

    $("exportUsers").addEventListener("click", () => downloadCsv(
      `reading-room-users-${formatDate(new Date(), false)}.csv`,
      ["email", "confirmed", "room_name", "created_at", "last_sign_in_at", "books", "from_weread", "weread_connected"],
      filteredUsers().map((u) => [userLabel(u), u.confirmed, u.room_name, u.created_at, u.last_sign_in_at, u.books, u.from_weread, u.weread_connected]),
    ));

    $("exportBooks").addEventListener("click", () => downloadCsv(
      `reading-room-top-books-${formatDate(new Date(), false)}.csv`,
      ["title", "author", "savers"],
      (data?.top_books || []).map((b) => [b.title, b.author, b.savers]),
    ));

    // Highlight the sidebar link for the section in view.
    const links = [...document.querySelectorAll(".nav a")];
    const sections = ["overview", "traffic", "users", "content"];
    // The right-hand pane scrolls on wide screens, the page on phones.
    const main = document.querySelector(".main");
    const thumb = document.querySelector(".nav-thumb");
    const moveThumb = () => {
      const link = links.find((a) => a.classList.contains("is-active"));
      thumb.style.width = `${link.offsetWidth}px`;
      thumb.style.height = `${link.offsetHeight}px`;
      thumb.style.transform = `translate(${link.offsetLeft}px, ${link.offsetTop}px)`;
    };
    const highlight = () => {
      let current = sections[0];
      const paneScrolls = main.scrollHeight > main.clientHeight + 1 && getComputedStyle(main).overflowY !== "visible";
      const atBottom = paneScrolls
        ? main.scrollTop + main.clientHeight >= main.scrollHeight - 4
        : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const top = paneScrolls ? main.getBoundingClientRect().top : 0;
      const line = top + (paneScrolls ? main.clientHeight : window.innerHeight) * 0.35;
      sections.forEach((id) => { if ($(id).getBoundingClientRect().top < line) current = id; });
      if ((paneScrolls ? main.scrollTop : window.scrollY) < 40) current = sections[0];
      if (atBottom) current = sections[sections.length - 1];
      if ($("dashboard").hidden) current = sections[0];
      links.forEach((link) => link.classList.toggle("is-active", link.getAttribute("href") === `#${current}`));
      moveThumb();
    };
    syncNav = highlight;
    window.addEventListener("scroll", highlight, { passive: true });
    main.addEventListener("scroll", highlight, { passive: true });
    window.addEventListener("resize", highlight);
    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { if (data && !$("dashboard").hidden) renderTraffic(); }, 150);
    });
    highlight();
    // First placement is instant; after that the pill glides.
    requestAnimationFrame(() => thumb.classList.add("is-ready"));
  }

  // Adds the arrows, text wrapper and fill circle the flow-button CSS animates.
  function decorateFlowButtons() {
    const arrow = (side) => `<svg class="flow-arrow flow-arrow-${side}" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>`;
    document.querySelectorAll(".flow-button").forEach((button) => {
      if (button.querySelector(".flow-text")) return;
      const label = button.textContent.trim();
      button.innerHTML = `${arrow("in")}<span class="flow-text">${escapeHtml(label)}</span><span class="flow-circle" aria-hidden="true"></span>${arrow("out")}`;
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    decorateFlowButtons();
    setGreeting();
    if (!functionsUrl()) {
      $("deniedText").textContent = "没有找到 Supabase 配置（config.js）。";
      show("deniedPanel");
      return;
    }
    bindEvents();
    load();
  });
})();
