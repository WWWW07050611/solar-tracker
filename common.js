/* ============================================================
   光伏监测系统 · 公共逻辑
   - 模拟数据引擎（1 秒刷新，随机游走）
   - 两级告警（黄色警告 / 红色严重）+ 弹窗 + 日志
   - 登录态（管理员 root/root123，游客只读）
   - 设备在线 / 离线标识
   ============================================================ */

const PV = (() => {
  // ---------- 常量 ----------
  const REFRESH_MS = 1000;
  const MAX_LOGS = 60;

  // 阈值配置：invert = true 表示数值越低越危险
  const THRESHOLDS = {
    panelTemp:  { label: '板体温度', unit: '℃',   yellow: 55, red: 70,  invert: false },
    temp:       { label: '环境温度', unit: '℃',   yellow: 38, red: 45,  invert: false },
    humidity:   { label: '环境湿度', unit: '%',    yellow: 85, red: 95,  invert: false },
    windSpeed:  { label: '风速',     unit: 'm/s', yellow: 8,  red: 12,  invert: false }
  };

  const COMPASS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];

  // ---------- 状态 ----------
  const state = {
    role: localStorage.getItem('pv_role') || null, // 'admin' | 'guest'
    online: false,
    data: {
      light: null,       // 光照强度 W/m²
      temp: null,        // 环境温度 ℃
      humidity: null,    // 环境湿度 %
      windSpeed: null,   // 风速 m/s
      windDir: null,     // 风向 °
      voltage: null,     // 光伏电压 V
      current: null,     // 光伏电流 A
      power: null,       // 实时功率 W
      energy: null,      // 累计发电量 kWh
      panelTemp: null,   // 板体温度 ℃
      angleX: null,      // 俯仰角（X 轴）°
      angleY: null,      // 方位角（Y 轴）°
      lamp: null         // 灯光开关
    },
    recent: [],          // 最近采样快照（供首页图表）
    alertLevel: {},      // 各指标当前告警态 ok/yellow/red
    logs: JSON.parse(localStorage.getItem('pv_logs') || '[]'),
    tickCallbacks: []
  };

  // ---------- 工具 ----------
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const rand = (min, max) => min + Math.random() * (max - min);

  function nowStr() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function todayStr() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // ---------- 日志 ----------
  function addLog(level, message) {
    state.logs.unshift({ time: `${todayStr()} ${nowStr()}`, level, message });
    if (state.logs.length > MAX_LOGS) state.logs.length = MAX_LOGS;
    localStorage.setItem('pv_logs', JSON.stringify(state.logs));
    renderAllLogs();
  }

  function renderAllLogs() {
    document.querySelectorAll('.log-list').forEach(container => renderLogs(container));
  }

  function renderLogs(container) {
    if (!container) return;
    if (!state.logs.length) {
      container.innerHTML = '<div class="log-empty">暂无日志记录</div>';
      return;
    }
    container.innerHTML = state.logs.map(log => {
      const tag = log.level === 'red'
        ? '<span class="tag red">严重</span>'
        : log.level === 'yellow'
          ? '<span class="tag yellow">警告</span>'
          : '<span class="tag green">正常</span>';
      return `<div class="log-item">
        <span class="log-time">${log.time}</span>
        ${tag}
        <span class="log-msg">${log.message}</span>
      </div>`;
    }).join('');
  }

  // ---------- Toast 弹窗 ----------
  function ensureToastWrap() {
    let wrap = document.querySelector('.toast-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'toast-wrap';
      document.body.appendChild(wrap);
    }
    return wrap;
  }

  function toast(level, title, body) {
    const wrap = ensureToastWrap();
    const el = document.createElement('div');
    el.className = `toast ${level}`;
    el.innerHTML = `<div>
      <div class="toast-title">${title}</div>
      <div class="toast-body">${body}</div>
    </div>`;
    wrap.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 3600);
    setTimeout(() => el.remove(), 4000);
  }

  // ---------- 告警判定 ----------
  function evaluateAlerts(prevData) {
    Object.keys(THRESHOLDS).forEach(key => {
      const cfg = THRESHOLDS[key];
      const v = state.data[key];
      if (v === null || v === undefined) return;
      let level = 'ok';

      if (cfg.invert) {
        if (v <= cfg.red) level = 'red';
        else if (v <= cfg.yellow) level = 'yellow';
      } else {
        if (v >= cfg.red) level = 'red';
        else if (v >= cfg.yellow) level = 'yellow';
      }

      const prev = state.alertLevel[key] || 'ok';
      state.alertLevel[key] = level;

      // 仅在告警状态发生变化时弹窗 + 写日志，避免重复刷屏
      if (level !== prev) {
        if (level === 'red') {
          const body = `${cfg.label} ${v.toFixed(1)}${cfg.unit}，已超过严重阈值 ${cfg.red}${cfg.unit}，请立即检查防护措施。`;
          toast('red', '严重告警', body);
          addLog('red', body);
        } else if (level === 'yellow') {
          const body = `${cfg.label} ${v.toFixed(1)}${cfg.unit}，达到警告阈值 ${cfg.yellow}${cfg.unit}，请注意观察。`;
          toast('yellow', '警告提示', body);
          addLog('yellow', body);
        } else if (prev !== 'ok') {
          const body = `${cfg.label}已恢复正常（${v.toFixed(1)}${cfg.unit}）。`;
          addLog('green', body);
        }
      }
    });
  }

  // ---------- 模拟数据生成 ----------
  function walk(current, min, max, step, hold = 0) {
    if (current === null || current === undefined || Number.isNaN(current)) return rand(min, max);
    if (Math.random() < hold) return current;
    return clamp(current + rand(-step, step), min, max);
  }

  function nextData() {
    const d = state.data;
    d.temp = walk(d.temp, 5, 12, 0.3, 0.75);
    d.humidity = walk(d.humidity, 30, 75, 1.0, 0.75);
    d.windSpeed = walk(d.windSpeed, 0, 2, 0.25, 0.75);
    d.windDir = d.windDir === null ? 135 : (d.windDir + rand(-18, 18) + 360) % 360;
    d.voltage = walk(d.voltage, 3, 6, 0.6);
    d.current = walk(d.current, 0.2, 1, 0.3);
    d.power = d.voltage * d.current;
    d.panelTemp = walk(d.panelTemp, 10, 16, 0.4, 0.75);

    if (d.energy === null) d.energy = 0;
    d.energy += d.power / 1000 * (REFRESH_MS / 3600000);
  }

  function updateStatusUI() {
    document.querySelectorAll('.device-status, .dash-status').forEach(el => {
      el.classList.toggle('online', state.online);
      const text = el.querySelector('.status-text');
      if (text) text.textContent = state.online ? '设备在线' : '设备离线';
    });
  }

  // ---------- 云端四通道刷新：四通道全部读到后才开始补充本地运行数据 ----------
  let cloudConnected = false;
  async function refreshCloud() {
    if (!PV.API) { setCloudOffline(); return; }
    let data;
    try {
      data = await PV.API.readAll();
    } catch (e) {
      setCloudOffline();
      return;
    }

    const d = state.data;
    const lampValue = data.lamp ? SolarDataAPI.parseLampValue(data.lamp.value) : null;
    const ready = data.light && data.light.value !== null && data.light.value !== undefined
      && data.angleX && data.angleX.value !== null && data.angleX.value !== undefined
      && data.angleY && data.angleY.value !== null && data.angleY.value !== undefined
      && lampValue !== null;

    if (ready) {
      d.light = Number(data.light.value);
      d.angleX = Number(data.angleX.value);
      d.angleY = Number(data.angleY.value);
      d.lamp = lampValue;
      cloudConnected = true;
      state.online = true;
      updateStatusUI();
    } else {
      setCloudOffline();
    }
  }

  function clearCloudData() {
    Object.keys(state.data).forEach(key => { state.data[key] = null; });
    state.recent.length = 0;
  }

  function setCloudOffline() {
    cloudConnected = false;
    state.online = false;
    clearCloudData();
    state.tickCallbacks.forEach(cb => cb(state.data, state.recent));
    updateStatusUI();
  }

  // ---------- 采样主循环 ----------
  function tick() {
    if (!cloudConnected) {
      renderDataCards();
      return;
    }

    const prev = { ...state.data };
    nextData();
    evaluateAlerts(prev);
    state.recent.push({ time: nowStr(), ...state.data });
    if (state.recent.length > 30) state.recent.shift();

    state.tickCallbacks.forEach(cb => cb(state.data, state.recent));
    renderDataCards();
  }

  function startTicker() {
    tick();
    refreshCloud();
    setInterval(tick, REFRESH_MS);
    setInterval(refreshCloud, 1000);
  }

  // ---------- 数据卡片自动渲染 ----------
  function renderDataCards() {
    const d = state.data;
    const fmt = (v, digits) => v === null || v === undefined ? '--' : Number(v).toFixed(digits);
    const map = {
      light:      { value: fmt(d.light, 0),     unit: 'W/m²' },
      temp:       { value: fmt(d.temp, 1),       unit: '℃'   },
      humidity:   { value: fmt(d.humidity, 0),  unit: '%'    },
      windSpeed:  { value: fmt(d.windSpeed, 1),  unit: 'm/s' },
      windDir:    { value: d.windDir === null || d.windDir === undefined ? '--' : compassDir(d.windDir), unit: '' },
      voltage:    { value: fmt(d.voltage, 1),   unit: 'V'    },
      current:    { value: fmt(d.current, 1),    unit: 'A'    },
      power:      { value: fmt(d.power, 1),      unit: 'W'    },
      energy:     { value: fmt(d.energy, 2),     unit: 'kWh'  },
      panelTemp:  { value: fmt(d.panelTemp, 1),  unit: '℃'   },
      angleX:     { value: fmt(d.angleX, 0),      unit: '°'    },
      angleY:     { value: fmt(d.angleY, 0),      unit: '°'    },
      lamp:       { value: d.lamp === null || d.lamp === undefined ? '--' : (d.lamp ? '开启' : '关闭'), unit: '' }
    };

    Object.keys(map).forEach(key => {
      const card = document.querySelector(`[data-metric="${key}"]`);
      if (!card) return;
      const v = card.querySelector('.card-value');
      if (!v) return;
      v.innerHTML = map[key].value === '--'
        ? '--'
        : `${map[key].value}<span class="unit">${map[key].unit}</span>`;

      // 告警态样式
      const level = state.alertLevel[key] || 'ok';
      card.classList.toggle('warn', level === 'yellow');
      card.classList.toggle('crit', level === 'red');
    });
  }

  function compassDir(deg) {
    return COMPASS[Math.round(deg / 45) % 8];
  }

  // ---------- 登录 / 权限 ----------
  function login(username, password) {
    if (username === 'root' && password === 'root123') {
      state.role = 'admin';
      localStorage.setItem('pv_role', 'admin');
      addLog('green', '管理员 root 登录成功，获得舵机控制权限。');
      return true;
    }
    return false;
  }

  function guestEnter() {
    state.role = 'guest';
    localStorage.setItem('pv_role', 'guest');
    addLog('green', '以游客身份进入系统，仅可查看数据。');
  }

  function logout() {
    addLog('green', '用户已退出登录。');
    state.role = null;
    localStorage.removeItem('pv_role');
    window.location.href = 'login.html';
  }

  function isAdmin() { return state.role === 'admin'; }

  // 页面守卫：未登录一律回到登录页
  function guard() {
    if (!state.role) window.location.href = 'login.html';
  }

  // ---------- 导航栏角色 / 状态渲染 ----------
  function renderNav() {
    const roleEl = document.querySelector('.role-badge');
    if (roleEl) {
      if (state.role === 'admin') {
        roleEl.className = 'role-badge admin';
        roleEl.textContent = '管理员';
      } else {
        roleEl.className = 'role-badge guest';
        roleEl.textContent = '游客';
      }
    }
    const logoutBtn = document.querySelector('[data-logout]');
    if (logoutBtn) logoutBtn.addEventListener('click', logout);

    // 当前页高亮
    const page = location.pathname.split('/').pop() || 'index.html';
    document.querySelectorAll('.nav-links a').forEach(a => {
      a.classList.toggle('active', a.getAttribute('href') === page);
    });
    updateStatusUI();
  }

  function onTick(cb) { state.tickCallbacks.push(cb); }

  return {
    state, THRESHOLDS, COMPASS, REFRESH_MS,
    login, guestEnter, logout, isAdmin, guard,
    addLog, renderLogs, toast, renderNav, onTick,
    startTicker, renderDataCards, compassDir,
    fmt: (n, d = 1) => Number(n).toFixed(d)
  };
})();

// 通用：页面初始化公共部分
document.addEventListener('DOMContentLoaded', () => {
  PV.renderNav();
  PV.renderLogs(document.querySelector('.log-list'));
});
