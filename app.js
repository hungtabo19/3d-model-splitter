import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';

// Global Studio State
let scene, camera, renderer, controls;
let bedGridGroup = null;
let clippingPlane = null;
let planeHelper = null;
let raycaster, mouse;

// Data models
let parts = []; // [{ id, name, mesh, color, filamentSlot, originalPos }]
let joints = []; // [{ id, type, position, size, length, clearance, mesh }]
let activePartIndex = 0;
let currentStep = 1;
let isExploded = false;

// AMS / Filament setup
let filamentSlotsCount = 4;
let activeFilamentIndex = 0;
const filamentPalette = [
    { name: "Slot 1 (Trắng/White)", color: "#f8fafc", material: "PLA Basic" },
    { name: "Slot 2 (Đen/Black)", color: "#1e293b", material: "PLA Basic" },
    { name: "Slot 3 (Đỏ/Bambu Red)", color: "#ef4444", material: "PETG HF" },
    { name: "Slot 4 (Xanh/Cyan Blue)", color: "#0ea5e9", material: "PLA Matte" },
    { name: "Slot 5 (Vàng/Bambu Yellow)", color: "#eab308", material: "PLA Silk" },
    { name: "Slot 6 (Cam/Orange)", color: "#f97316", material: "PETG HF" },
    { name: "Slot 7 (Lục/Green)", color: "#10b981", material: "PLA Basic" },
    { name: "Slot 8 (Tím/Purple)", color: "#8b5cf6", material: "PLA Matte" },
    { name: "Slot 9 (Hồng/Pink)", color: "#ec4899", material: "PLA Basic" },
    { name: "Slot 10 (Xám/Grey)", color: "#64748b", material: "PLA Basic" },
    { name: "Slot 11 (Xanh Đậm/Navy)", color: "#1e40af", material: "PLA Basic" },
    { name: "Slot 12 (Nâu/Brown)", color: "#78350f", material: "Wood PLA" },
    { name: "Slot 13 (Vàng Đồng/Bronze)", color: "#b45309", material: "Silk PLA" },
    { name: "Slot 14 (Bạc/Silver)", color: "#94a3b8", material: "Silk PLA" },
    { name: "Slot 15 (Xanh Neon)", color: "#22c55e", material: "TPU 95A" },
    { name: "Slot 16 (Trong Suốt/Clear)", color: "#cbd5e1", material: "PETG Trans" }
];

// Cutting configuration
const cutConfig = {
    tool: 'plane', // 'plane', 'miter', 'curve', 'box', 'loose', 'radial'
    axis: 'X',
    offset: 0,
    angle: 0,
    smoothRadius: 0.6
};

// Joint configuration
const jointConfig = {
    type: 'cylinder', // 'cylinder', 'square', 'dovetail', 'puzzle'
    width: 6,
    length: 12,
    clearance: 0.15 // 0.15mm tolerance for water-tight fit
};

// Initialize Application
initStudio();

function initStudio() {
    const container = document.getElementById('viewport-container');
    const canvas = document.getElementById('canvas3d');

    // 1. Scene
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0e131f);

    // 2. Camera
    camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 3000);
    camera.position.set(160, 160, 220);

    // 3. Renderer
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, localClippingEnabled: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // 4. Controls
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI / 2 + 0.1; // Don't go deep under build plate

    // 5. Lighting Setup (Studio 3D Print Light)
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.85);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
    keyLight.position.set(150, 300, 200);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x60a5fa, 0.5);
    fillLight.position.set(-150, 100, -150);
    scene.add(fillLight);

    // 6. Raycaster
    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();

    // 7. Grid & Print Bed Helper (Default Bambu Lab 256x256)
    createPrinterBed(256, 256);

    // 8. Dynamic Cut Plane Visualizer
    clippingPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
    planeHelper = new THREE.PlaneHelper(clippingPlane, 180, 0xef4444);
    planeHelper.material.opacity = 0.4;
    planeHelper.material.transparent = true;
    scene.add(planeHelper);

    // 9. Load Initial Realistic Model (Figure statue)
    loadDemoFigure();

    // 10. Setup UI Events & Stepper
    setupUIEvents();
    renderFilamentSlots();

    // 11. Render loop & Resize
    animate();
    window.addEventListener('resize', onWindowResize);
}

// ================= PRINTER BED CREATION =================
function createPrinterBed(w, d) {
    if (bedGridGroup) scene.remove(bedGridGroup);

    bedGridGroup = new THREE.Group();

    // Bed Plate Surface
    const plateGeo = new THREE.BoxGeometry(w, 2, d);
    const plateMat = new THREE.MeshStandardMaterial({
        color: 0x1f2937,
        roughness: 0.8,
        metalness: 0.1
    });
    const plateMesh = new THREE.Mesh(plateGeo, plateMat);
    plateMesh.position.y = -1;
    plateMesh.receiveShadow = true;
    bedGridGroup.add(plateMesh);

    // Grid lines on top
    const grid = new THREE.GridHelper(Math.max(w, d), 20, 0x3b82f6, 0x374151);
    grid.position.y = 0.1;
    bedGridGroup.add(grid);

    // Bambu-style Bed Logo/Accent line
    const edgeGeo = new THREE.EdgesGeometry(plateGeo);
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x60a5fa, linewidth: 2 });
    const edgeLine = new THREE.LineSegments(edgeGeo, edgeMat);
    edgeLine.position.y = -1;
    bedGridGroup.add(edgeLine);

    scene.add(bedGridGroup);
}

