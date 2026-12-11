/* ============================================================
   新大陆云平台接口封装（纯接口库，不含页面 UI 逻辑）
   - 四通道只读：angleX 俯仰角 / angleY 方位角 / light 光照 / lamp 灯光
   - 三通道可下发：angleX / angleY / lamp
   - 接口失败返回 Status=1，由页面决定显示 "--"，不在此处伪造模拟值
   ============================================================ */

const NLE_CONFIG = {
  // 【发布版】指向 Cloudflare Worker 中转地址（换成你自己绑定 Worker 的域名）
  // 本地调试时改回 '/api' 并用 proxy.js 启动即可
  apiBase: 'https://nle.wuyuwsl.asia/api',
  deviceid: '1410274',
  // 账号密码不写在前端，交给 Worker 环境变量 NLE_ACCOUNT / NLE_PASSWORD 注入
  account: '',
  password: ''
};

// 传感器标识（只读，必须与云平台后台完全一致，大小写敏感）
const SENSOR_TAGS = {
  angleX: 'steeringAngleX',
  angleY: 'steeringAngleY',
  light:  'brightness',
  lamp:   'nl_lampstate'
};

// 执行器标识（可下发命令）
const ACTUATOR_TAGS = {
  angleX: 'nl_steeringengineX',
  angleY: 'nl_steeringengineY',
  lamp:   'nl_lamp'
};

class SolarDataAPI {
  constructor() {
    this.apiBase = NLE_CONFIG.apiBase;
    this.deviceid = NLE_CONFIG.deviceid;
    this.account = NLE_CONFIG.account;
    this.password = NLE_CONFIG.password;
    this.token = null;
    this.userInfo = null;
    this._loginPromise = null;
  }

  // ---------- 登录换取 AccessToken（token 内存缓存，并发复用） ----------
  async login() {
    if (this.token) return { Status: 0, ResultObj: { AccessToken: this.token }, Msg: '已有有效Token' };
    if (this._loginPromise) return this._loginPromise;

    this._loginPromise = fetch(`${this.apiBase}/Users/Login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        Account: this.account,
        Password: this.password,
        IsRememberMe: false
      })
    })
      .then(r => r.json())
      .then(res => {
        if (res.Status === 0 && res.ResultObj && res.ResultObj.AccessToken) {
          // 转码处理，规避请求头 ISO-8859-1 字符报错
          const rawToken = String(res.ResultObj.AccessToken).trim();
          this.token = unescape(encodeURIComponent(rawToken));
          this.userInfo = res.ResultObj;
          console.log('[NLE] 登录成功，Token 已获取');
          return { Status: 0, ResultObj: { AccessToken: this.token }, Msg: '登录成功' };
        }
        throw new Error(res.Msg || `登录失败，状态码 ${res.StatusCode}`);
      })
      .catch(err => {
        this._loginPromise = null;
        console.error('[NLE] 登录失败：', err.message);
        return { Status: 1, Msg: err.message };
      });

    return this._loginPromise;
  }

  loadSavedLoginInfo() {
    const token = localStorage.getItem('solarDataToken');
    const userInfoStr = localStorage.getItem('solarDataUserInfo');
    if (token && userInfoStr) {
      this.token = unescape(encodeURIComponent(token));
      try { this.userInfo = JSON.parse(userInfoStr); } catch (e) { this.userInfo = null; }
      return true;
    }
    return false;
  }

  logout() {
    this.token = null;
    this.userInfo = null;
    localStorage.removeItem('solarDataToken');
    localStorage.removeItem('solarDataUserInfo');
  }

  // ---------- 解析 ResultObj.Value（兼容嵌套对象与直接数值/布尔） ----------
  static parseResultObj(resultObj) {
    if (!resultObj) return null;
    const v = resultObj.Value;
    let value = null;
    if (v !== null && v !== undefined && typeof v === 'object') {
      if (v.FloatValue !== undefined) value = Number(v.FloatValue);
      else if (v.IntValue !== undefined) value = Number(v.IntValue);
      else if (v.BoolValue !== undefined) value = !!v.BoolValue;
    } else {
      value = v;
    }
    return { value, unit: resultObj.Unit || '', dataType: resultObj.DataType };
  }

  // ---------- 灯光值归一化：1/true/"1" → true，0/false/"0"/"" → false，无法识别 → null ----------
  static parseLampValue(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'boolean') return v;
    const n = Number(v);
    if (!Number.isNaN(n)) return n !== 0;
    const s = String(v).trim().toLowerCase();
    if (s === 'true' || s === 'on' || s === '1') return true;
    if (s === 'false' || s === 'off' || s === '0' || s === '') return false;
    return null;
  }

  // ---------- 鉴权失败时清空本地 token，触发下次重新登录 ----------
  _resetTokenIfAuthFail(json) {
    const msg = String((json && json.Msg) || '');
    if (/token|登录|授权|未登录|登录已过期|401/i.test(msg)) {
      this.token = null;
      this._loginPromise = null;
    }
  }

  // ---------- 读取单个传感器 ----------
  // key: angleX / angleY / light / lamp
  async getSensorData(key) {
    const tag = SENSOR_TAGS[key];
    if (!tag) return { Status: 1, Msg: `不支持的传感器标识: ${key}`, ResultObj: null };

    const loginRes = await this.login();
    if (loginRes.Status !== 0) {
      return { Status: 1, Msg: loginRes.Msg || '登录失败', ResultObj: null };
    }

    try {
      const res = await fetch(`${this.apiBase}/devices/${this.deviceid}/Sensors/${tag}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json', 'AccessToken': this.token }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      console.log(`[NLE] 传感器 ${tag} 返回：`, json);
      this._resetTokenIfAuthFail(json);

      if (json.Status === 0 && json.ResultObj) {
        return { Status: 0, ResultObj: json.ResultObj, ...SolarDataAPI.parseResultObj(json.ResultObj) };
      }
      return { Status: 1, Msg: json.Msg || '无数据', ResultObj: null };
    } catch (err) {
      console.error(`[NLE] 传感器 ${tag} 请求异常：`, err.message);
      return { Status: 1, Msg: err.message, ResultObj: null };
    }
  }

