/* ============================================================
   光伏电厂全景 · 3D 场景（Three.js r128）
   - 20 × 15 共 300 块实例化光伏板，点击拾取 + 镜头跟随放大
   - 在线板双轴平滑追光（独立细微误差），离线板固定，夜间复位
   - 每板独立混凝土基础、金属底板与四螺栓
   - 戈壁地形：起伏地面、远山、岩石、仙人掌、风滚草
   - 六种天气：太阳 / 不规则云层 / 暴雨 / 大风 / 沙尘黄墙
   - 昼夜切换、俯瞰轨道 / 第一人称漫游
   ============================================================ */

(function () {
  PV.guard();

  // ---------- 阵列常量 ----------
  const COLS = 20, ROWS = 15, TOTAL = COLS * ROWS;
  const PANEL_W = 2.2, PANEL_D = 1.4;
  const GAP_X = 0.7, GAP_Z = 1.0;
  const SPACING_X = PANEL_W + GAP_X;
  const SPACING_Z = PANEL_D + GAP_Z;
  const ELEVATION = THREE.MathUtils.degToRad(25);

  // ---------- 工具 ----------
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const rand = (min, max) => min + Math.random() * (max - min);

  // ---------- 地形噪声（值噪声） ----------
  function hash(x, z) {
    const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return s - Math.floor(s);
  }
  function smoothNoise(x, z) {
    const xi = Math.floor(x), zi = Math.floor(z);
    const xf = x - xi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
    const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  // 阵列中心区域压平，外围戈壁起伏加大
  function terrainHeight(x, z) {
    const n = smoothNoise(x * 0.05, z * 0.05) * 0.7 + smoothNoise(x * 0.16, z * 0.16) * 0.3;
    const dist = Math.max(Math.abs(x) / 23, Math.abs(z) / 17);
    const flat = clamp(dist, 0, 1);
    return (n - 0.5) * 2.4 * (0.22 + 0.78 * flat);
  }

  // ---------- 场景 / 相机 / 渲染器 ----------
  const stage = document.getElementById('farmStage');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xBFD9E8);
  scene.fog = new THREE.Fog(0xBFD9E8, 30, 100);

  const camera = new THREE.PerspectiveCamera(
    50, window.innerWidth / window.innerHeight, 0.1, 300
  );
  camera.position.set(0, 18, 28);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.appendChild(renderer.domElement);

  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.minDistance = 3;
  controls.maxDistance = 60;

  // ---------- 光照 ----------
  const hemi = new THREE.HemisphereLight(0xFFFFFF, 0xB9CDD6, 0.75);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xFFFFFF, 1.0);
  sun.position.set(12, 18, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30;
  sun.shadow.camera.bottom = -30;
  scene.add(sun);

  const fill = new THREE.DirectionalLight(0xDCEAF2, 0.3);
  fill.position.set(-8, 6, -10);
  scene.add(fill);

  // ---------- 戈壁地形 ----------
  const groundGeo = new THREE.PlaneGeometry(170, 170, 90, 90);
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;
  for (let i = 0; i < gPos.count; i++) {
    const x = gPos.getX(i), z = gPos.getZ(i);
    gPos.setY(i, terrainHeight(x, z));
  }
  groundGeo.computeVertexNormals();
  const ground = new THREE.Mesh(
    groundGeo,
    new THREE.MeshStandardMaterial({ color: 0xB8A888, roughness: 0.95, metalness: 0 })
  );
  ground.receiveShadow = true;
  scene.add(ground);

  // 阵列后方（北侧）连绵高原断崖台地（整体抬升的整片台地，非零散山丘）
  const plateauGeo = new THREE.PlaneGeometry(180, 60, 100, 20);
  plateauGeo.rotateX(-Math.PI / 2);
  const pPos = plateauGeo.attributes.position;
  for (let i = 0; i < pPos.count; i++) {
    const x = pPos.getX(i), z = pPos.getZ(i);
    let h = 0;
    if (z < 0) {
      const slope = (-z) / 16;
      h = Math.min(slope * 13, 13)
        + Math.sin(x * 0.045) * 2.0
        + Math.sin(x * 0.11) * 1.0;
    }
    pPos.setY(i, h);
  }
  plateauGeo.computeVertexNormals();
  const plateau = new THREE.Mesh(
    plateauGeo,
    new THREE.MeshStandardMaterial({ color: 0xA8895F, roughness: 0.95, metalness: 0 })
  );
  plateau.position.z = -24;
  plateau.receiveShadow = true;
  scene.add(plateau);

  // ---------- 岩石（实例化） ----------
  const ROCK_COUNT = 120;
  const rockMesh = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(0.35, 0),
    new THREE.MeshStandardMaterial({ color: 0x8D8272, roughness: 0.9 }),
    ROCK_COUNT
  );
  const dummy = new THREE.Object3D();
  let placed = 0;
  while (placed < ROCK_COUNT) {
    const x = rand(-60, 60), z = rand(-60, 60);
    if (Math.abs(x) < 23 && Math.abs(z) < 17) continue; // 避开阵列
    dummy.position.set(x, terrainHeight(x, z) + 0.1, z);
    dummy.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
    dummy.scale.setScalar(rand(0.4, 1.4));
    dummy.updateMatrix();
    rockMesh.setMatrixAt(placed, dummy.matrix);
    placed++;
  }
  scene.add(rockMesh);

  // ---------- 仙人掌（实例化：主干 + 侧臂） ----------
  const CACTUS_COUNT = 50;
  const cactusBody = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.13, 0.16, 1.0, 8),
    new THREE.MeshStandardMaterial({ color: 0x4A7C59, roughness: 0.8 }),
    CACTUS_COUNT
  );
  const cactusArm = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.07, 0.07, 0.4, 6),
    new THREE.MeshStandardMaterial({ color: 0x4A7C59, roughness: 0.8 }),
    CACTUS_COUNT
  );
  placed = 0;
  while (placed < CACTUS_COUNT) {
    const x = rand(-55, 55), z = rand(-55, 55);
    if (Math.abs(x) < 23 && Math.abs(z) < 17) continue;
    const y = terrainHeight(x, z);
    const s = rand(0.7, 1.3);
    dummy.position.set(x, y + 0.5 * s, z);
    dummy.rotation.set(0, rand(0, Math.PI), 0);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    cactusBody.setMatrixAt(placed, dummy.matrix);

    const side = placed % 2 ? 1 : -1;
    dummy.position.set(x + side * 0.22 * s, y + 0.62 * s, z);
    dummy.rotation.set(0, 0, side * Math.PI / 2.4);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    cactusArm.setMatrixAt(placed, dummy.matrix);
    placed++;
  }
  scene.add(cactusBody, cactusArm);

  // ---------- 电池片纹理（Canvas 生成 6×10 栅格 + 主栅线/细栅线/边框） ----------
  function makeCellTexture() {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 320;
    const g = c.getContext('2d');
    g.fillStyle = '#0E2238';
    g.fillRect(0, 0, 512, 320);

    const cols = 6, rows = 10;
    const gap = 3;
    const cw = (512 - gap * (cols + 1)) / cols;
    const ch = (320 - gap * (rows + 1)) / rows;

    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = gap + i * (cw + gap);
        const y = gap + j * (ch + gap);

        // 电池片底色（纵向微渐变）
        const grad = g.createLinearGradient(x, y, x, y + ch);
        grad.addColorStop(0, '#245A8C');
        grad.addColorStop(1, '#173E66');
        g.fillStyle = grad;
        g.fillRect(x, y, cw, ch);

        // 主栅线（银白竖线）
        g.fillStyle = '#C8D2DA';
        g.fillRect(x + cw / 2 - 1.2, y, 2.4, ch);

        // 细栅线（横向细手指线）
        g.fillStyle = 'rgba(200,210,218,0.55)';
        for (let f = 1; f < 4; f++) {
          g.fillRect(x, y + (f * ch) / 4, cw, 0.8);
        }

        // 片间暗缝
        g.strokeStyle = '#0E2238';
        g.lineWidth = 1;
        g.strokeRect(x, y, cw, ch);
      }
    }

    // 金属外边框
    g.strokeStyle = '#3A4A56';
    g.lineWidth = 10;
    g.strokeRect(5, 5, 502, 310);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  // ---------- 实例化部件 ----------
  const postGeo = new THREE.CylinderGeometry(0.05, 0.06, 0.68, 10);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x8CA0AF, metalness: 0.6, roughness: 0.4 });
  const postMesh = new THREE.InstancedMesh(postGeo, postMat, TOTAL);

  // 独立底座：混凝土基础 + 金属底板 + 四颗锚固螺栓 + 顶部回转支承。
  const foundationMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.62, 0.14, 0.62),
    new THREE.MeshStandardMaterial({ color: 0x9A968D, roughness: 0.95, metalness: 0 }),
    TOTAL
  );
  const flangeMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.38, 0.045, 0.38),
    new THREE.MeshStandardMaterial({ color: 0x4B5964, metalness: 0.65, roughness: 0.38 }),
    TOTAL
  );
  const boltMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.025, 0.025, 0.04, 8),
    new THREE.MeshStandardMaterial({ color: 0xC2CBD1, metalness: 0.85, roughness: 0.25 }),
    TOTAL * 4
  );
  const bearingMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.09, 0.08, 0.035, 16),
    new THREE.MeshStandardMaterial({ color: 0x566976, metalness: 0.7, roughness: 0.35 }),
    TOTAL
  );

  // 随板面同步转动的背板托盘，面积加大并压在板背下方，遮住轴套与柱顶。
  const trayMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.95, 0.045, 0.62),
    new THREE.MeshStandardMaterial({ color: 0x3E4C57, metalness: 0.6, roughness: 0.42 }),
    TOTAL
  );
  // 随板背转动的轴套，包住固定柱顶，避免固定支承从偏转后的板下沿露出。
  const hubMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.09, 0.075, 0.13, 12),
    new THREE.MeshStandardMaterial({ color: 0x46555F, metalness: 0.65, roughness: 0.4 }),
    TOTAL
  );

  const frameGeo = new THREE.BoxGeometry(PANEL_W, 0.07, PANEL_D);
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2B3A46, metalness: 0.4, roughness: 0.5, side: THREE.DoubleSide });
  const frameMesh = new THREE.InstancedMesh(frameGeo, frameMat, TOTAL);

  const cellGeo = new THREE.PlaneGeometry(PANEL_W - 0.12, PANEL_D - 0.12);
  cellGeo.rotateX(-Math.PI / 2);
  const cellMat = new THREE.MeshStandardMaterial({ map: makeCellTexture(), roughness: 0.3, metalness: 0.2, side: THREE.DoubleSide });
  const cellMesh = new THREE.InstancedMesh(cellGeo, cellMat, TOTAL);

  const railGeo = new THREE.BoxGeometry(PANEL_W * 0.6, 0.06, 0.1);
  const railMat = new THREE.MeshStandardMaterial({ color: 0x5A6B7B, metalness: 0.5, roughness: 0.5 });
  const railMesh = new THREE.InstancedMesh(railGeo, railMat, TOTAL);

  // 隐形拾取盒（透明不渲染，扩大命中面积）
  const hitGeo = new THREE.BoxGeometry(PANEL_W + 0.25, 0.6, PANEL_D + 0.25);
  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const hitMesh = new THREE.InstancedMesh(hitGeo, hitMat, TOTAL);

  [foundationMesh, flangeMesh, boltMesh, bearingMesh, postMesh, trayMesh, hubMesh, frameMesh, cellMesh, railMesh, hitMesh].forEach(m => {
    m.castShadow = m !== hitMesh;
    m.receiveShadow = m !== hitMesh;
    scene.add(m);
  });

  // ---------- 板级数据 ----------
  const panels = [];
  const m4 = new THREE.Matrix4();
  const qPanel = new THREE.Quaternion().setFromEuler(new THREE.Euler(ELEVATION, 0, 0));
  const qIdentity = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const qPitch = new THREE.Quaternion();
  const qTrack = new THREE.Quaternion();
  const X_AXIS = new THREE.Vector3(1, 0, 0);
  const Y_AXIS = new THREE.Vector3(0, 1, 0);
  const vPos = new THREE.Vector3();
  const vTray = new THREE.Vector3();
  const vHub = new THREE.Vector3();
  const vRail = new THREE.Vector3();
  const vScale = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < TOTAL; i++) {
    const row = Math.floor(i / COLS);
    const col = i % COLS;
    const x = (col - (COLS - 1) / 2) * SPACING_X;
    const z = (row - (ROWS - 1) / 2) * SPACING_Z;
    const yBase = terrainHeight(x, z);

    vPos.set(x, yBase + 0.07, z);
    m4.compose(vPos, qIdentity, vScale);
    foundationMesh.setMatrixAt(i, m4);
    vPos.set(x, yBase + 0.1675, z);
    m4.compose(vPos, qIdentity, vScale);
    flangeMesh.setMatrixAt(i, m4);
    vPos.set(x, yBase + 0.53, z);
    m4.compose(vPos, qIdentity, vScale);
    postMesh.setMatrixAt(i, m4);
    vPos.set(x, yBase + 0.88, z);
    m4.compose(vPos, qIdentity, vScale);
    bearingMesh.setMatrixAt(i, m4);

    const boltOffsets = [[-0.125, -0.125], [-0.125, 0.125], [0.125, -0.125], [0.125, 0.125]];
    boltOffsets.forEach((offset, b) => {
      vPos.set(x + offset[0], yBase + 0.21, z + offset[1]);
      m4.compose(vPos, qIdentity, vScale);
      boltMesh.setMatrixAt(i * 4 + b, m4);
    });

    vPos.set(x, yBase + 0.98, z);
    m4.compose(vPos, qPanel, vScale);
    frameMesh.setMatrixAt(i, m4);
    cellMesh.setMatrixAt(i, m4);
    hitMesh.setMatrixAt(i, m4);
    vRail.set(0, -0.055, 0).applyQuaternion(qPanel).add(vPos);
    m4.compose(vRail, qPanel, vScale);
    railMesh.setMatrixAt(i, m4);
    vTray.set(0, -0.06, 0).applyQuaternion(qPanel).add(vPos);
    m4.compose(vTray, qPanel, vScale);
    trayMesh.setMatrixAt(i, m4);
    vHub.set(0, -0.135, 0).applyQuaternion(qPanel).add(vPos);
    m4.compose(vHub, qPanel, vScale);
    hubMesh.setMatrixAt(i, m4);

    panels.push({
      id: `PV-${String(i + 1).padStart(4, '0')}`,
      row, col, x, z, yBase,
      online: Math.random() > 0.02,
      factor: 0.9 + Math.random() * 0.2,
      // 每块板的机械零位误差、轻微周期扰动和响应速度均不同。
      trackYaw: 0,
      trackPitch: ELEVATION,
      yawError: THREE.MathUtils.degToRad(rand(-1.8, 1.8)),
      pitchError: THREE.MathUtils.degToRad(rand(-1.4, 1.4)),
      trackPhase: rand(0, Math.PI * 2),
      trackResponse: rand(0.75, 1.35),
      light: 0, temp: 0, humidity: 0, windSpeed: 0,
      voltage: 0, current: 0, power: 0, panelTemp: 0,
      history: [], alert: 'ok'
    });
  }

  [foundationMesh, flangeMesh, boltMesh, bearingMesh, postMesh, trayMesh, hubMesh, frameMesh, cellMesh, railMesh, hitMesh]
    .forEach(m => { m.instanceMatrix.needsUpdate = true; });

  // ---------- 双轴追光（离线板不进入更新，始终保持初始固定角） ----------
  function updateTracking(now, dt) {
    panels.forEach((p, i) => {
      if (!p.online) return;

      let targetYaw = 0;
      let targetPitch = ELEVATION; // 夜间回到统一安全停机角
      if (!isNight) {
        const dx = sunMesh.position.x - p.x;
        const dy = Math.max(0.1, sunMesh.position.y - (p.yBase + 0.98));
        const dz = sunMesh.position.z - p.z;
        const yawJitter = Math.sin(now * 0.00035 + p.trackPhase) * THREE.MathUtils.degToRad(0.25);
        const pitchJitter = Math.cos(now * 0.00028 + p.trackPhase) * THREE.MathUtils.degToRad(0.2);
        targetYaw = Math.atan2(dx, dz) + p.yawError + yawJitter;
        const horizontal = Math.hypot(dx, dz);
        targetPitch = clamp(
          Math.atan2(horizontal, dy) + p.pitchError + pitchJitter,
          THREE.MathUtils.degToRad(6),
          THREE.MathUtils.degToRad(88)
        );
      }

      // 最短路径角度插值，避免太阳经过 ±180° 时板面突然转一整圈。
      const yawDelta = THREE.MathUtils.euclideanModulo(targetYaw - p.trackYaw + Math.PI, Math.PI * 2) - Math.PI;
      const blend = 1 - Math.exp(-dt * p.trackResponse * 2.0);
      p.trackYaw += yawDelta * blend;
      p.trackPitch += (targetPitch - p.trackPitch) * blend;

      qYaw.setFromAxisAngle(Y_AXIS, p.trackYaw);
      qPitch.setFromAxisAngle(X_AXIS, p.trackPitch);
      qTrack.multiplyQuaternions(qYaw, qPitch);
      vPos.set(p.x, p.yBase + 0.98, p.z);
      m4.compose(vPos, qTrack, vScale);
      frameMesh.setMatrixAt(i, m4);
      cellMesh.setMatrixAt(i, m4);
      hitMesh.setMatrixAt(i, m4); // 点击区域与运动后的板面保持一致
      vRail.set(0, -0.055, 0).applyQuaternion(qTrack).add(vPos);
      m4.compose(vRail, qTrack, vScale);
      railMesh.setMatrixAt(i, m4);
      vTray.set(0, -0.06, 0).applyQuaternion(qTrack).add(vPos);
      m4.compose(vTray, qTrack, vScale);
      trayMesh.setMatrixAt(i, m4);
      vHub.set(0, -0.135, 0).applyQuaternion(qTrack).add(vPos);
      m4.compose(vHub, qTrack, vScale);
      hubMesh.setMatrixAt(i, m4);
    });
    frameMesh.instanceMatrix.needsUpdate = true;
    cellMesh.instanceMatrix.needsUpdate = true;
    railMesh.instanceMatrix.needsUpdate = true;
    hitMesh.instanceMatrix.needsUpdate = true;
    trayMesh.instanceMatrix.needsUpdate = true;
    hubMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- 天气配置 ----------
  const WEATHER = {
    sunny:  { label: '晴天',     light: [700, 950],  temp: [24, 32], humidity: [40, 58], wind: [2, 4],   sky: 0xBFD9E8, hemi: 0.75, sun: 1.0, rain: 0, dust: 0, cloud: 0.35, cloudN: 4,  cloudColor: 0xFFFFFF },
    cloudy: { label: '阴天',     light: [250, 450], temp: [20, 26], humidity: [60, 75], wind: [3, 5],   sky: 0x9AA7B0, hemi: 0.5,  sun: 0.55, rain: 0, dust: 0, cloud: 0.6,  cloudN: 12, cloudColor: 0xD8DEE3 },
    rain:   { label: '暴雨',     light: [60, 150],  temp: [16, 20], humidity: [85, 98], wind: [5, 8],   sky: 0x5E6A75, hemi: 0.35, sun: 0.3,  rain: 1, dust: 0, cloud: 0.78, cloudN: 12, cloudColor: 0x8A97A3 },
    wind:   { label: '大风',     light: [400, 600], temp: [21, 27], humidity: [45, 60], wind: [10, 14],sky: 0xA8B4BC, hemi: 0.55, sun: 0.7,  rain: 0, dust: 0, cloud: 0.4,  cloudN: 6,  cloudColor: 0xCFD6DB },
    heat:   { label: '高温热浪', light: [800, 1000],temp: [38, 45], humidity: [20, 30], wind: [1, 3],   sky: 0xE8C9A0, hemi: 0.7,  sun: 1.1,  rain: 0, dust: 0, cloud: 0.3,  cloudN: 3,  cloudColor: 0xFFF1DC },
    sand:   { label: '沙尘',     light: [80, 200],  temp: [25, 30], humidity: [25, 35], wind: [9, 12],  sky: 0xC9B28A, hemi: 0.4,  sun: 0.4,  rain: 0, dust: 1, cloud: 0,    cloudN: 0,  cloudColor: 0xC9B28A }
  };

  let currentWeather = 'sunny';
  let isNight = false;
  const env = { light: 680, temp: 26, humidity: 55, windSpeed: 3 };
  let totalEnergy = 0;
  let selected = null;
  let farmAlertState = 'ok';

  // ---------- 太阳（球体 + 光晕） ----------
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 20, 20),
    new THREE.MeshBasicMaterial({ color: 0xFFE9A8, fog: false })
  );
  sunMesh.position.set(34, 28, -24);
  scene.add(sunMesh);

  function makeHaloTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,233,168,0.9)');
    grad.addColorStop(0.4, 'rgba(255,233,168,0.35)');
    grad.addColorStop(1, 'rgba(255,233,168,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }
  const sunHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeHaloTexture(), transparent: true, depthWrite: false, fog: false
  }));
  sunHalo.scale.set(10, 10, 1);
  sunHalo.position.copy(sunMesh.position);
  scene.add(sunHalo);

  // 白天太阳沿缓慢弧线运行，板面根据同一太阳位置实时追光；夜间停留在当前位置。
  let sunPhase = Math.atan2(sunMesh.position.z, sunMesh.position.x);
  function updateSunPath(dt) {
    if (!isNight) {
      sunPhase += dt * 0.025;
      sunMesh.position.set(
        Math.cos(sunPhase) * 42,
        26 + Math.sin(sunPhase * 0.7) * 10,
        Math.sin(sunPhase) * 34
      );
    }
    sunHalo.position.copy(sunMesh.position);
    sun.position.copy(sunMesh.position);
  }

  // ---------- 不规则云层（团块球体组合） ----------
  const clouds = new THREE.Group();
  const cloudBlobs = [];
  const CLOUD_COUNT = 12;
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const cloud = new THREE.Group();
    const blobNum = 5 + Math.floor(rand(0, 4));
    for (let b = 0; b < blobNum; b++) {
      const blob = new THREE.Mesh(
        new THREE.SphereGeometry(rand(1.6, 3.2), 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xFFFFFF, transparent: true, opacity: 0.55, depthWrite: false, roughness: 1 })
      );
      blob.position.set(rand(-3.5, 3.5), rand(-0.4, 0.6), rand(-2, 2));
      blob.scale.y = 0.55;
      cloud.add(blob);
      cloudBlobs.push(blob);
    }
    cloud.position.set(rand(-45, 45), rand(16, 22), rand(-45, 45));
    cloud.userData.speed = rand(0.6, 1.4);
    clouds.add(cloud);
  }
  scene.add(clouds);

  // ---------- 暴雨粒子（加密） ----------
  const RAIN_COUNT = 6000;
  const rainGeo = new THREE.BufferGeometry();
  const rainPos = new Float32Array(RAIN_COUNT * 3);
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainPos[i * 3] = (Math.random() - 0.5) * 60;
    rainPos[i * 3 + 1] = Math.random() * 20;
    rainPos[i * 3 + 2] = (Math.random() - 0.5) * 60;
  }
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainPts = new THREE.Points(rainGeo, new THREE.PointsMaterial({
    color: 0x9FC4DE, size: 0.05, transparent: true, opacity: 0.65
  }));
  rainPts.visible = false;
  scene.add(rainPts);

  // ---------- 沙尘粒子 ----------
  const DUST_COUNT = 1500;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(DUST_COUNT * 3);
  for (let i = 0; i < DUST_COUNT; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 60;
    dustPos[i * 3 + 1] = Math.random() * 6 + 0.3;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 60;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustPts = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    color: 0xD9B878, size: 0.14, transparent: true, opacity: 0.55
  }));
  dustPts.visible = false;
  scene.add(dustPts);

  // ---------- 沙尘墙（地平线黄色烟幕） ----------
  function makeDustWallTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const g = c.getContext('2d');
    for (let i = 0; i < 60; i++) {
      const x = rand(0, 256), y = rand(20, 128), r = rand(18, 46);
      const grad = g.createRadialGradient(x, y, 2, x, y, r);
      grad.addColorStop(0, 'rgba(201,162,94,0.5)');
      grad.addColorStop(1, 'rgba(201,162,94,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    return new THREE.CanvasTexture(c);
  }
  const dustWalls = [];
  const wallTex = makeDustWallTexture();
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 13),
      new THREE.MeshBasicMaterial({ map: wallTex, color: 0xC9A25E, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide })
    );
    wall.position.set(Math.cos(angle) * 42, 5, Math.sin(angle) * 42);
    wall.lookAt(0, 5, 0);
    dustWalls.push(wall);
    scene.add(wall);
  }

  // ---------- 风滚草（全局常驻，出界循环重生，不消失、不被雾吞没） ----------
  const weeds = [];
  const weedMat = new THREE.MeshBasicMaterial({ color: 0x8A6B3F, wireframe: true, fog: false });
  const WEED_COUNT = 12;
  const WEED_X = 42, WEED_Z = 30;
  for (let i = 0; i < WEED_COUNT; i++) {
    const weed = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 1), weedMat);
    const wx = rand(-WEED_X, WEED_X), wz = rand(-WEED_Z, WEED_Z);
    weed.position.set(wx, terrainHeight(wx, wz) + 0.4, wz);
    weed.userData = { speed: rand(0.5, 1.2), rot: rand(0.04, 0.1) };
    weeds.push(weed);
    scene.add(weed);
  }

  // ---------- 天气 / 昼夜应用 ----------
  function applyWeather() {
    const w = WEATHER[currentWeather];
    const sky = isNight ? 0x0B1220 : w.sky;
    scene.background.set(sky);
    scene.fog.color.set(sky);
    scene.fog.near = currentWeather === 'sand' ? 12 : 30;
    scene.fog.far = currentWeather === 'sand' ? 55 : 100;
    hemi.intensity = isNight ? 0.15 : w.hemi;
    sun.intensity = isNight ? 0.12 : w.sun;
    sun.color.set(isNight ? 0x8FA8C7 : 0xFFFFFF);

    rainPts.visible = w.rain === 1 && !isNight;
    dustPts.visible = w.dust === 1 && !isNight;
    dustWalls.forEach(d => d.visible = w.dust === 1 && !isNight);

    // 太阳仅晴天/热浪白天可见
    const showSun = (currentWeather === 'sunny' || currentWeather === 'heat') && !isNight;
    sunMesh.visible = showSun;
    sunHalo.visible = showSun;

    // 云层数量 / 浓度 / 颜色
    clouds.children.forEach((cloud, i) => {
      cloud.visible = i < w.cloudN && !isNight;
      cloud.children.forEach(blob => {
        blob.material.opacity = w.cloud;
        blob.material.color.setHex(w.cloudColor);
      });
    });

  }

  const walk = (cur, min, max, step) => clamp(cur + rand(-step, step), min, max);

  // ---------- 板体着色 ----------
  const C_OK = new THREE.Color(0xFFFFFF);
  const C_OFF = new THREE.Color(0x6B7280);
  const C_SEL = new THREE.Color(0xFFD54A);
  const C_YEL = new THREE.Color(0xE8B339);
  const C_RED = new THREE.Color(0xE05252);

  function paintPanel(i) {
    const p = panels[i];
    let c = C_OK;
    if (!p.online) c = C_OFF;
    else if (i === selected) c = C_SEL;
    else if (p.alert === 'red') c = C_RED;
    else if (p.alert === 'yellow') c = C_YEL;
    frameMesh.setColorAt(i, c);
    cellMesh.setColorAt(i, c);
    frameMesh.instanceColor.needsUpdate = true;
    cellMesh.instanceColor.needsUpdate = true;
  }

  function repaintAll() { panels.forEach((_, i) => paintPanel(i)); }

  // ---------- 数据采样（1 秒） ----------
  function tickData() {
    const w = WEATHER[currentWeather];
    env.light = walk(env.light, w.light[0], w.light[1], 30);
    env.temp = walk(env.temp, w.temp[0], w.temp[1], 0.6);
    env.humidity = walk(env.humidity, w.humidity[0], w.humidity[1], 2);
    env.windSpeed = walk(env.windSpeed, w.wind[0], w.wind[1], 0.5);
    if (isNight) env.light *= 0.05;

    let totalPower = 0, onlineCount = 0, redCount = 0, yellowCount = 0;

    panels.forEach(p => {
      if (!p.online) { p.alert = 'ok'; return; }
      onlineCount++;

      const f = p.factor;
      p.light = clamp(env.light * f + rand(-20, 20), 0, 1000);
      p.temp = env.temp + rand(-1.5, 1.5);
      p.humidity = clamp(env.humidity + rand(-4, 4), 0, 100);
      p.windSpeed = clamp(env.windSpeed + rand(-1, 1), 0, 20);
      p.voltage = 30 + (p.light / 1000) * 10 + rand(-0.5, 0.5);
      p.current = Math.max(0, (p.light / 1000) * 6 * f + rand(-0.2, 0.2));
      p.power = p.voltage * p.current;
      p.panelTemp = p.temp + (p.light / 1000) * 18 + rand(-1, 1);

      let level = 'ok';
      if (p.panelTemp >= 70 || p.windSpeed >= 12) level = 'red';
      else if (p.panelTemp >= 55 || p.windSpeed >= 8 || p.humidity >= 85) level = 'yellow';
      p.alert = level;
      if (level === 'red') redCount++;
      else if (level === 'yellow') yellowCount++;

      p.history.push(p.power);
      if (p.history.length > 20) p.history.shift();
      totalPower += p.power;
    });

    totalEnergy += (totalPower / 1000) * (1 / 3600);

    const farmLevel = redCount > 0 ? 'red' : yellowCount > 0 ? 'yellow' : 'ok';
    if (farmLevel !== farmAlertState) {
      if (farmLevel === 'red') {
        PV.toast('red', '严重告警', `全场 ${redCount} 块板达到严重阈值，请立即检查。`);
        PV.addLog('red', `大风/高温严重告警：${redCount} 块板越限。`);
      } else if (farmLevel === 'yellow') {
        PV.toast('yellow', '警告提示', `全场 ${yellowCount} 块板达到警告阈值。`);
        PV.addLog('yellow', `警告：${yellowCount} 块板达到阈值。`);
      } else if (farmAlertState !== 'ok') {
        PV.addLog('green', '全场告警已恢复正常。');
      }
      farmAlertState = farmLevel;
    }

    repaintAll();
    updateSummary(totalPower, onlineCount, redCount + yellowCount);
    updateEnvHud();
    if (selected !== null) renderPopup(panels[selected]);
  }

  function updateSummary(totalPower, onlineCount, alertCount) {
    document.getElementById('sumPower').textContent = (totalPower / 1000).toFixed(2) + ' kW';
    document.getElementById('sumEnergy').textContent = totalEnergy.toFixed(2) + ' kWh';
    document.getElementById('sumOnline').textContent = `${onlineCount} / ${TOTAL}`;
    const alertEl = document.getElementById('sumAlert');
    alertEl.textContent = String(alertCount);
    alertEl.style.color = alertCount > 0 ? 'var(--amber)' : '#E8F0F3';
  }

  function updateEnvHud() {
    document.getElementById('envLight').textContent = env.light.toFixed(0) + ' W/m²';
    document.getElementById('envTemp').textContent = env.temp.toFixed(1) + ' ℃';
    document.getElementById('envHumidity').textContent = env.humidity.toFixed(0) + ' %';
    document.getElementById('envWind').textContent = env.windSpeed.toFixed(1) + ' m/s';
  }

  // ---------- 选中面板弹窗 ----------
  const popup = document.getElementById('panelPopup');

  function selectPanel(i) {
    selected = i;
    repaintAll();
    renderPopup(panels[i]);
    popup.hidden = false;
    flyToPanel(panels[i]);
  }

  function clearSelection() {
    selected = null;
    repaintAll();
    popup.hidden = true;
    flyToOverview();
  }

  // ---------- 镜头跟随：平滑飞到选中板 ----------
  let fly = null;
  const OVERVIEW_POS = new THREE.Vector3(0, 18, 28);
  const OVERVIEW_TARGET = new THREE.Vector3(0, 1, 0);

  function flyToPanel(p) {
    const toPos = new THREE.Vector3(p.x + 2.8, p.yBase + 2.4, p.z + 2.8);
    const toTarget = new THREE.Vector3(p.x, p.yBase + 1, p.z);
    fly = {
      t: 0,
      fromPos: camera.position.clone(),
      toPos,
      fromTarget: controls.target.clone(),
      toTarget
    };
  }

  function flyToOverview() {
    fly = {
      t: 0,
      fromPos: camera.position.clone(),
      toPos: OVERVIEW_POS.clone(),
      fromTarget: controls.target.clone(),
      toTarget: OVERVIEW_TARGET.clone()
    };
  }

  function renderPopup(p) {
    document.getElementById('panelTitle').textContent = p.id;
    const statusEl = document.getElementById('panelStatus');
    statusEl.textContent = p.online ? (isNight ? '在线 · 夜间复位' : '在线 · 自动追光') : '离线 · 固定角度';
    statusEl.className = 'tag ' + (p.online ? 'green' : 'gray');

    document.getElementById('pVoltage').textContent = p.online ? p.voltage.toFixed(1) + ' V' : '--';
    document.getElementById('pCurrent').textContent = p.online ? p.current.toFixed(1) + ' A' : '--';
    document.getElementById('pPower').textContent = p.online ? p.power.toFixed(1) + ' W' : '--';
    document.getElementById('pPanelTemp').textContent = p.online ? p.panelTemp.toFixed(1) + ' ℃' : '--';
    document.getElementById('pLight').textContent = p.online ? p.light.toFixed(0) + ' W/m²' : '--';
    document.getElementById('pWind').textContent = p.online ? p.windSpeed.toFixed(1) + ' m/s' : '--';

    const alertBox = document.getElementById('panelAlert');
    if (!p.online) {
      alertBox.hidden = false;
      alertBox.className = 'panel-alert yellow';
      alertBox.textContent = '该面板离线，保持固定角度并暂停数据采集。';
    } else if (p.alert === 'red') {
      alertBox.hidden = false;
      alertBox.className = 'panel-alert red';
      alertBox.textContent = `严重告警：板温 ${p.panelTemp.toFixed(1)}℃，风速 ${p.windSpeed.toFixed(1)}m/s。`;
    } else if (p.alert === 'yellow') {
      alertBox.hidden = false;
      alertBox.className = 'panel-alert yellow';
      alertBox.textContent = `警告：板温 ${p.panelTemp.toFixed(1)}℃，风速 ${p.windSpeed.toFixed(1)}m/s，湿度 ${p.humidity.toFixed(0)}%。`;
    } else {
      alertBox.hidden = true;
    }

    drawSpark(p.history);
  }

  function drawSpark(history) {
    const c = document.getElementById('panelSpark');
    const g = c.getContext('2d');
    const w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    if (history.length < 2) return;
    const max = Math.max(...history, 1);
    g.strokeStyle = '#0F766E';
    g.lineWidth = 2;
    g.beginPath();
    history.forEach((v, i) => {
      const x = (i / (history.length - 1)) * w;
      const y = h - (v / max) * (h - 10) - 5;
      i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    });
    g.stroke();
    g.fillStyle = '#0F766E';
    history.forEach((v, i) => {
      const x = (i / (history.length - 1)) * w;
      const y = h - (v / max) * (h - 10) - 5;
      g.beginPath(); g.arc(x, y, 2, 0, Math.PI * 2); g.fill();
    });
  }

  document.getElementById('panelClose').addEventListener('click', clearSelection);
  const backBtn = document.getElementById('backOverview');
  if (backBtn) backBtn.addEventListener('click', clearSelection);

  // ---------- 点击拾取（区分点击与拖拽旋转） ----------
  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  let downX = 0, downY = 0;

  renderer.domElement.addEventListener('pointerdown', e => {
    downX = e.clientX;
    downY = e.clientY;
  });

  renderer.domElement.addEventListener('click', e => {
    if (walkMode) return;
    // 拖拽旋转/缩放后不触发拾取，避免视角被飞回全景
    if (Math.abs(e.clientX - downX) > 6 || Math.abs(e.clientY - downY) > 6) return;
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects([hitMesh, frameMesh, cellMesh], false);
    const hit = hits[0];
    // r128 实例化网格命中字段为 instanceId（兼容 instanceIndex）
    const idx = hit ? (hit.instanceId !== undefined ? hit.instanceId : hit.instanceIndex) : undefined;
    if (idx !== undefined && idx !== null) selectPanel(idx);
    else if (selected !== null) clearSelection();
  });

  // ---------- 天气按钮 ----------
  document.querySelectorAll('[data-weather]').forEach(btn => {
    btn.addEventListener('click', () => {
      currentWeather = btn.dataset.weather;
      document.querySelectorAll('[data-weather]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      applyWeather();
      PV.addLog('green', `天气切换为：${WEATHER[currentWeather].label}。`);
    });
  });

  // ---------- 昼夜切换 ----------
  const nightBtn = document.getElementById('nightToggle');
  nightBtn.addEventListener('click', () => {
    isNight = !isNight;
    nightBtn.classList.toggle('on', isNight);
    nightBtn.textContent = isNight ? '切换白天' : '切换夜晚';
    applyWeather();
    PV.addLog('green', isNight ? '进入夜间场景。' : '恢复白天场景。');
  });

  // ---------- 第一人称漫游（进入后 WASD 即可移动；锁定鼠标环视，未锁定可拖拽环视） ----------
  let walkMode = false;      // 漫游中
  let walkLocked = false;    // 鼠标是否已锁定
  let dragLook = false;       // 未锁定时按住左键拖拽环视
  const walkBtn = document.getElementById('walkToggle');
  const hintEl = document.getElementById('farmHint');
  const pressed = new Set();
  const WALK_KEYS = ['KeyW','KeyA','KeyS','KeyD','KeyR','KeyF','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
  const DEFAULT_HINT = '左键拖拽旋转 · 滚轮缩放 · 点击面板查看数据；漫游模式下 WASD 移动，鼠标环视，ESC 退出';

  walkBtn.addEventListener('click', () => {
    if (!walkMode) enterWalk();
    else exitWalk();
  });

  function lockPointer() {
    if (!renderer.domElement.requestPointerLock) return;
    try {
      const p = renderer.domElement.requestPointerLock();
      if (p && p.catch) p.catch(() => {}); // 被浏览器拒绝时静默降级为拖拽环视
    } catch (err) { /* 不锁定也可用 WASD + 拖拽环视 */ }
  }

  function enterWalk() {
    walkMode = true;
    controls.enabled = false;
    // 进入第一人称视角，降到人眼高度
    camera.position.y = Math.max(camera.position.y, 2.2);
    walkBtn.classList.add('on');
    walkBtn.textContent = '退出漫游模式';
    hintEl.textContent = '漫游中：WASD/方向键移动 · 鼠标环视（未锁定时按住左键拖拽）· R/F 升降 · ESC 退出';
    lockPointer();
  }

  function exitWalk() {
    walkMode = false;
    walkLocked = false;
    dragLook = false;
    controls.enabled = true;
    walkBtn.classList.remove('on');
    walkBtn.textContent = '进入漫游模式';
    hintEl.textContent = DEFAULT_HINT;
    pressed.clear();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // 解锁后点击画面可重新锁定
  renderer.domElement.addEventListener('click', () => {
    if (walkMode && !walkLocked) lockPointer();
  });

  document.addEventListener('pointerlockchange', () => {
    walkLocked = !!document.pointerLockElement;
    if (walkLocked) {
      hintEl.textContent = 'WASD 移动 · 鼠标环视 · R/F 升降 · ESC 退出漫游';
    } else if (walkMode) {
      hintEl.textContent = '漫游中：点击画面可锁定鼠标，或按住左键拖拽环视';
    }
  });

  renderer.domElement.addEventListener('mousedown', () => { if (walkMode) dragLook = true; });
  document.addEventListener('mouseup', () => { dragLook = false; });

  document.addEventListener('keydown', e => {
    if (!walkMode) return;
    if (WALK_KEYS.includes(e.code)) e.preventDefault();
    pressed.add(e.code);
  });
  document.addEventListener('keyup', e => pressed.delete(e.code));
  window.addEventListener('blur', () => pressed.clear());

  document.addEventListener('mousemove', e => {
    if (!walkMode || (!walkLocked && !dragLook)) return;
    camera.rotation.y -= e.movementX * 0.002;
    camera.rotation.x = clamp(camera.rotation.x - e.movementY * 0.002, -Math.PI / 2 + 0.05, Math.PI / 2 - 0.05);
  });

  function walkMove() {
    if (!walkMode) return;
    const speed = 0.16;
    const dir = new THREE.Vector3();
    camera.getDirection(dir);
    const right = new THREE.Vector3().crossVectors(dir, camera.up).normalize();
    const fwd = pressed.has('KeyW') || pressed.has('ArrowUp');
    const back = pressed.has('KeyS') || pressed.has('ArrowDown');
    const left = pressed.has('KeyA') || pressed.has('ArrowLeft');
    const rightM = pressed.has('KeyD') || pressed.has('ArrowRight');
    if (fwd) camera.position.addScaledVector(dir, speed);
    if (back) camera.position.addScaledVector(dir, -speed);
    if (left) camera.position.addScaledVector(right, -speed);
    if (rightM) camera.position.addScaledVector(right, speed);
    if (pressed.has('KeyR')) camera.position.y += speed;
    if (pressed.has('KeyF')) camera.position.y -= speed;
    camera.position.y = clamp(camera.position.y, 1, 40);
    // 同步轨道控制器目标点，避免退出漫游后视角被拉回
    controls.target.copy(camera.position).add(dir);
  }

  // ---------- 角色标识 ----------
  const roleEl = document.getElementById('farmRole');
  if (PV.isAdmin()) {
    roleEl.className = 'role-badge admin';
    roleEl.textContent = '管理员';
  } else {
    roleEl.className = 'role-badge guest';
    roleEl.textContent = '游客';
  }

  // ---------- 自适应 ----------
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ---------- 渲染循环（后台暂停） ----------
  let running = true;
  let lastFrameTime = performance.now();
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running) animate();
  });

  function animate() {
    if (!running) return;
    requestAnimationFrame(animate);

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
    lastFrameTime = now;
    updateSunPath(dt);
    updateTracking(now, dt);

    // 镜头飞行动画
    if (fly) {
      fly.t += 0.035;
      const t = Math.min(fly.t, 1);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      camera.position.lerpVectors(fly.fromPos, fly.toPos, ease);
      controls.target.lerpVectors(fly.fromTarget, fly.toTarget, ease);
      if (t >= 1) fly = null;
    }

    if (walkMode) walkMove();
    else controls.update();

    // 雨滴下落（加密后两层速度）
    if (rainPts.visible) {
      const pos = rainGeo.attributes.position.array;
      for (let i = 0; i < RAIN_COUNT; i++) {
        pos[i * 3 + 1] -= 0.5;
        if (pos[i * 3 + 1] < 0) {
          pos[i * 3 + 1] = 20;
          pos[i * 3] = (Math.random() - 0.5) * 60;
          pos[i * 3 + 2] = (Math.random() - 0.5) * 60;
        }
      }
      rainGeo.attributes.position.needsUpdate = true;
    }

    // 沙尘漂移
    if (dustPts.visible) {
      const pos = dustGeo.attributes.position.array;
      for (let i = 0; i < DUST_COUNT; i++) {
        pos[i * 3] += 0.06;
        if (pos[i * 3] > 30) pos[i * 3] = -30;
      }
      dustGeo.attributes.position.needsUpdate = true;
    }

    // 云层漂移：大风/沙尘天顺风向（+x）快速同向移动，平时缓慢飘动
    const cloudWind = currentWeather === 'wind' ? 0.06 : currentWeather === 'sand' ? 0.035 : 0.008;
    clouds.children.forEach((c, i) => {
      c.position.x += c.userData.speed * cloudWind;
      c.position.z += Math.sin(performance.now() * 0.0002 + i) * 0.002;
      if (c.position.x > 48) c.position.x = -48;
      if (c.position.x < -48) c.position.x = 48;
    });

    // 风滚草全局循环滚动（出界从另一侧进入，永不消失）
    const weedMul = currentWeather === 'wind' ? 2.6 : currentWeather === 'sand' ? 1.8 : 0.35;
    weeds.forEach((weed, i) => {
      weed.position.x += weed.userData.speed * weedMul * 0.06;
      weed.position.z += Math.sin(performance.now() * 0.001 + i) * 0.004;
      weed.rotation.x += weed.userData.rot * weedMul;
      weed.rotation.z += weed.userData.rot * 0.6 * weedMul;
      const gy = terrainHeight(weed.position.x, weed.position.z);
      weed.position.y = gy + 0.4 + Math.abs(Math.sin(performance.now() * 0.006 + i)) * 0.15;
      if (weed.position.x > WEED_X) { weed.position.x = -WEED_X; weed.position.z = rand(-WEED_Z, WEED_Z); }
      if (weed.position.z > WEED_Z) weed.position.z = -WEED_Z;
      if (weed.position.z < -WEED_Z) weed.position.z = WEED_Z;
    });

    renderer.render(scene, camera);
  }

  // ---------- 启动 ----------
  updateSunPath(0);
  applyWeather();
  tickData();
  setInterval(tickData, PV.REFRESH_MS);
  animate();
})();