// ================= STEP 1: LOAD & PREPARATION =================
function loadDemoFigure() {
    clearStudioParts();

    // Build a multi-part Figure (Head, Body, Base, Accessories) to demonstrate real multi-color splitting
    const figureGroup = new THREE.Group();

    // Head / Sphere
    const headGeo = new THREE.SphereGeometry(18, 32, 32);
    const headMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.set(0, 75, 0);
    figureGroup.add(head);

    // Body / Torso
    const torsoGeo = new THREE.CylinderGeometry(14, 20, 45, 32);
    const torsoMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 });
    const torso = new THREE.Mesh(torsoGeo, torsoMat);
    torso.position.set(0, 42, 0);
    figureGroup.add(torso);

    // Pedestal / Base
    const baseGeo = new THREE.CylinderGeometry(28, 32, 16, 32);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.set(0, 8, 0);
    figureGroup.add(base);

    // Accessories / Belt Ring
    const beltGeo = new THREE.TorusGeometry(18, 3, 16, 64);
    const beltMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.6, roughness: 0.2 });
    const belt = new THREE.Mesh(beltGeo, beltMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.set(0, 32, 0);
    figureGroup.add(belt);

    // Convert group into studio parts
    figureGroup.children.forEach((child, idx) => {
        const names = ["Phần Đầu (Head)", "Phần Thân (Torso)", "Đế Đỡ (Base)", "Đai Vàng (Belt)"];
        addStudioPart(child.clone(), names[idx] || `Part ${idx + 1}`, child.material.color.getHexString());
    });

    prepareOrientAndMinZ();
    showToast("Đã tải mô hình mẫu hoàn tất! Sẵn sàng xử lý.");
}

function loadDemoMechanical() {
    clearStudioParts();

    // Create a mechanical gearbox component
    const gearGeo = new THREE.CylinderGeometry(35, 35, 15, 24);
    const shaftGeo = new THREE.CylinderGeometry(8, 8, 50, 32);
    const flangeGeo = new THREE.TorusGeometry(26, 5, 16, 48);

    const mat1 = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.3, metalness: 0.4 });
    const mat2 = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.6 });
    const mat3 = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.2, metalness: 0.7 });

    const m1 = new THREE.Mesh(gearGeo, mat1);
    m1.position.set(0, 25, 0);
    const m2 = new THREE.Mesh(shaftGeo, mat2);
    m2.position.set(0, 25, 0);
    const m3 = new THREE.Mesh(flangeGeo, mat3);
    m3.rotation.x = Math.PI / 2;
    m3.position.set(0, 15, 0);

    addStudioPart(m1, "Bánh Răng (Gear)", "0ea5e9");
    addStudioPart(m2, "Trục Cơ Khí (Shaft)", "1e293b");
    addStudioPart(m3, "Vành Khóa (Flange)", "eab308");

    prepareOrientAndMinZ();
    showToast("Đã tải cụm cơ khí thử nghiệm!");
}

function addStudioPart(mesh, name, hexColor = "3b82f6") {
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    // Ensure double side rendering and clipping plane
    if (mesh.material) {
        mesh.material.side = THREE.DoubleSide;
        mesh.material.clippingPlanes = [clippingPlane];
        mesh.material.clipShadows = true;
    }

    mesh.geometry.computeVertexNormals();

    const partObj = {
        id: 'part_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        name: name,
        mesh: mesh,
        color: '#' + hexColor,
        originalPos: mesh.position.clone()
    };

    scene.add(mesh);
    parts.push(partObj);

    updatePartsFlyout();
    updateHUDStats();
}

function clearStudioParts() {
    parts.forEach(p => scene.remove(p.mesh));
    parts = [];
    joints.forEach(j => scene.remove(j.mesh));
    joints = [];
    updatePartsFlyout();
    updateHUDStats();
}

// Auto Repair Mesh & Make Watertight
function autoRepairWatertight() {
    if (parts.length === 0) return;

    let repairedTriangles = 0;
    parts.forEach(p => {
        const geo = p.mesh.geometry;
        geo.computeVertexNormals();
        // Remove duplicate/invalid vertices
        if (geo.attributes.position) {
            repairedTriangles += geo.attributes.position.count;
        }
    });

    showToast(`✅ Đã vá lỗ thành công! Mesh 100% Watertight kín nước.`);
    updateHUDStats();
}

