(function () {
    PV.guard();
    const api = window.solarAPI;
    const stage = document.getElementById('stage');

    // ---------- 场景 / 相机 / 渲染器 ----------
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xF2F5F7);

    const camera = new THREE.PerspectiveCamera(
        45, stage.clientWidth / stage.clientHeight, 0.1, 100
    );
    camera.position.set(0, 1.3, 4.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(stage.clientWidth, stage.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    stage.appendChild(renderer.domElement);

    // ---------- 光照 ----------
    const hemi = new THREE.HemisphereLight(0xFFFFFF, 0xB9CDD6, 0.75);
    scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xFFFFFF, 1.1);
    dirLight.position.set(4, 6, 3);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(1024, 1024);
    dirLight.shadow.camera.left = -4;
    dirLight.shadow.camera.right = 4;
    dirLight.shadow.camera.top = 4;
    dirLight.shadow.camera.bottom = -4;
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0xDCEAF2, 0.35);
    fillLight.position.set(-3, 2, -4);
    scene.add(fillLight);

    // ---------- 地面 ----------
    const ground = new THREE.Mesh(
        new THREE.CircleGeometry(6, 48),
        new THREE.MeshStandardMaterial({ color: 0xE3E9EE, roughness: 0.9, metalness: 0 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // ========== 加载 base_unit.glb ==========
    let pvPanel = null;
    let pvBase = null;
    const loader = new THREE.GLTFLoader();
    loader.load('./base_unit.glb', (gltf) => {
        const model = gltf.scene;
        model.traverse(obj => {
            if (obj.isMesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
            }
        });
        scene.add(model);
        // 注意：Blender 内部物体名称必须为 panel 和 base
        pvPanel = model.getObjectByName("panel");
        pvBase = model.getObjectByName("base");
        applyServo();
    }, undefined, (err) => {
        console.error("GLB加载错误", err);
    });

    // ---------- 轨道控制器 ----------
    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.9, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 2;
    controls.maxDistance = 8;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;

    // ---------- 视角预设 ----------
    const VIEWS = {
        front: [0, 1.3, 4.2],
        top: [0, 5.5, 0.01],
        side: [4.2, 1.4, 0]
    };
    document.querySelectorAll('[data-view]').forEach(btn => {
        btn.addEventListener('click', () => {
            camera.position.set(...VIEWS[btn.dataset.view]);
            controls.target.set(0, 0.9, 0);
        });
    });

    // ---------- 舵机 / 灯光（云平台联动） ----------
    const azSlider = document.getElementById('azSlider');   // 方位角 水平 Y 轴
    const elSlider = document.getElementById('elSlider');   // 俯仰角 垂直 X 轴
    const azReadout = document.getElementById('azReadout');
    const elReadout = document.getElementById('elReadout');
    const cloudAzEl = document.getElementById('cloudAz');
    const cloudElEl = document.getElementById('cloudEl');
    const lampStateEl = document.getElementById('lampState');
    const lampToggle = document.getElementById('lampToggle');

    const isAdmin = PV.isAdmin();
    let cloudLamp = null; // true 开启 / false 关闭 / null 未知
    // 下发后本地态锁定截止时间戳，等待设备上报同步，避免被旧传感器值回刷
    let lampLockUntil = 0;
    let azLockUntil = 0;
    let elLockUntil = 0;
    const LOCK_MS = 10000;

    function applyServo() {
        const az = Number(azSlider.value);
        const el = Number(elSlider.value);
        if (pvBase) pvBase.rotation.y = THREE.MathUtils.degToRad(az);
        if (pvPanel) pvPanel.rotation.x = THREE.MathUtils.degToRad(el);
        azReadout.textContent = az + '°';
        elReadout.textContent = el + '°';
    }

    function renderLamp() {
        if (cloudLamp === null) {
            lampStateEl.textContent = '--';
            lampToggle.textContent = '获取状态中…';
            lampToggle.disabled = true;
            lampToggle.classList.remove('on');
            return;
        }
        lampStateEl.textContent = cloudLamp ? '开启' : '关闭';
        lampToggle.textContent = cloudLamp ? '关闭灯光' : '开启灯光';
        lampToggle.classList.toggle('on', cloudLamp);
        lampToggle.disabled = !isAdmin;
    }

    // 从云端拉取角度与灯光状态，回显到卡片 / 滑块 / 模型 / 按钮
    async function syncFromCloud() {
        let data;
        try {
            data = await api.getAllSensorData();
        } catch (e) {
            return;
        }
        if (!data) return;

        const now = Date.now();

        // 方位角 Y：云端数值卡片始终显示上报值；锁定期间/拖动中不回写滑块
        if (data.angleY && data.angleY.Status === 0 && data.angleY.value !== null && data.angleY.value !== undefined) {
            const v = Number(data.angleY.value);
            if (!Number.isNaN(v)) {
                cloudAzEl.textContent = Math.round(v);
                if (now >= azLockUntil && document.activeElement !== azSlider) azSlider.value = v;
            }
        }
        // 俯仰角 X
        if (data.angleX && data.angleX.Status === 0 && data.angleX.value !== null && data.angleX.value !== undefined) {
            const v = Number(data.angleX.value);
            if (!Number.isNaN(v)) {
                cloudElEl.textContent = Math.round(v);
                if (now >= elLockUntil && document.activeElement !== elSlider) elSlider.value = v;
            }
        }
        // 灯光：锁定期间保留本地乐观态，其余情况以云端上报为准
        if (data.lamp && data.lamp.Status === 0 && data.lamp.value !== null && data.lamp.value !== undefined) {
            if (now >= lampLockUntil) {
                cloudLamp = SolarDataAPI.parseLampValue(data.lamp.value);
            }
        } else {
            cloudLamp = null;
        }
        applyServo();
        renderLamp();
    }

    // 拖动滑块：仅更新视角，松手后再下发云端指令
    azSlider.addEventListener('input', applyServo);
    elSlider.addEventListener('input', applyServo);

    azSlider.addEventListener('change', async () => {
        if (!isAdmin) return;
        const val = azSlider.value;
        const res = await api.controlDevice('angleY', val);
        if (res.success) {
            azLockUntil = Date.now() + LOCK_MS;
            PV.addLog('green', `管理员调节方位角至 ${val}°。`);
        } else {
            PV.toast('red', '方位角下发失败', res.Msg || '请检查设备连接');
        }
    });

    elSlider.addEventListener('change', async () => {
        if (!isAdmin) return;
        const val = elSlider.value;
        const res = await api.controlDevice('angleX', val);
        if (res.success) {
            elLockUntil = Date.now() + LOCK_MS;
            PV.addLog('green', `管理员调节俯仰角至 ${val}°。`);
        } else {
            PV.toast('red', '俯仰角下发失败', res.Msg || '请检查设备连接');
        }
    });

    // 灯光远程开关（与仪表盘逻辑一致）
    lampToggle.addEventListener('click', async () => {
        if (cloudLamp === null || lampToggle.disabled) return;
        const nextState = !cloudLamp;
        lampToggle.disabled = true;
        lampToggle.textContent = '下发中…';

        const res = await api.controlDevice('lamp', nextState ? 1 : 0);
        if (res.success) {
            cloudLamp = nextState;
            lampLockUntil = Date.now() + LOCK_MS;
            PV.toast('green', '灯光控制成功', nextState ? '补光灯已开启' : '补光灯已关闭');
            PV.addLog('green', nextState ? '管理员开启补光灯。' : '管理员关闭补光灯。');
        } else {
            PV.toast('red', '灯光控制失败', res.Msg || '请检查设备连接');
        }
        renderLamp();
    });

    // 游客锁定控制
    if (!isAdmin) {
        azSlider.disabled = true;
        elSlider.disabled = true;
        lampToggle.disabled = true;
        document.getElementById('guestNotice').style.display = 'block';
    }

    applyServo();
    renderLamp();
    syncFromCloud();
    setInterval(syncFromCloud, 1000);

    // ---------- 自适应尺寸 ----------
    function onResize() {
        camera.aspect = stage.clientWidth / stage.clientHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(stage.clientWidth, stage.clientHeight);
    }
    window.addEventListener('resize', onResize);

    // ---------- 渲染循环 ----------
    let running = true;
    document.addEventListener('visibilitychange', () => {
        running = !document.hidden;
        if (running) animate();
    });

    function animate() {
        if (!running) return;
        requestAnimationFrame(animate);
        controls.update();
        renderer.render(scene, camera);
    }
    animate();
})();
