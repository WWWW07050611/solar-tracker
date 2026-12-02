/* ============================================================
   光伏监测系统 · 图表（Chart.js）
   - 首页：温湿度折线、实时功率柱状、电池电量柱状
   - 历史页：小时 / 天 / 周三档切换
   ============================================================ */

const PVCharts = (() => {
  const instances = {};

  const COLOR = {
    primary: '#0F766E',
    blue: '#0284C7',
    amber: '#D97706',
    gray: '#94A3B8',
    grid: '#E3E9EE',
    text: '#5A6B7B'
  };

  // 确定性伪随机（同一档位每次生成的曲线稳定）
  function seededRandom(seed) {
    let s = seed;
    return () => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
  }

  function baseOptions(extra) {
    return Object.assign({
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      plugins: {
        legend: { labels: { color: COLOR.text, boxWidth: 12, font: { size: 12 } } },
        tooltip: { backgroundColor: '#1B2733', padding: 10, titleFont: { size: 12 } }
      },
      scales: {
        x: { grid: { color: COLOR.grid }, ticks: { color: COLOR.text, font: { size: 11 } } },
        y: { grid: { color: COLOR.grid }, ticks: { color: COLOR.text, font: { size: 11 } } }
      }
    }, extra || {});
  }

  // ---------- 首页：温湿度折线 ----------
  function initClimateLine() {
    const ctx = document.getElementById('climateLine');
    if (!ctx || instances.climate) return;

    instances.climate = new Chart(ctx, {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          {
            label: '环境温度 ℃',
            data: [],
            borderColor: COLOR.amber,
            backgroundColor: 'rgba(217, 119, 6, 0.12)',
            yAxisID: 'y',
            tension: 0.35,
            borderWidth: 2,
            pointRadius: 2
          },
          {
            label: '环境湿度 %',
            data: [],
            borderColor: COLOR.blue,
            backgroundColor: 'rgba(2, 132, 199, 0.10)',
            yAxisID: 'y1',
            tension: 0.35,
            borderWidth: 2,
            pointRadius: 2
          }
        ]
      },
      options: baseOptions({
        scales: {
          x: { grid: { color: COLOR.grid }, ticks: { color: COLOR.text, font: { size: 11 } } },
          y: { position: 'left', title: { display: true, text: '℃', color: COLOR.text }, grid: { color: COLOR.grid } },
          y1: { position: 'right', title: { display: true, text: '%', color: COLOR.text }, grid: { drawOnChartArea: false } }
        }
      })
    });
  }

  // ---------- 首页：柱状图通用 ----------
  function initBarChart(id, label, color, unit) {
    const ctx = document.getElementById(id);
    if (!ctx || instances[id]) return;
    instances[id] = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: [],
        datasets: [{
          label, data: [],
          backgroundColor: color,
          borderRadius: 5,
          maxBarThickness: 22
        }]
      },
      options: baseOptions({
        scales: {
          x: { grid: { display: false }, ticks: { color: COLOR.text, font: { size: 11 } } },
          y: { beginAtZero: true, title: { display: true, text: unit, color: COLOR.text }, grid: { color: COLOR.grid } }
        }
      })
    });
  }

  // 首页数据随采样刷新
  function updateHome(recent) {
    const labels = recent.map(r => r.time);

    if (instances.climate) {
      instances.climate.data.labels = labels;
      instances.climate.data.datasets[0].data = recent.map(r => Number(r.temp.toFixed(1)));
      instances.climate.data.datasets[1].data = recent.map(r => Number(r.humidity.toFixed(0)));
      instances.climate.update('none');
    }

    if (instances.powerBar) {
      instances.powerBar.data.labels = labels;
      instances.powerBar.data.datasets[0].data = recent.map(r => Number(r.power.toFixed(1)));
      instances.powerBar.update('none');
    }

    if (instances.batteryBar) {
      instances.batteryBar.data.labels = labels;
      instances.batteryBar.data.datasets[0].data = recent.map(r => Number(r.battery.toFixed(0)));
      instances.batteryBar.update('none');
    }
  }

  function initHome() {
    initClimateLine();
    initBarChart('powerBar', '实时功率 W', COLOR.primary, 'W');
    initBarChart('batteryBar', '电池电量 %', COLOR.blue, '%');
    PV.onTick((_data, recent) => updateHome(recent));
  }

  // ---------- 历史数据 ----------
  const RANGE_CONF = {
    hour: { points: 24, seed: 11, label: '小时' },
    day:  { points: 7,  seed: 23, label: '天' },
    week: { points: 8,  seed: 37, label: '周' }
  };

  function genSeries(range) {
    const conf = RANGE_CONF[range];
    const rand = seededRandom(conf.seed);
    const labels = [];
    const temp = [], humidity = [], power = [], energy = [], battery = [];

    for (let i = 0; i < conf.points; i++) {
      if (range === 'hour') labels.push(`${String(i).padStart(2, '0')}:00`);
      else if (range === 'day') labels.push(`周${'一二三四五六日'[i]}`);
      else labels.push(`第${i + 1}周`);

      temp.push(Number((22 + rand() * 14).toFixed(1)));
      humidity.push(Math.round(45 + rand() * 35));
      power.push(Math.round(80 + rand() * 180));
      energy.push(Number((4 + rand() * 9).toFixed(2)));
      battery.push(Math.round(55 + rand() * 40));
    }
    return { labels, temp, humidity, power, energy, battery };
  }

  function initHistory(range) {
    const lineCtx = document.getElementById('historyLine');
    const barCtx = document.getElementById('historyBar');
    if (!lineCtx || !barCtx) return;

    const s = genSeries(range);

    if (instances.historyLine) instances.historyLine.destroy();
    if (instances.historyBar) instances.historyBar.destroy();

    instances.historyLine = new Chart(lineCtx, {
      type: 'line',
      data: {
        labels: s.labels,
        datasets: [
          { label: '温度 ℃', data: s.temp, borderColor: COLOR.amber, tension: 0.35, borderWidth: 2, pointRadius: 2 },
          { label: '湿度 %', data: s.humidity, borderColor: COLOR.blue, tension: 0.35, borderWidth: 2, pointRadius: 2 },
          { label: '功率 W', data: s.power, borderColor: COLOR.primary, tension: 0.35, borderWidth: 2, pointRadius: 2 }
        ]
      },
      options: baseOptions()
    });

    instances.historyBar = new Chart(barCtx, {
      type: 'bar',
      data: {
        labels: s.labels,
        datasets: [
          { label: '发电量 kWh', data: s.energy, backgroundColor: COLOR.primary, borderRadius: 5, maxBarThickness: 20 },
          { label: '电池电量 %', data: s.battery, backgroundColor: COLOR.blue, borderRadius: 5, maxBarThickness: 20 }
        ]
      },
      options: baseOptions({
        scales: {
          x: { grid: { display: false }, ticks: { color: COLOR.text, font: { size: 11 } } },
          y: { beginAtZero: true, grid: { color: COLOR.grid }, ticks: { color: COLOR.text, font: { size: 11 } } }
        }
      })
    });
  }

  function bindHistoryTabs() {
    const btns = document.querySelectorAll('[data-range]');
    btns.forEach(btn => {
      btn.addEventListener('click', () => {
        btns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        initHistory(btn.dataset.range);
      });
    });
  }

  return { initHome, initHistory, bindHistoryTabs };
})();

document.addEventListener('DOMContentLoaded', () => {
  if (document.getElementById('climateLine')) PVCharts.initHome();
  if (document.getElementById('historyLine')) {
    PVCharts.initHistory('hour');
    PVCharts.bindHistoryTabs();
  }
});