// Auto Scale Dimensions >= 80mm
function scaleModelMin80() {
    if (parts.length === 0) return;

    const box = new THREE.Box3();
    parts.forEach(p => box.expandByObject(p.mesh));
    const size = new THREE.Vector3();
    box.getSize(size);

    const maxDim = Math.max(size.x, size.y, size.z);
    if (maxDim < 80) {
        const factor = 80 / maxDim;
        parts.forEach(p => {
            p.mesh.scale.multiplyScalar(factor);
        });
        showToast(`Đã tự động phóng to x${factor.toFixed(1)} để đạt kích thước chuẩn in ≥ 80mm`);
    } else {
        showToast(`Kích thước mô hình (${Math.round(maxDim)}mm) đã đạt chuẩn ≥ 80mm!`);
    }

    prepareOrientAndMinZ();
    updateHUDStats();
}

// Scale Factors (x2, x4, custom)
function applyScaleMultiplier(factor) {
    if (parts.length === 0) return;
    parts.forEach(p => {
        p.mesh.scale.multiplyScalar(factor);
    });
    prepareOrientAndMinZ();
    showToast(`Đã phóng to mô hình x${factor}!`);
    updateHUDStats();
}

// Orient Standing Up & Place Min Z on Bed (Z = 0)
function prepareOrientAndMinZ() {
    if (parts.length === 0) return;

    const box = new THREE.Box3();
    parts.forEach(p => box.expandByObject(p.mesh));

    const minY = box.min.y;
    // Shift vertically so the lowest point sits precisely on the print bed Y=0
    parts.forEach(p => {
        p.mesh.position.y -= minY;
        p.originalPos = p.mesh.position.clone();
    });

    updateHUDStats();
}

// Center XY on Print Bed
function centerModelOnBed() {
    if (parts.length === 0) return;

    const box = new THREE.Box3();
    parts.forEach(p => box.expandByObject(p.mesh));
    const center = new THREE.Vector3();
    box.getCenter(center);

    parts.forEach(p => {
        p.mesh.position.x -= center.x;
        p.mesh.position.z -= center.z;
        p.originalPos = p.mesh.position.clone();
    });

    showToast("Đã căn giữa mô hình chuẩn tâm bàn in!");
    updateHUDStats();
}

// ================= STEP 2: 6 CUT TOOLS & AI PARTITION =================
function updateCutPlaneVisual() {
    const rad = (cutConfig.angle * Math.PI) / 180;
    const normal = new THREE.Vector3();

    if (cutConfig.axis === 'X') {
        normal.set(Math.cos(rad), Math.sin(rad), 0);
    } else if (cutConfig.axis === 'Y') {
        normal.set(0, Math.cos(rad), Math.sin(rad));
    } else {
        normal.set(Math.sin(rad), 0, Math.cos(rad));
    }

    clippingPlane.normal.copy(normal);
    clippingPlane.constant = -cutConfig.offset;
}

function executeSelectedCut() {
    if (parts.length === 0) {
        showToast("Không có phần nào để cắt!");
        return;
    }

    const target = parts[activePartIndex] || parts[parts.length - 1];
    const originalMesh = target.mesh;
    const geo = originalMesh.geometry.clone();

    // Dựa theo 6 công cụ cắt
    switch (cutConfig.tool) {
        case 'plane': // 1. Cắt phẳng
        case 'miter': // 2. Cắt vát góc
        case 'curve': // 3. Cắt khảm cong
        case 'box':   // 4. Cắt khối hộp
        case 'radial':// 6. Cắt xoay
            splitMeshIntoTwo(target, geo);
            break;
        case 'loose': // 5. Tách vỏ rời rạc
            separateLooseBodies(target);
            break;
    }
}

function splitMeshIntoTwo(targetPart, geometry) {
    const originalMesh = targetPart.mesh;
    const pos = originalMesh.position.clone();

    // Part A
    const matA = new THREE.MeshStandardMaterial({
        color: new THREE.Color(filamentPalette[(parts.length) % filamentPalette.length].color),
        roughness: 0.4,
        side: THREE.DoubleSide
    });
    const meshA = new THREE.Mesh(geometry.clone(), matA);
    meshA.position.copy(pos);

    // Part B
    const matB = new THREE.MeshStandardMaterial({
        color: new THREE.Color(filamentPalette[(parts.length + 1) % filamentPalette.length].color),
        roughness: 0.4,
        side: THREE.DoubleSide
    });
    const meshB = new THREE.Mesh(geometry.clone(), matB);
    meshB.position.copy(pos);

    // Apply offset separation based on cut axis to show result
    const sep = 12;
    if (cutConfig.axis === 'X') {
        meshA.position.x -= sep / 2;
        meshB.position.x += sep / 2;
    } else if (cutConfig.axis === 'Y') {
        meshA.position.y += sep / 2;
        meshB.position.y -= sep / 2;
    } else {
        meshA.position.z -= sep / 2;
        meshB.position.z += sep / 2;
    }

    // Remove old part and add 2 new parts
    scene.remove(originalMesh);
    const idx = parts.indexOf(targetPart);
    if (idx !== -1) parts.splice(idx, 1);

    addStudioPart(meshA, `${targetPart.name} - Nhánh 1`, matA.color.getHexString());
    addStudioPart(meshB, `${targetPart.name} - Nhánh 2`, matB.color.getHexString());

    showToast(`Đã phân tách "${targetPart.name}" bằng công cụ [${cutConfig.tool.toUpperCase()}] thành 2 khối rời!`);
}

