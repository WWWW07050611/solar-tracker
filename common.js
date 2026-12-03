/* ============================================================
   光伏监测系统 · 公共逻辑
   - 模拟数据引擎（2 秒刷新，随机游走）
   - 两级告警（黄色警告 / 红色严重）+ 弹窗 + 日志
   - 登录态（管理员 root/root123，游客只读）
   - 设备在线 / 离线标识
   ============================================================ */

const PV = (() => {
  // ---------- 常量 ----------
  const REFRESH_MS = 2000;
  const MAX_LOGS = 60;

  // 阈值配置：invert = true 表示数值越低越危险（如电池电量）
  const THRESHOLDS = {
    panelTemp:  { label: '板体温度', unit: '℃',   yellow: 55, red: 70,  invert: false },
    temp:       { label: '环境温度', unit: '℃',   yellow: 38, red: 45,  invert: false },
    humidity:   { label: '环境湿度', unit: '%',    yellow: 85, red: 95,  invert: false },
    windSpeed:  { label: '风速',     unit: 'm/s', yellow: 8,  red: 12,  invert: false },
    battery:    { label: '电池电量', unit: '%',    yellow: 30, red: 15,  invert: true  }
  };

  const COMPASS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];

  // ---------- 状态 ----------
  const state = {
    role: localStorage.getItem('pv_role') || null, // 'admin' | 'guest'
    online: true,
    data: {
      light: 680,        // 光照强度 W/m²
      temp: 26.5,        // 环境温度 ℃
      humidity: 58,      // 环境湿度 %
      windSpeed: 3.2,    // 风速 m/s
      windDir: 135,      // 风向 °
      voltage: 36.8,     // 光伏电压 V
      current: 4.2,      // 光伏电流 A
      power: 154.6,      // 实时功率 W
      energy: 12.86,     // 累计发电量 kWh
      battery: 76,       // 电池电量 %
      panelTemp: 34.2,   // 板体温度 ℃
      angleX: 30,        // 俯仰角（X 轴）°
      angleY: 0,         // 方位角（Y 轴）°
      lamp: false        // 灯光开关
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
  function walk(current, min, max, step) {
    return clamp(current + rand(-step, step), min, max);
  }

  function nextData() {
    const d = state.data;
    // 光照强度以云平台为准：已接入云端后不再随机游走，避免覆盖真实值
    if (!cloudConnected) d.light = walk(d.light, 0, 1000, 60);
    d.temp = walk(d.temp, 16, 42, 0.8);
    d.humidity = walk(d.humidity, 28, 96, 2.5);
    d.windSpeed = walk(d.windSpeed, 0, 14, 0.7);
    d.windDir = (d.windDir + rand(-18, 18) + 360) % 360;
    d.voltage = walk(d.voltage, 28, 42, 0.6);
    d.current = walk(d.current, 0, 6, 0.3);
    d.power = d.voltage * d.current;
    d.panelTemp = walk(d.panelTemp, 20, 68, 1.0);

    // 发电强时电池缓慢充电，发电弱时缓慢掉电
    const charge = d.power > 120 ? 0.15 : -0.1;
    d.battery = clamp(d.battery + charge, 10, 100);
    d.energy += d.power / 1000 * (REFRESH_MS / 3600000);
  }

  // ---------- 在线 / 离线模拟 ----------
  function refreshOnline() {
    // 约 6% 概率在本次采样掉线
    const nextOnline = Math.random() > 0.06;
    if (nextOnline !== state.online) {
      state.online = nextOnline;
      addLog(nextOnline ? 'green' : 'yellow',
        nextOnline ? '设备已重新上线，数据恢复采集。' : '设备离线，数据暂停更新。');
    }
    updateStatusUI();
  }

  function updateStatusUI() {
    document.querySelectorAll('.device-status, .dash-status').forEach(el => {
      el.classList.toggle('online', state.online);
      const text = el.querySelector('.status-text');
      if (text) text.textContent = state.online ? '设备在线' : '设备离线';
    });
  }

  // ---------- 云端四通道刷新（接口失败保留当前/模拟值） ----------
  let cloudConnected = false;
  async function refreshCloud() {
    if (!PV.API) return;
    try {
      const data = await PV.API.readAll();
      const d = state.data;
      if (data.light && data.light.value !== null && data.light.value !== undefined) d.light = Number(data.light.value);
      if (data.angleX && data.angleX.value !== null && data.angleX.value !== undefined) d.angleX = Number(data.angleX.value);
      if (data.angleY && data.angleY.value !== null && data.angleY.value !== undefined) d.angleY = Number(data.angleY.value);
      if (data.lamp && data.lamp.value !== null && data.lamp.value !== undefined) {
        const lv = SolarDataAPI.parseLampValue(data.lamp.value);
        if (lv !== null) d.lamp = lv;
      }
      cloudConnected = true;
    } catch (e) { /* 保留上一次数值 */ }
  }

  // ---------- 采样主循环 ----------
  function tick() {
    refreshOnline();
    if (state.online) {
      const prev = { ...state.data };
      nextData();
      evaluateAlerts(prev);
    }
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
    const map = {
      light:      { value: d.light.toFixed(0),  unit: 'W/m²' },
      temp:       { value: d.temp.toFixed(1),    unit: '℃'   },
      humidity:   { value: d.humidity.toFixed(0),unit: '%'    },
      windSpeed:  { value: d.windSpeed.toFixed(1),unit: 'm/s' },
      windDir:    { value: compassDir(d.windDir), unit: ''    },
      voltage:    { value: d.voltage.toFixed(1),   unit: 'V'    },
      current:    { value: d.current.toFixed(1), unit: 'A'    },
      power:      { value: d.power.toFixed(1),   unit: 'W'    },
      energy:     { value: d.energy.toFixed(2),  unit: 'kWh'  },
      battery:    { value: d.battery.toFixed(0), unit: '%'    },
      panelTemp:  { value: d.panelTemp.toFixed(1),unit: '℃'   },
      angleX:     { value: d.angleX.toFixed(0),  unit: '°'    },
      angleY:     { value: d.angleY.toFixed(0),  unit: '°'    },
      lamp:       { value: d.lamp ? '开启' : '关闭', unit: '' }
    };

    Object.keys(map).forEach(key => {
      const card = document.querySelector(`[data-metric="${key}"]`);
      if (!card) return;
      const v = card.querySelector('.card-value');
      if (v) v.innerHTML = `${map[key].value}<span class="unit">${map[key].unit}</span>`;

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
