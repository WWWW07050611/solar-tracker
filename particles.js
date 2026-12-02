/* ============================================================
   科技风动态粒子背景
   - 自动注入全屏 canvas（id=particleCanvas）
   - 漂浮粒子 + 邻近粒子连线，鼠标靠近有吸引/高亮
   - 引入方式：<script src="particles.js"></script>
   ============================================================ */
(function () {
  var canvas = document.getElementById('particleCanvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'particleCanvas';
    document.body.appendChild(canvas);
  }
  var ctx = canvas.getContext('2d');

  var W = 0, H = 0, particles = [];
  var mouse = { x: null, y: null, r: 140 };

  // 密度按面积自适应，屏太大时封顶
  function count() {
    var n = Math.floor((W * H) / 14000);
    return Math.max(30, Math.min(90, n));
  }

  function resize() {
    W = canvas.width = window.innerWidth;
    H = canvas.height = window.innerHeight;
    init();
  }

  function init() {
    particles = [];
    var n = count();
    for (var i = 0; i < n; i++) {
      particles.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        r: Math.random() * 1.8 + 0.8,
        a: Math.random() * 0.5 + 0.3
      });
    }
  }

  function step() {
    ctx.clearRect(0, 0, W, H);

    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];

      // 鼠标轻微吸引
      if (mouse.x !== null) {
        var dx = mouse.x - p.x, dy = mouse.y - p.y;
        var d = Math.sqrt(dx * dx + dy * dy);
        if (d < mouse.r && d > 0.1) {
          p.vx += (dx / d) * 0.015;
          p.vy += (dy / d) * 0.015;
        }
      }

      p.x += p.vx;
      p.y += p.vy;

      // 限速，避免越漂越快
      var sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      if (sp > 0.6) { p.vx = p.vx / sp * 0.6; p.vy = p.vy / sp * 0.6; }

      // 边界回绕
      if (p.x < 0) p.x = W; else if (p.x > W) p.x = 0;
      if (p.y < 0) p.y = H; else if (p.y > H) p.y = 0;

      // 粒子光点
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(34, 211, 238,' + p.a + ')';
      ctx.shadowColor = 'rgba(34, 211, 238, 0.8)';
      ctx.shadowBlur = 6;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // 邻近连线
    for (var a = 0; a < particles.length; a++) {
      for (var b = a + 1; b < particles.length; b++) {
        var pa = particles[a], pb = particles[b];
        var ddx = pa.x - pb.x, ddy = pa.y - pb.y;
        var dist = Math.sqrt(ddx * ddx + ddy * ddy);
        if (dist < 120) {
          var op = (1 - dist / 120) * 0.18;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.strokeStyle = 'rgba(34, 211, 238,' + op + ')';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }

    requestAnimationFrame(step);
  }

  window.addEventListener('resize', resize);
  window.addEventListener('mousemove', function (e) { mouse.x = e.clientX; mouse.y = e.clientY; });
  window.addEventListener('mouseleave', function () { mouse.x = null; mouse.y = null; });

  resize();
  step();
})();