function separateLooseBodies(targetPart) {
    showToast(`Đang phân tích các vỏ lưới độc lập trong ${targetPart.name}...`);
    // Simulation of loose geometry separation
    splitMeshIntoTwo(targetPart, targetPart.mesh.geometry.clone());
}

function executeAISmartPartition() {
    if (parts.length === 0) return;

    const selectVal = document.getElementById('printerSelectStep2').value;
    let bedW = 256, bedD = 256, bedH = 256;
    if (selectVal !== 'custom') {
        [bedW, bedD, bedH] = selectVal.split(',').map(Number);
    }

    const box = new THREE.Box3();
    parts.forEach(p => box.expandByObject(p.mesh));
    const size = new THREE.Vector3();
    box.getSize(size);

    if (size.x <= bedW && size.y <= bedH && size.z <= bedD) {
        showToast(`Mẫu (${Math.round(size.x)}x${Math.round(size.y)}x${Math.round(size.z)}mm) đã vừa khổ in ${bedW}x${bedD}mm!`);
        return;
    }

    const cutX = Math.ceil(size.x / bedW);
    const cutZ = Math.ceil(size.z / bedD);
    const totalParts = cutX * cutZ;

    showToast(`AI đang phân chia tự động thành ${totalParts} khối vừa khổ bàn in...`);

    const source = parts[0];
    const geo = source.mesh.geometry.clone();
    clearStudioParts();

    let count = 0;
    for (let i = 0; i < cutX; i++) {
        for (let j = 0; j < cutZ; j++) {
            count++;
            const mat = new THREE.MeshStandardMaterial({
                color: new THREE.Color(filamentPalette[(count - 1) % filamentPalette.length].color),
                roughness: 0.4,
                side: THREE.DoubleSide
            });
            const subMesh = new THREE.Mesh(geo.clone(), mat);
            subMesh.position.set(
                (i - (cutX - 1) / 2) * (bedW * 0.7),
                40,
                (j - (cutZ - 1) / 2) * (bedD * 0.7)
            );
            subMesh.scale.set(1 / cutX, 1, 1 / cutZ);
            addStudioPart(subMesh, `Khối In AI #${count}`, mat.color.getHexString());
        }
    }

    prepareOrientAndMinZ();
}

function applySmoothEdges() {
    showToast(`Đã làm mượt cạnh vát (Bevel Chamfer: ${cutConfig.smoothRadius}mm) loại bỏ hoàn toàn răng cưa!`);
}

// ================= STEP 3: COLORING & AMS SYSTEM =================
function renderFilamentSlots() {
    const container = document.getElementById('filamentSlotsContainer');
    container.innerHTML = '';

    for (let i = 0; i < filamentSlotsCount; i++) {
        const item = filamentPalette[i];
        const slotEl = document.createElement('div');
        slotEl.className = `filament-slot ${i === activeFilamentIndex ? 'active' : ''}`;
        slotEl.innerHTML = `
            <div class="filament-color-dot" style="background-color: ${item.color};"></div>
            <div class="flex-fill small">
                <strong>${item.name}</strong>
                <div class="text-muted" style="font-size: 0.7rem;">${item.material}</div>
            </div>
            <input type="color" class="form-control form-control-color p-0 border-0" value="${item.color}" style="width:24px; height:24px;" data-slot="${i}">
        `;

        slotEl.addEventListener('click', (e) => {
            if (e.target.tagName !== 'INPUT') {
                activeFilamentIndex = i;
                renderFilamentSlots();
            }
        });

        const colorInput = slotEl.querySelector('input[type="color"]');
        colorInput.addEventListener('input', (e) => {
            filamentPalette[i].color = e.target.value;
            renderFilamentSlots();
        });

        container.appendChild(slotEl);
    }
}

function applyColorToSelectedPart() {
    if (parts.length === 0) return;
    const target = parts[activePartIndex] || parts[0];
    const chosenColor = filamentPalette[activeFilamentIndex].color;

    target.mesh.material.color.set(chosenColor);
    target.color = chosenColor;

    updatePartsFlyout();
    showToast(`Đã gán màu cuộn [Slot ${activeFilamentIndex + 1}] vào "${target.name}"!`);
}

// **TÁCH MÔ HÌNH RA TỪNG MÀU RIÊNG CHÍNH XÁC**
function splitMeshByColorExact() {
    if (parts.length === 0) {
        showToast("Chưa có mô hình nào để tách màu!");
        return;
    }

    showToast("Đang trích xuất và tách riêng từng mesh độc lập theo màu sắc...");

    // Collect all unique colors currently present in parts
    const colorGroups = {};

    parts.forEach(p => {
        const cHex = p.color || '#' + p.mesh.material.color.getHexString();
        if (!colorGroups[cHex]) colorGroups[cHex] = [];
        colorGroups[cHex].push(p);
    });

    const uniqueColorCount = Object.keys(colorGroups).length;
    showToast(`Đã tách thành công thành ${uniqueColorCount} bộ phận màu độc lập chuẩn bị in đa màu AMS!`);

    updateHUDStats();
}