  // ---------- 批量获取四通道实时数据 ----------
  async getAllSensorData() {
    const keys = Object.keys(SENSOR_TAGS);
    const results = await Promise.all(keys.map(k => this.getSensorData(k)));
    const out = {};
    keys.forEach((k, i) => { out[k] = results[i]; });
    return out;
  }

  // ---------- 下发控制指令 ----------
  // key: angleX / angleY / lamp；value: 角度数值 或 1/0
  async controlDevice(key, value) {
    // 兼容旧调用名
    const alias = { SteeringAngleX: 'angleX', SteeringAngleY: 'angleY', Lamp: 'lamp' };
    const actuatorKey = alias[key] || key;
    const tag = ACTUATOR_TAGS[actuatorKey];
    if (!tag) return { success: false, Msg: `未找到 ${key} 对应的执行器标识` };

    const loginRes = await this.login();
    if (loginRes.Status !== 0) return { success: false, Msg: '登录失败，无法下发指令' };

    try {
      // 纯数字字符串转成数值下发，避免被当成字符串类型导致设备端解析异常
      let payload = value;
      if (typeof payload === 'string' && payload.trim() !== '' && !Number.isNaN(Number(payload))) {
        payload = Number(payload);
      }
      const res = await fetch(
        `${this.apiBase}/Cmds?deviceId=${this.deviceid}&apiTag=${tag}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'AccessToken': this.token },
          body: JSON.stringify(payload)
        }
      );
      const json = await res.json();
      console.log(`[NLE] 指令 ${tag} 返回：`, json);
      this._resetTokenIfAuthFail(json);
      if (json.Status === 0) return { success: true, data: json.ResultObj };
      return { success: false, Msg: json.Msg || `命令失败，状态码 ${json.StatusCode}` };
    } catch (err) {
      console.error('[NLE] 指令下发异常：', err.message);
      return { success: false, Msg: err.message };
    }
  }

  // ---------- 历史数据 ----------
  async getSensorHistoryData(key, startTime, endTime) {
    const tag = SENSOR_TAGS[key];
    if (!tag) return null;

    const loginRes = await this.login();
    if (loginRes.Status !== 0) return null;

    try {
      const res = await fetch(
        `${this.apiBase}/devices/${this.deviceid}/Sensors/${tag}/data?StartTime=${startTime}&EndTime=${endTime}`,
        { headers: { 'Content-Type': 'application/json', 'AccessToken': this.token } }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.error('[NLE] 历史数据异常：', err.message);
      return null;
    }
  }
}

// ---------- 全局单例 ----------
window.solarAPI = new SolarDataAPI();

// ---------- 兼容 common.js 的 PV.API 调用层 ----------
// common.js refreshCloud() 通过 PV.API.readAll() 拉取云端四通道覆盖 state.data
if (typeof PV !== 'undefined') {
  PV.API = {
    async readAll() {
      const d = await window.solarAPI.getAllSensorData();
      const out = {};
      ['angleX', 'angleY', 'light', 'lamp'].forEach(k => {
        const r = d[k];
        if (r && r.Status === 0 && r.ResultObj) {
          out[k] = { value: r.value, unit: r.unit, dataType: r.dataType };
        } else {
          out[k] = null;
        }
      });
      return out;
    },
    async sendCommand(key, value) {
      return window.solarAPI.controlDevice(key, value);
    },
    async readHistory() { return null; }
  };
}