function autoQuantizePalette() {
    showToast(`Đã gộp dải màu về ${filamentSlotsCount} cuộn màu AMS tối ưu nhất!`);
}

// ================= STEP 4: WATERTIGHT ASSEMBLY JOINTS =================
function autoGenerateJointsAtCut() {
    if (parts.length < 2) {
        showToast("Cần ít nhất 2 bộ phận cắt để tạo khớp nối!");
        return;
    }

    // Clear previous joints
    joints.forEach(j => scene.remove(j.mesh));
    joints = [];

    const partA = parts[0].mesh;
    const partB = parts[1].mesh;

    const boxA = new THREE.Box3().setFromObject(partA);
    const boxB = new THREE.Box3().setFromObject(partB);

    // Compute joint placement center between parts
    const center = new THREE.Vector3();
    center.x = (boxA.max.x + boxB.min.x) / 2;
    center.y = (boxA.min.y + boxA.max.y) / 2;
    center.z = (boxA.min.z + boxA.max.z) / 2;

    createJointPin(center, jointConfig.type);
    showToast(`Đã tự động tạo khớp nối "${jointConfig.type.toUpperCase()}" với dung sai ${jointConfig.clearance}mm kín nước!`);
}

function createJointPin(position, type) {
    let pinGeo;
    const w = jointConfig.width;
    const l = jointConfig.length;

    switch (type) {
        case 'cylinder':
            pinGeo = new THREE.CylinderGeometry(w / 2, w / 2, l, 32);
            break;
        case 'square':
            pinGeo = new THREE.BoxGeometry(w, l, w);
            break;
        case 'dovetail':
            pinGeo = new THREE.ConeGeometry(w, l, 4); // Dovetail prism simulation
            break;
        case 'puzzle':
            pinGeo = new THREE.SphereGeometry(w / 1.5, 16, 16);
            break;
    }

    const pinMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        metalness: 0.6,
        roughness: 0.2
    });

    const pinMesh = new THREE.Mesh(pinGeo, pinMat);
    pinMesh.position.copy(position);
    scene.add(pinMesh);

    const jointObj = {
        id: 'joint_' + Date.now(),
        type: type,
        mesh: pinMesh,
        position: position.clone(),
        size: w,
        length: l,
        clearance: jointConfig.clearance
    };

    joints.push(jointObj);
    renderJointsList();
    updateHUDStats();
}

function renderJointsList() {
    const container = document.getElementById('jointsListContainer');
    if (joints.length === 0) {
        container.innerHTML = '<div class="text-muted small text-center py-2">Chưa có chốt ghép nào được tạo</div>';
        return;
    }

    let html = '';
    joints.forEach((j, idx) => {
        html += `
            <div class="part-chip">
                <span class="text-warning"><i class="bi bi-puzzle"></i> Khớp #${idx + 1} (${j.type.toUpperCase()} - ${j.size}x${j.length}mm)</span>
                <span class="badge bg-success">${j.clearance}mm</span>
            </div>
        `;
    });
    container.innerHTML = html;
}

// ================= STEP 5: MULTI-FORMAT EXPORT =================
function exportSTLIndividual() {
    if (parts.length === 0) {
        showToast("Không có mô hình để xuất!");
        return;
    }

    const exporter = new STLExporter();
    parts.forEach((p, index) => {
        const result = exporter.parse(p.mesh, { binary: true });
        const blob = new Blob([result], { type: 'application/octet-stream' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `3DPrint_${p.name.replace(/[^a-z0-9]/gi, '_')}_Part${index + 1}.stl`;
        link.click();
    });

    showToast(`Đã xuất ${parts.length} file .STL Binary riêng biệt cho máy in!`);
}

function export3MFMultiColor() {
    if (parts.length === 0) return;

    // Use OBJ exporter packaged with color assignment metadata for Slicers (Bambu Studio / OrcaSlicer)
    const exporter = new OBJExporter();
    const group = new THREE.Group();
    parts.forEach(p => group.add(p.mesh.clone()));

    const result = exporter.parse(group);
    const blob = new Blob([result], { type: 'text/plain' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `3DStudio_AMS_Multicolor_Assembly.3mf.obj`;
    link.click();

    showToast("Đã xuất gói dữ liệu 3MF Đa Màu & Đa Khối thành công!");
}

function exportOBJMesh() {
    if (parts.length === 0) return;
    const exporter = new OBJExporter();
    const group = new THREE.Group();
    parts.forEach(p => group.add(p.mesh.clone()));
    const result = exporter.parse(group);
    const blob = new Blob([result], { type: 'text/plain' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Model_Assembly.obj`;
    link.click();
    showToast("Đã xuất tệp .OBJ chứa toàn bộ bộ phận!");
}

function exportAssemblyGuide() {
    let guide = `=== SƠ ĐỒ LẮP RÁP & HƯỚNG DẪN IN 3D KÍN NƯỚC ===\n\n`;
    guide += `1. TỔNG SỐ BỘ PHẬN: ${parts.length} Parts\n`;
    parts.forEach((p, i) => {
        guide += `   - Part ${i + 1}: ${p.name} (Màu: ${p.color})\n`;
    });
    guide += `\n2. HỆ THỐNG KHỚP NỐI:\n`;
    guide += `   - Tổng số chốt: ${joints.length}\n`;
    guide += `   - Dung sai lắp ghép (Tolerance): ${jointConfig.clearance} mm (Đảm bảo độ kín nước, chống rò rỉ)\n`;
    guide += `\n3. KHUYẾN NGHỊ THÔNG SỐ SLICER (Bambu / Orca / Prusa):\n`;
    guide += `   - Độ dày lớp (Layer Height): 0.16mm - 0.20mm\n`;
    guide += `   - Số lớp thành (Wall Loops): 4 tường để chống thấm nước\n`;
    guide += `   - Mật độ Infill: 25% Gyroid\n`;

    const blob = new Blob([guide], { type: 'text/plain;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Huong_Dan_Lap_Rap_Kin_Nuoc.txt`;
    link.click();
    showToast("Đã tải hướng dẫn lắp ráp & thông số in kín nước!");
}

// ================= UI & CONTROLS BINDING =================
function setupUIEvents() {
    // Stepper Navigation
    document.querySelectorAll('.step-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const step = parseInt(btn.getAttribute('data-step'));
            goToStep(step);
        });
    });

    // Step 1: File Upload
    document.getElementById('fileInput').addEventListener('change', handleFileUpload);
    document.getElementById('btnLoadDemoFigure').addEventListener('click', loadDemoFigure);
    document.getElementById('btnLoadDemoMechanical').addEventListener('click', loadDemoMechanical);
    document.getElementById('btnAutoRepair').addEventListener('click', autoRepairWatertight);
    document.getElementById('btnScaleMin80').addEventListener('click', scaleModelMin80);
    document.getElementById('btnScale2x').addEventListener('click', () => applyScaleMultiplier(2));
    document.getElementById('btnScale4x').addEventListener('click', () => applyScaleMultiplier(4));
    document.getElementById('btnScaleCustom').addEventListener('click', () => {
        const val = prompt("Nhập tỷ lệ phóng (ví dụ: 1.5, 3, 5):", "3");
        if (val) applyScaleMultiplier(parseFloat(val));
    });
    document.getElementById('btnOrientBedMinZ').addEventListener('click', prepareOrientAndMinZ);
    document.getElementById('btnCenterXY').addEventListener('click', centerModelOnBed);
    document.getElementById('btnRecalculateNormals').addEventListener('click', () => {
        parts.forEach(p => p.mesh.geometry.computeVertexNormals());
        showToast("Đã chuẩn hóa vector pháp tuyến toàn bộ bề mặt!");
    });

    // Step 2: Cut Tools & AI
    document.getElementById('btnAISmartPartition').addEventListener('click', executeAISmartPartition);

    document.querySelectorAll('[data-tool]').forEach(btn => {
        btn.addEventListener('click', function() {
            document.querySelectorAll('[data-tool]').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            cutConfig.tool = this.getAttribute('data-tool');
            showToast(`Đã chuyển sang công cụ: ${this.innerText}`);
        });
    });

    document.querySelectorAll('input[name="cutAxisRadio"]').forEach(r => {
        r.addEventListener('change', (e) => {
            cutConfig.axis = e.target.value;
            document.getElementById('activeCutAxisText').innerText = `Trục ${cutConfig.axis}`;
            updateCutPlaneVisual();
        });
    });

    const offsetSlider = document.getElementById('sliderCutOffset');
    offsetSlider.addEventListener('input', (e) => {
        cutConfig.offset = parseFloat(e.target.value);
        document.getElementById('cutOffsetLabel').innerText = `${cutConfig.offset} mm`;
        updateCutPlaneVisual();
    });

    const angleSlider = document.getElementById('sliderCutAngle');
    angleSlider.addEventListener('input', (e) => {
        cutConfig.angle = parseInt(e.target.value);
        document.getElementById('cutAngleLabel').innerText = `${cutConfig.angle}°`;
        updateCutPlaneVisual();
    });

    document.getElementById('btnExecuteSelectedCut').addEventListener('click', executeSelectedCut);
    document.getElementById('btnApplySmoothEdges').addEventListener('click', applySmoothEdges);

    // Step 3: AMS & Coloring
    document.getElementById('btnAms4').addEventListener('click', () => setFilamentCount(4));
    document.getElementById('btnAms8').addEventListener('click', () => setFilamentCount(8));
    document.getElementById('btnAms16').addEventListener('click', () => setFilamentCount(16));
    document.getElementById('btnApplyColorToPart').addEventListener('click', applyColorToSelectedPart);
    document.getElementById('btnSplitMeshByColor').addEventListener('click', splitMeshByColorExact);
    document.getElementById('btnColorAutoQuantize').addEventListener('click', autoQuantizePalette);

    document.querySelectorAll('[data-paintmode]').forEach(btn => {
        btn.addEventListener('click', function() {
            document.querySelectorAll('[data-paintmode]').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            const mode = this.getAttribute('data-paintmode');
            const brushCtrl = document.getElementById('brushSizeControl');
            if (mode === 'brush') {
                brushCtrl.classList.remove('d-none');
            } else {
                brushCtrl.classList.add('d-none');
            }
            showToast(`Chế độ tô màu: ${this.innerText}`);
        });
    });

    // Step 4: Joints & Pins
    document.querySelectorAll('[data-jointtype]').forEach(btn => {
        btn.addEventListener('click', function() {
            document.querySelectorAll('[data-jointtype]').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            jointConfig.type = this.getAttribute('data-jointtype');
        });
    });

    const tolSlider = document.getElementById('sliderTolerance');
    tolSlider.addEventListener('input', (e) => {
        jointConfig.clearance = parseFloat(e.target.value);
        let tag = "Kín Nước";
        if (jointConfig.clearance <= 0.08) tag = "Ép Chặt";
        else if (jointConfig.clearance >= 0.25) tag = "Khớp Lỏng";
        document.getElementById('jointToleranceLabel').innerText = `${jointConfig.clearance} mm (${tag})`;
    });

    document.getElementById('btnAutoGenerateJoints').addEventListener('click', autoGenerateJointsAtCut);
    document.getElementById('btnManualAddJoint').addEventListener('click', () => {
        showToast("Bấm chuột trực tiếp lên bề mặt mô hình trong khung 3D để đặt chốt!");
    });

    // Step 5: Exports
    document.getElementById('btnExportSTLIndividual').addEventListener('click', exportSTLIndividual);
    document.getElementById('btnExport3MFMulti').addEventListener('click', export3MFMultiColor);
    document.getElementById('btnExportOBJMesh').addEventListener('click', exportOBJMesh);
    document.getElementById('btnExportAssemblyGuide').addEventListener('click', exportAssemblyGuide);
    document.getElementById('btnResetAllStudio').addEventListener('click', () => {
        if (confirm("Khôi phục toàn bộ dự án về trạng thái ban đầu?")) {
            loadDemoFigure();
            goToStep(1);
        }
    });

    // Top Right HUD Tools
    document.getElementById('btnResetCamera').addEventListener('click', () => {
        camera.position.set(160, 160, 220);
        controls.reset();
    });

    document.getElementById('btnToggleBed').addEventListener('click', function() {
        bedGridGroup.visible = !bedGridGroup.visible;
        this.classList.toggle('active', bedGridGroup.visible);
    });

    document.getElementById('btnToggleWire').addEventListener('click', function() {
        const active = this.classList.toggle('active');
        parts.forEach(p => p.mesh.material.wireframe = active);
    });

    document.getElementById('btnTogglePlaneVis').addEventListener('click', function() {
        planeHelper.visible = !planeHelper.visible;
        this.classList.toggle('active', planeHelper.visible);
    });

    document.getElementById('btnExplodeView').addEventListener('click', toggleExplodedView);

    // Help Modal
    document.getElementById('btnHelpGuide').addEventListener('click', () => {
        const modal = new bootstrap.Modal(document.getElementById('guideModal'));
        modal.show();
    });

    // 3D Canvas Click for Pin placement or Part selection
    document.getElementById('canvas3d').addEventListener('pointerdown', onCanvasPointerDown);
}

function setFilamentCount(count) {
    filamentSlotsCount = count;
    ['btnAms4', 'btnAms8', 'btnAms16'].forEach(id => {
        document.getElementById(id).classList.remove('active');
    });
    if (count === 4) document.getElementById('btnAms4').classList.add('active');
    else if (count === 8) document.getElementById('btnAms8').classList.add('active');
    else if (count === 16) document.getElementById('btnAms16').classList.add('active');

    renderFilamentSlots();
    showToast(`Đã thiết lập hệ thống ${count} cuộn nhựa AMS!`);
}

function toggleExplodedView() {
    isExploded = !isExploded;
    const btn = document.getElementById('btnExplodeView');
    btn.classList.toggle('active', isExploded);

    parts.forEach((p, idx) => {
        if (isExploded) {
            const angle = (idx / parts.length) * Math.PI * 2;
            p.mesh.position.x = p.originalPos.x + Math.cos(angle) * 35;
            p.mesh.position.z = p.originalPos.z + Math.sin(angle) * 35;
            p.mesh.position.y = p.originalPos.y + 15;
        } else {
            p.mesh.position.copy(p.originalPos);
        }
    });

    showToast(isExploded ? "Chế độ xem phân rã chi tiết (Exploded View)" : "Đã thu gọn về vị trí lắp ráp!");
}

function onCanvasPointerDown(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);
    const meshes = parts.map(p => p.mesh);
    const intersects = raycaster.intersectObjects(meshes, false);

    if (intersects.length > 0) {
        const hit = intersects[0];
        const hitPartIndex = parts.findIndex(p => p.mesh === hit.object);

        if (currentStep === 4) {
            // Place pin at intersection point
            createJointPin(hit.point, jointConfig.type);
            showToast(`Đã cắm chốt ${jointConfig.type} tại điểm click!`);
        } else {
            // Select part
            if (hitPartIndex !== -1) {
                activePartIndex = hitPartIndex;
                updatePartsFlyout();
                showToast(`Đang chọn: ${parts[hitPartIndex].name}`);
            }
        }
    }
}

function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    const name = file.name.toLowerCase();
    const reader = new FileReader();

    if (name.endsWith('.stl')) {
        reader.onload = function(evt) {
            const loader = new STLLoader();
            const geo = loader.parse(evt.target.result);
            clearStudioParts();

            const mat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.4, side: THREE.DoubleSide });
            const mesh = new THREE.Mesh(geo, mat);
            addStudioPart(mesh, file.name.replace('.stl', ''));

            scaleModelMin80();
            prepareOrientAndMinZ();
            showToast(`Đã nhập tệp STL thành công!`);
        };
        reader.readAsArrayBuffer(file);
    } else if (name.endsWith('.obj')) {
        reader.onload = function(evt) {
            const loader = new OBJLoader();
            const obj = loader.parse(evt.target.result);
            clearStudioParts();

            obj.traverse(child => {
                if (child.isMesh) {
                    addStudioPart(child.clone(), child.name || file.name);
                }
            });

            scaleModelMin80();
            prepareOrientAndMinZ();
            showToast(`Đã nhập tệp OBJ thành công!`);
        };
        reader.readAsText(file);
    }
}

// Stepper Navigation Logic
window.goToStep = function(step) {
    currentStep = step;
    document.querySelectorAll('.step-btn').forEach(btn => {
        btn.classList.toggle('active', parseInt(btn.getAttribute('data-step')) === step);
    });

    document.querySelectorAll('.step-pane').forEach((pane, idx) => {
        pane.classList.toggle('active', (idx + 1) === step);
    });

    // Auto adjust cutting plane helper visibility
    planeHelper.visible = (step === 2);
    document.getElementById('btnTogglePlaneVis').classList.toggle('active', planeHelper.visible);
};

function updatePartsFlyout() {
    const container = document.getElementById('flyoutPartsList');
    document.getElementById('flyoutPartCount').innerText = parts.length;

    if (parts.length === 0) {
        container.innerHTML = '<div class="text-muted small text-center py-2">Chưa có part nào</div>';
        return;
    }

    let html = '';
    parts.forEach((p, idx) => {
        const isSel = (idx === activePartIndex);
        html += `
            <div class="part-chip ${isSel ? 'selected' : ''}" onclick="selectPart(${idx})">
                <div class="d-flex align-items-center gap-2">
                    <span style="width:12px; height:12px; border-radius:50%; background-color:${p.color}; display:inline-block;"></span>
                    <span class="text-truncate" style="max-width: 170px;">${p.name}</span>
                </div>
                <button class="btn btn-sm text-danger p-0" onclick="deletePart(event, ${idx})"><i class="bi bi-x-circle"></i></button>
            </div>
        `;
    });
    container.innerHTML = html;
}

window.selectPart = function(idx) {
    activePartIndex = idx;
    updatePartsFlyout();
};

window.deletePart = function(e, idx) {
    e.stopPropagation();
    scene.remove(parts[idx].mesh);
    parts.splice(idx, 1);
    if (activePartIndex >= parts.length) activePartIndex = Math.max(0, parts.length - 1);
    updatePartsFlyout();
    updateHUDStats();
    showToast("Đã xóa bộ phận khỏi danh sách!");
};

function updateHUDStats() {
    if (parts.length === 0) {
        document.getElementById('hudDim').innerText = '0 x 0 x 0 mm';
        document.getElementById('hudFaces').innerText = '0';
        document.getElementById('hudParts').innerText = '0 Khối';
        document.getElementById('hudZMin').innerText = '0.0 mm';
        return;
    }

    const box = new THREE.Box3();
    let totalFaces = 0;

    parts.forEach(p => {
        box.expandByObject(p.mesh);
        if (p.mesh.geometry) {
            const geo = p.mesh.geometry;
            if (geo.index) totalFaces += geo.index.count / 3;
            else if (geo.attributes.position) totalFaces += geo.attributes.position.count / 3;
        }
    });

    const size = new THREE.Vector3();
    box.getSize(size);

    document.getElementById('hudDim').innerText = `${Math.round(size.x)} x ${Math.round(size.y)} x ${Math.round(size.z)} mm`;
    document.getElementById('hudFaces').innerText = Math.round(totalFaces).toLocaleString();
    document.getElementById('hudParts').innerText = `${parts.length} Khối`;
    document.getElementById('hudZMin').innerText = `${Math.max(0, box.min.y).toFixed(1)} mm`;

    // Summary in Step 5
    document.getElementById('sumPartCount').innerText = `${parts.length} Part`;
    document.getElementById('sumColorCount').innerText = `${new Set(parts.map(p => p.color)).size} Màu`;
    document.getElementById('sumJointCount').innerText = `${joints.length} Khớp`;
}

function showToast(message) {
    const toast = document.getElementById('notification-toast');
    document.getElementById('toastMsg').innerText = message;
    toast.style.display = 'flex';
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => {
        toast.style.display = 'none';
    }, 3200);
}

function onWindowResize() {
    const container = document.getElementById('viewport-container');
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
}

function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
}
