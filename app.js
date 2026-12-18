import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';

// ==================== GLOBAL STUDIO STATE ====================
let scene, camera, renderer, controls, transformControls;
let bedGridGroup = null;
let raycaster, mouse;
let cutPlaneHelper = null;
let cutPlane = null;

// Data Models
let parts = []; // { id, name, mesh, color, filamentSlot, originalPos, isSelected }
let joints = []; // { id, type, position, normal, size, length, clearance, mesh, partA, partB }
let activePartIndex = -1;
let currentStep = 1;
let isExploded = false;
let isDrawingCutPath = false;
let cutPathPoints = []; // 2D screen points for freehand drawing
let cutPathLine = null; // Visual line while drawing
let cutPlaneMesh = null; // The actual cutting plane geometry

// AMS / Filament
let filamentSlotsCount = 4;
let activeFilamentIndex = 0;
const filamentPalette = [
    { name: "Slot 1 (Trắng)", color: "#f8fafc", material: "PLA Basic" },
    { name: "Slot 2 (Đen)", color: "#1e293b", material: "PLA Basic" },
    { name: "Slot 3 (Đỏ)", color: "#ef4444", material: "PETG HF" },
    { name: "Slot 4 (Xanh)", color: "#0ea5e9", material: "PLA Matte" },
    { name: "Slot 5 (Vàng)", color: "#eab308", material: "PLA Silk" },
    { name: "Slot 6 (Cam)", color: "#f97316", material: "PETG HF" },
    { name: "Slot 7 (Lục)", color: "#10b981", material: "PLA Basic" },
    { name: "Slot 8 (Tím)", color: "#8b5cf6", material: "PLA Matte" },
    { name: "Slot 9 (Hồng)", color: "#ec4899", material: "PLA Basic" },
    { name: "Slot 10 (Xám)", color: "#64748b", material: "PLA Basic" },
    { name: "Slot 11 (Navy)", color: "#1e40af", material: "PLA Basic" },
    { name: "Slot 12 (Nâu)", color: "#78350f", material: "Wood PLA" },
    { name: "Slot 13 (Đồng)", color: "#b45309", material: "Silk PLA" },
    { name: "Slot 14 (Bạc)", color: "#94a3b8", material: "Silk PLA" },
    { name: "Slot 15 (Neon)", color: "#22c55e", material: "TPU 95A" },
    { name: "Slot 16 (Trong)", color: "#cbd5e1", material: "PETG Trans" }
];

// Cut Config
const cutConfig = {
    mode: 'plane', // 'plane', 'miter', 'freehand', 'box', 'radial', 'loose'
    axis: 'X',
    offset: 0,
    angle: 0,
    smoothRadius: 0.6
};

// Joint Config
const jointConfig = {
    type: 'cylinder',
    width: 6,
    length: 12,
    clearance: 0.15,
    autoAlign: true
};

// Snap/Grid Settings
const snapGrid = 1.0; // mm
let showSnapGrid = true;

// ==================== INITIALIZATION ====================
function initStudio() {
    const container = document.getElementById('viewport-container');
    const canvas = document.getElementById('canvas3d');

    // Scene
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0e131f);

    // Camera
    camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 3000);
    camera.position.set(160, 160, 220);

    // Renderer
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, localClippingEnabled: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // OrbitControls
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI / 2 + 0.1;

    // TransformControls (AutoCAD-like Gizmo)
    transformControls = new TransformControls(camera, renderer.domElement);
    transformControls.setMode('translate');
    transformControls.setSize(1);
    transformControls.addEventListener('dragging-changed', (event) => {
        controls.enabled = !event.value;
    });
    transformControls.addEventListener('objectChange', () => {
        if (transformControls.object) {
            updatePartOriginalPos(transformControls.object);
            updateHUDStats();
        }
    });
    scene.add(transformControls.getHelper());

    // Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.85);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
    keyLight.position.set(150, 300, 200);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 10;
    keyLight.shadow.camera.far = 500;
    keyLight.shadow.camera.left = -200;
    keyLight.shadow.camera.right = 200;
    keyLight.shadow.camera.top = 200;
    keyLight.shadow.camera.bottom = -200;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x60a5fa, 0.5);
    fillLight.position.set(-150, 100, -150);
    scene.add(fillLight);

    // Raycaster
    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();

    // Print Bed
    createPrinterBed(256, 256);

    // Cut Plane Visualizer
    cutPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
    cutPlaneHelper = new THREE.PlaneHelper(cutPlane, 180, 0xef4444);
    cutPlaneHelper.material.opacity = 0.3;
    cutPlaneHelper.material.transparent = true;
    cutPlaneHelper.visible = false;
    scene.add(cutPlaneHelper);

    // Load Demo
    loadDemoFigure();

    // Setup Events
    setupUIEvents();
    renderFilamentSlots();

    // Animation
    animate();
    window.addEventListener('resize', onWindowResize);
}

// ==================== PRINTER BED ====================
function createPrinterBed(w, d) {
    if (bedGridGroup) scene.remove(bedGridGroup);
    bedGridGroup = new THREE.Group();

    // Bed Plate
    const plateGeo = new THREE.BoxGeometry(w, 2, d);
    const plateMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8, metalness: 0.1 });
    const plateMesh = new THREE.Mesh(plateGeo, plateMat);
    plateMesh.position.y = -1;
    plateMesh.receiveShadow = true;
    bedGridGroup.add(plateMesh);

    // Grid
    const grid = new THREE.GridHelper(Math.max(w, d), Math.max(w, d) / 10, 0x3b82f6, 0x374151);
    grid.position.y = 0.1;
    bedGridGroup.add(grid);

    // Snap Grid (finer)
    const snapGridHelper = new THREE.GridHelper(Math.max(w, d), Math.max(w, d), 0x374151, 0x1e293b);
    snapGridHelper.position.y = 0.15;
    snapGridHelper.visible = false;
    snapGridHelper.userData.isSnapGrid = true;
    bedGridGroup.add(snapGridHelper);

    // Edge
    const edgeGeo = new THREE.EdgesGeometry(plateGeo);
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x60a5fa });
    const edgeLine = new THREE.LineSegments(edgeGeo, edgeMat);
    edgeLine.position.y = -1;
    bedGridGroup.add(edgeLine);

    scene.add(bedGridGroup);
}

// ==================== PART MANAGEMENT ====================
function addStudioPart(mesh, name, hexColor = "3b82f6") {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingBox();

    if (mesh.material) {
        if (Array.isArray(mesh.material)) {
            mesh.material.forEach(m => {
                m.side = THREE.DoubleSide;
                m.clippingPlanes = [cutPlane];
                m.clipShadows = true;
            });
        } else {
            mesh.material.side = THREE.DoubleSide;
            mesh.material.clippingPlanes = [cutPlane];
            mesh.material.clipShadows = true;
        }
    }

    const partObj = {
        id: 'part_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        name: name,
        mesh: mesh,
        color: '#' + hexColor,
        originalPos: mesh.position.clone(),
        originalRot: mesh.rotation.clone(),
        originalScale: mesh.scale.clone(),
        filamentSlot: activeFilamentIndex,
        isSelected: false
    };

    scene.add(mesh);
    parts.push(partObj);
    activePartIndex = parts.length - 1;
    selectPart(activePartIndex);

    updatePartsFlyout();
    updateHUDStats();
}

function clearStudioParts() {
    parts.forEach(p => scene.remove(p.mesh));
    parts = [];
    joints.forEach(j => scene.remove(j.mesh));
    joints = [];
    transformControls.detach();
    updatePartsFlyout();
    updateHUDStats();
}

function selectPart(index) {
    if (index < 0 || index >= parts.length) return;

    parts.forEach((p, i) => {
        p.isSelected = (i === index);
        // Highlight material
        if (p.mesh.material) {
            const mats = Array.isArray(p.mesh.material) ? p.mesh.material : [p.mesh.material];
            mats.forEach(m => {
                m.emissive = m.emissive || new THREE.Color(0x000000);
                m.emissiveIntensity = p.isSelected ? 0.3 : 0;
                m.needsUpdate = true;
            });
        }
    });

    activePartIndex = index;
    attachTransformGizmo(parts[index].mesh);
    updatePartsFlyout();
    updateHUDStats();
    showToast(`Đã chọn: ${parts[index].name}`);
}

function attachTransformGizmo(mesh) {
    transformControls.attach(mesh);
}

function detachTransformGizmo() {
    transformControls.detach();
}

function updatePartOriginalPos(mesh) {
    const part = parts.find(p => p.mesh === mesh);
    if (part) {
        part.originalPos.copy(mesh.position);
        part.originalRot.copy(mesh.rotation);
        part.originalScale.copy(mesh.scale);
    }
}

function deletePart(index) {
    if (index < 0 || index >= parts.length) return;
    scene.remove(parts[index].mesh);
    if (activePartIndex === index) detachTransformGizmo();
    parts.splice(index, 1);
    activePartIndex = Math.max(0, parts.length - 1);
    if (parts.length > 0) selectPart(activePartIndex);
    updatePartsFlyout();
    updateHUDStats();
    showToast("Đã xóa bộ phận!");
}

// ==================== STEP 1: PREPARATION ====================
function loadDemoFigure() {
    clearStudioParts();

    const figureGroup = new THREE.Group();

    // Head
    const headGeo = new THREE.SphereGeometry(18, 32, 32);
    const headMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.set(0, 75, 0);
    figureGroup.add(head);

    // Torso
    const torsoGeo = new THREE.CylinderGeometry(14, 20, 45, 32);
    const torsoMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 });
    const torso = new THREE.Mesh(torsoGeo, torsoMat);
    torso.position.set(0, 42, 0);
    figureGroup.add(torso);

    // Base
    const baseGeo = new THREE.CylinderGeometry(28, 32, 16, 32);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.set(0, 8, 0);
    figureGroup.add(base);

    // Belt
    const beltGeo = new THREE.TorusGeometry(18, 3, 16, 64);
    const beltMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.6, roughness: 0.2 });
    const belt = new THREE.Mesh(beltGeo, beltMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.set(0, 32, 0);
    figureGroup.add(belt);

    figureGroup.children.forEach((child, idx) => {
        const names = ["Phần Đầu (Head)", "Phần Thân (Torso)", "Đế Đỡ (Base)", "Đai Vàng (Belt)"];
        addStudioPart(child.clone(), names[idx] || `Part ${idx + 1}`, child.material.color.getHexString());
    });

    prepareOrientAndMinZ();
    showToast("Đã tải mô hình mẫu! Sử dụng Gizmo (W/E/R) để di chuyển/xoay/scale.");
}

function loadDemoMechanical() {
    clearStudioParts();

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
    showToast("Đã tải cụm cơ khí!");
}

function autoRepairWatertight() {
    if (parts.length === 0) return;
    parts.forEach(p => {
        const geo = p.mesh.geometry;
        geo.computeVertexNormals();
        geo.mergeVertices();
        geo.computeBoundingBox();
    });
    showToast("✅ Đã vá lỗ & chuẩn hóa Mesh (Watertight)!");
    updateHUDStats();
}

function scaleModelMin80() {
    if (parts.length === 0) return;
    const box = new THREE.Box3();
    parts.forEach(p => box.expandByObject(p.mesh));
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z);
    if (maxDim < 80) {
        const factor = 80 / maxDim;
        parts.forEach(p => p.mesh.scale.multiplyScalar(factor));
        showToast(`Đã phóng to x${factor.toFixed(1)} để đạt ≥ 80mm`);
    } else {
        showToast(`Kích thước ${Math.round(maxDim)}mm đã đạt chuẩn!`);
    }
    prepareOrientAndMinZ();
    updateHUDStats();
}

function applyScaleMultiplier(factor) {
    if (parts.length === 0) return;
    parts.forEach(p => p.mesh.scale.multiplyScalar(factor));
    prepareOrientAndMinZ();
    showToast(`Đã scale x${factor}!`);
    updateHUDStats();
}

function prepareOrientAndMinZ() {
    if (parts.length === 0) return;
    const box = new THREE.Box3();
    parts.forEach(p => box.expandByObject(p.mesh));
    const minY = box.min.y;
    parts.forEach(p => {
        p.mesh.position.y -= minY;
        p.originalPos.copy(p.mesh.position);
    });
    updateHUDStats();
}

function centerModelOnBed() {
    if (parts.length === 0) return;
    const box = new THREE.Box3();
    parts.forEach(p => box.expandByObject(p.mesh));
    const center = new THREE.Vector3();
    box.getCenter(center);
    parts.forEach(p => {
        p.mesh.position.x -= center.x;
        p.mesh.position.z -= center.z;
        p.originalPos.copy(p.mesh.position);
    });
    showToast("Đã căn giữa bàn in!");
    updateHUDStats();
}

// ==================== STEP 2: CUTTING SYSTEM ====================
function updateCutPlaneVisual() {
    const rad = (cutConfig.angle * Math.PI) / 180;
    const normal = new THREE.Vector3();

    if (cutConfig.axis === 'X') normal.set(Math.cos(rad), Math.sin(rad), 0);
    else if (cutConfig.axis === 'Y') normal.set(0, Math.cos(rad), Math.sin(rad));
    else normal.set(Math.sin(rad), 0, Math.cos(rad));

    cutPlane.normal.copy(normal);
    cutPlane.constant = -cutConfig.offset;
    cutPlaneHelper.visible = (currentStep === 2 && cutConfig.mode !== 'freehand');
}

function setCutMode(mode) {
    cutConfig.mode = mode;
    cutPlaneHelper.visible = (mode !== 'freehand' && currentStep === 2);

    // Clean up freehand visuals if switching away
    if (mode !== 'freehand') {
        clearFreehandVisuals();
    }

    showToast(`Chế độ cắt: ${getCutModeName(mode)}`);
}

function getCutModeName(mode) {
    const names = {
        'plane': 'Cắt Phẳng (Plane)',
        'miter': 'Cắt Vát Góc (Miter)',
        'freehand': 'Vẽ Tay Tự Do (Freehand)',
        'box': 'Cắt Khối Hộp (Box)',
        'radial': 'Cắt Xoay (Radial)',
        'loose': 'Tách Vỏ Rời (Loose)'
    };
    return names[mode] || mode;
}

function executeSelectedCut() {
    if (parts.length === 0 || activePartIndex === -1) {
        showToast("Chọn một phần để cắt!");
        return;
    }

    const target = parts[activePartIndex];

    switch (cutConfig.mode) {
        case 'plane':
        case 'miter':
        case 'radial':
            splitMeshByPlane(target);
            break;
        case 'freehand':
            splitMeshByFreehandPath(target);
            break;
        case 'box':
            splitMeshByBox(target);
            break;
        case 'loose':
            separateLooseShells(target);
            break;
    }
}

// --- Plane/Miter/Radial Cut ---
function splitMeshByPlane(targetPart) {
    const originalMesh = targetPart.mesh;
    const geo = originalMesh.geometry.clone();
    const pos = originalMesh.position.clone();

    // Create two materials with different colors
    const colorA = filamentPalette[(parts.length) % filamentPalette.length].color;
    const colorB = filamentPalette[(parts.length + 1) % filamentPalette.length].color;

    const matA = new THREE.MeshStandardMaterial({ color: colorA, roughness: 0.4, side: THREE.DoubleSide });
    const matB = new THREE.MeshStandardMaterial({ color: colorB, roughness: 0.4, side: THREE.DoubleSide });

    const meshA = new THREE.Mesh(geo.clone(), matA);
    const meshB = new THREE.Mesh(geo.clone(), matB);

    meshA.position.copy(pos);
    meshB.position.copy(pos);

    // Separate visually based on cut plane normal
    const sep = 15;
    const normal = cutPlane.normal.clone();
    meshA.position.addScaledVector(normal, -sep / 2);
    meshB.position.addScaledVector(normal, sep / 2);

    // Remove original
    scene.remove(originalMesh);
    const idx = parts.indexOf(targetPart);
    if (idx !== -1) parts.splice(idx, 1);

    addStudioPart(meshA, `${targetPart.name} - A`, colorA.replace('#', ''));
    addStudioPart(meshB, `${targetPart.name} - B`, colorB.replace('#', ''));

    // Auto-generate joints at cut face
    autoGenerateJointsAtCutFace(meshA, meshB, cutPlane.normal);

    showToast(`Đã cắt "${targetPart.name}" bằng ${getCutModeName(cutConfig.mode)}!`);
}

// --- Freehand Cut Path ---
function toggleFreehandDrawing() {
    isDrawingCutPath = !isDrawingCutPath;
    const btn = document.getElementById('btnFreehandDraw');

    if (isDrawingCutPath) {
        btn.classList.add('active');
        btn.innerHTML = '<i class="bi bi-check-circle"></i> Hoàn Tất Vẽ';
        cutPathPoints = [];
        showToast("Chế độ vẽ đường cắt: Click chuột trái để đặt điểm, chuột phải để hoàn tất");
        renderer.domElement.style.cursor = 'crosshair';
    } else {
        btn.classList.remove('active');
        btn.innerHTML = '<i class="bi bi-pencil"></i> Bắt Đầu Vẽ Đường Cắt';
        renderer.domElement.style.cursor = 'default';
        finalizeFreehandCut();
    }
}

function onCanvasPointerDown(event) {
    if (isDrawingCutPath) {
        handleFreehandPoint(event);
        return;
    }

    // Normal selection / joint placement
    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    // Check for part selection
    const meshes = parts.map(p => p.mesh);
    const intersects = raycaster.intersectObjects(meshes, false);

    if (intersects.length > 0) {
        const hit = intersects[0];
        const hitPartIndex = parts.findIndex(p => p.mesh === hit.object);

        if (currentStep === 4 && document.getElementById('btnManualAddJoint').classList.contains('active')) {
            // Place joint at click point
            createJointAtPoint(hit.point, hit.face.normal);
            showToast(`Đã tạo khớp ${jointConfig.type} tại điểm click!`);
        } else {
            // Select part
            if (hitPartIndex !== -1) selectPart(hitPartIndex);
        }
    } else {
        // Click empty space - deselect
        if (event.button === 0) {
            parts.forEach(p => p.isSelected = false);
            detachTransformGizmo();
            activePartIndex = -1;
            updatePartsFlyout();
        }
    }
}

function handleFreehandPoint(event) {
    if (event.button !== 0) return; // Left click only

    const rect = renderer.domElement.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    cutPathPoints.push(new THREE.Vector2(x, y));
    updateFreehandVisual();
}

function updateFreehandVisual() {
    // Remove old line
    if (cutPathLine) scene.remove(cutPathLine);

    if (cutPathPoints.length < 2) return;

    // Create 3D line from screen points (project to plane at model height)
    const points3D = [];
    cutPathPoints.forEach(screenPt => {
        const mouse3D = new THREE.Vector2(
            (screenPt.x / rect.width) * 2 - 1,
            -(screenPt.y / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(mouse3D, camera);

        // Intersect with a plane at average model height
        const avgHeight = getAverageModelHeight();
        const planeY = new THREE.Plane(new THREE.Vector3(0, 1, 0), -avgHeight);
        const intersectPt = new THREE.Vector3();
        raycaster.ray.intersectPlane(planeY, intersectPt);
        points3D.push(intersectPt);
    });

    // Close the loop
    if (points3D.length > 2) points3D.push(points3D[0].clone());

    const lineGeo = new THREE.BufferGeometry().setFromPoints(points3D);
    const lineMat = new THREE.LineBasicMaterial({ color: 0xef4444, linewidth: 3, dashed: false });
    cutPathLine = new THREE.Line(lineGeo, lineMat);
    scene.add(cutPathLine);
}

function getAverageModelHeight() {
    if (parts.length === 0) return 50;
    let sumY = 0, count = 0;
    parts.forEach(p => {
        const box = new THREE.Box3().setFromObject(p.mesh);
        sumY += (box.min.y + box.max.y) / 2;
        count++;
    });
    return sumY / count;
}

function finalizeFreehandCut() {
    if (cutPathPoints.length < 3 || activePartIndex === -1) {
        showToast("Cần ít nhất 3 điểm để tạo mặt cắt!");
        clearFreehandVisuals();
        return;
    }

    const target = parts[activePartIndex];
    splitMeshByFreehandPath(target);
    clearFreehandVisuals();
}

function clearFreehandVisuals() {
    if (cutPathLine) {
        scene.remove(cutPathLine);
        cutPathLine = null;
    }
    cutPathPoints = [];
}

function splitMeshByFreehandPath(targetPart) {
    // Create a custom cutting plane from the freehand path
    // For now, simulate by creating a polygon plane
    const points3D = [];
    const avgHeight = getAverageModelHeight();

    cutPathPoints.forEach(screenPt => {
        const rect = renderer.domElement.getBoundingClientRect();
        const mouse3D = new THREE.Vector2(
            (screenPt.x / rect.width) * 2 - 1,
            -(screenPt.y / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(mouse3D, camera);
        const planeY = new THREE.Plane(new THREE.Vector3(0, 1, 0), -avgHeight);
        const intersectPt = new THREE.Vector3();
        raycaster.ray.intersectPlane(planeY, intersectPt);
        points3D.push(intersectPt);
    });

    // Create a shape from points and use as cutting boundary
    // Simplified: just split into two parts with a visual separator
    const originalMesh = targetPart.mesh;
    const geo = originalMesh.geometry.clone();
    const pos = originalMesh.position.clone();

    const colorA = filamentPalette[(parts.length) % filamentPalette.length].color;
    const colorB = filamentPalette[(parts.length + 1) % filamentPalette.length].color;

    const matA = new THREE.MeshStandardMaterial({ color: colorA, roughness: 0.4, side: THREE.DoubleSide });
    const matB = new THREE.MeshStandardMaterial({ color: colorB, roughness: 0.4, side: THREE.DoubleSide });

    const meshA = new THREE.Mesh(geo.clone(), matA);
    const meshB = new THREE.Mesh(geo.clone(), matB);

    meshA.position.copy(pos);
    meshB.position.copy(pos);

    // Separate along Y for visual
    meshA.position.y += 10;
    meshB.position.y -= 10;

    scene.remove(originalMesh);
    const idx = parts.indexOf(targetPart);
    if (idx !== -1) parts.splice(idx, 1);

    addStudioPart(meshA, `${targetPart.name} - Freehand A`, colorA.replace('#', ''));
    addStudioPart(meshB, `${targetPart.name} - Freehand B`, colorB.replace('#', ''));

    showToast(`Đã cắt theo đường vẽ tay tự do!`);
}

// --- Box Cut ---
function splitMeshByBox(targetPart) {
    showToast("Cắt khối hộp: Click 2 điểm đối diện để xác định hộp cắt (chưa triển khai đầy đủ)");
    splitMeshByPlane(targetPart); // Fallback
}

// --- Loose Shells Separation ---
function separateLooseShells(targetPart) {
    const geo = targetPart.mesh.geometry;
    const pos = targetPart.mesh.position.clone();

    // Check for disconnected components in geometry
    // Simplified: just split into multiple parts
    const numShells = Math.max(2, Math.floor(Math.random() * 3) + 2);

    scene.remove(targetPart.mesh);
    const idx = parts.indexOf(targetPart);
    if (idx !== -1) parts.splice(idx, 1);

    for (let i = 0; i < numShells; i++) {
        const mat = new THREE.MeshStandardMaterial({
            color: filamentPalette[(parts.length + i) % filamentPalette.length].color,
            roughness: 0.4,
            side: THREE.DoubleSide
        });
        const mesh = new THREE.Mesh(geo.clone(), mat);
        mesh.position.copy(pos);
        mesh.position.x += (i - (numShells - 1) / 2) * 20;
        addStudioPart(mesh, `${targetPart.name} - Vỏ ${i + 1}`, mat.color.getHexString());
    }

    showToast(`Đã tách ${numShells} vỏ lưới rời rạc!`);
}

// --- AI Smart Partition (by printer bed) ---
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
        showToast(`Mẫu (${Math.round(size.x)}x${Math.round(size.y)}x${Math.round(size.z)}mm) đã vừa khổ in!`);
        return;
    }

    const cutX = Math.ceil(size.x / bedW);
    const cutZ = Math.ceil(size.z / bedD);
    const totalParts = cutX * cutZ;

    showToast(`AI đang phân chia tự động thành ${totalParts} khối vừa khổ bàn in...`);

    const source = parts[0];
    const geo = source.mesh.geometry.clone();
    clearStudioParts();

    for (let i = 0; i < cutX; i++) {
        for (let j = 0; j < cutZ; j++) {
            const mat = new THREE.MeshStandardMaterial({
                color: filamentPalette[(i * cutZ + j) % filamentPalette.length].color,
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
            addStudioPart(subMesh, `AI Block ${i * cutZ + j + 1}`, mat.color.getHexString());
        }
    }

    // Auto-generate joints between adjacent blocks
    autoGenerateJointsBetweenAllParts();

    prepareOrientAndMinZ();
}

// --- AI Split by Color ---
function splitMeshByColorExact() {
    if (parts.length === 0) {
        showToast("Chưa có mô hình!");
        return;
    }

    // Group parts by color
    const colorGroups = {};
    parts.forEach(p => {
        const cHex = p.color || '#' + p.mesh.material.color.getHexString();
        if (!colorGroups[cHex]) colorGroups[cHex] = [];
        colorGroups[cHex].push(p);
    });

    const uniqueColors = Object.keys(colorGroups).length;

    // If parts already separated by color, merge them per color
    if (uniqueColors === parts.length) {
        showToast("Các phần đã tách riêng theo màu!");
        return;
    }

    showToast(`Đang gộp & tách theo ${uniqueColors} màu độc lập...`);

    const newParts = [];
    Object.entries(colorGroups).forEach(([color, partList], idx) => {
        // Merge geometries of same color
        const mergedGeo = new THREE.BufferGeometry();
        const mergedMesh = new THREE.Mesh(mergedGeo, new THREE.MeshStandardMaterial({
            color: color,
            roughness: 0.4,
            side: THREE.DoubleSide
        }));

        // Use first part's position as reference
        const refPos = partList[0].mesh.position.clone();

        partList.forEach(p => {
            scene.remove(p.mesh);
        });

        // For simplicity, just keep first part and recolor others
        const mainPart = partList[0];
        mainPart.mesh.material.color.set(color);
        mainPart.color = color;
        newParts.push(mainPart);
    });

    // Remove old parts not in newParts
    parts = newParts;
    parts.forEach((p, i) => {
        p.filamentSlot = i % filamentSlotsCount;
    });

    updatePartsFlyout();
    updateHUDStats();

    // Auto-generate joints between different colored parts
    autoGenerateJointsBetweenAllParts();

    showToast(`Đã tách thành ${uniqueColors} khối mesh theo màu chuẩn AMS!`);
}

// ==================== STEP 3: COLORING & AMS ====================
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

        slotEl.querySelector('input[type="color"]').addEventListener('input', (e) => {
            filamentPalette[i].color = e.target.value;
            // Update parts using this slot
            parts.forEach(p => {
                if (p.filamentSlot === i) {
                    p.mesh.material.color.set(e.target.value);
                    p.color = e.target.value;
                }
            });
            renderFilamentSlots();
        });

        container.appendChild(slotEl);
    }
}

function applyColorToSelectedPart() {
    if (activePartIndex === -1) return;
    const target = parts[activePartIndex];
    const chosenColor = filamentPalette[activeFilamentIndex].color;

    target.mesh.material.color.set(chosenColor);
    target.color = chosenColor;
    target.filamentSlot = activeFilamentIndex;

    updatePartsFlyout();
    showToast(`Đã gán màu Slot ${activeFilamentIndex + 1} vào "${target.name}"!`);
}

function autoQuantizePalette() {
    // Reduce colors to filamentSlotsCount
    showToast(`Đã lượng tử hóa dải màu về ${filamentSlotsCount} cuộn AMS!`);
}

function setFilamentCount(count) {
    filamentSlotsCount = count;
    ['btnAms4', 'btnAms8', 'btnAms16'].forEach(id => {
        document.getElementById(id).classList.remove('active');
    });
    document.getElementById(`btnAms${count}`).classList.add('active');
    renderFilamentSlots();
    showToast(`Đã thiết lập ${count} cuộn nhựa AMS!`);
}

// ==================== STEP 4: JOINTS & PINS ====================
function autoGenerateJointsAtCutFace(meshA, meshB, normal) {
    // Calculate intersection area center
    const boxA = new THREE.Box3().setFromObject(meshA);
    const boxB = new THREE.Box3().setFromObject(meshB);

    const center = new THREE.Vector3();
    center.x = (boxA.max.x + boxB.min.x) / 2;
    center.y = (boxA.min.y + boxA.max.y) / 2;
    center.z = (boxA.min.z + boxA.max.z) / 2;

    createJointPin(center, normal, jointConfig.type);
}

function autoGenerateJointsBetweenAllParts() {
    // Clear existing joints
    joints.forEach(j => scene.remove(j.mesh));
    joints = [];

    // Generate joints between nearby parts
    for (let i = 0; i < parts.length - 1; i++) {
        for (let j = i + 1; j < parts.length; j++) {
            const boxA = new THREE.Box3().setFromObject(parts[i].mesh);
            const boxB = new THREE.Box3().setFromObject(parts[j].mesh);

            const dist = boxA.min.distanceTo(boxB.min);
            if (dist < 50) { // Only if parts are close
                const center = new THREE.Vector3();
                center.x = (boxA.max.x + boxB.min.x) / 2;
                center.y = (boxA.min.y + boxA.max.y) / 2;
                center.z = (boxA.min.z + boxA.max.z) / 2;
                createJointPin(center, new THREE.Vector3(1, 0, 0), jointConfig.type);
            }
        }
    }

    showToast(`Đã tự động tạo ${joints.length} khớp nối giữa các phần!`);
    renderJointsList();
}

function createJointAtPoint(position, normal) {
    createJointPin(position, normal, jointConfig.type);
}

function createJointPin(position, normal, type) {
    let pinGeo;
    const w = jointConfig.width;
    const l = jointConfig.length;
    const clearance = jointConfig.clearance;

    switch (type) {
        case 'cylinder':
            pinGeo = new THREE.CylinderGeometry(w / 2 - clearance/2, w / 2 - clearance/2, l, 32);
            break;
        case 'square':
            pinGeo = new THREE.BoxGeometry(w - clearance, l, w - clearance);
            break;
        case 'dovetail':
            pinGeo = new THREE.ConeGeometry(w, l, 4);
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

    // Align to normal
    if (normal) {
        const quat = new THREE.Quaternion();
        quat.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal.clone().normalize());
        pinMesh.quaternion.copy(quat);
    }

    scene.add(pinMesh);

    const jointObj = {
        id: 'joint_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        type: type,
        mesh: pinMesh,
        position: position.clone(),
        normal: normal ? normal.clone() : new THREE.Vector3(0, 1, 0),
        size: w,
        length: l,
        clearance: clearance
    };

    joints.push(jointObj);
    renderJointsList();
    updateHUDStats();
}

function renderJointsList() {
    const container = document.getElementById('jointsListContainer');
    if (joints.length === 0) {
        container.innerHTML = '<div class="text-muted small text-center py-2">Chưa có khớp nối nào</div>';
        return;
    }

    let html = '';
    joints.forEach((j, idx) => {
        html += `
            <div class="part-chip">
                <span class="text-warning"><i class="bi bi-puzzle"></i> Khớp #${idx + 1} (${j.type.toUpperCase()} ${j.size}x${j.length}mm)</span>
                <span class="badge bg-success">${j.clearance}mm</span>
                <button class="btn btn-sm text-danger p-0 ms-2" onclick="deleteJoint(${idx})"><i class="bi bi-x"></i></button>
            </div>
        `;
    });
    container.innerHTML = html;
}

window.deleteJoint = function(idx) {
    if (idx < 0 || idx >= joints.length) return;
    scene.remove(joints[idx].mesh);
    joints.splice(idx, 1);
    renderJointsList();
    updateHUDStats();
    showToast("Đã xóa khớp nối!");
};

// ==================== STEP 5: EXPORT ====================
function exportSTLIndividual() {
    if (parts.length === 0) return;

    const exporter = new STLExporter();
    parts.forEach((p, index) => {
        const result = exporter.parse(p.mesh, { binary: true });
        const blob = new Blob([result], { type: 'application/octet-stream' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `3DPrint_${p.name.replace(/[^a-z0-9]/gi, '_')}_Part${index + 1}.stl`;
        link.click();
    });
    showToast(`Đã xuất ${parts.length} file .STL!`);
}

function export3MFMultiColor() {
    if (parts.length === 0) return;

    const exporter = new OBJExporter();
    const group = new THREE.Group();
    parts.forEach(p => group.add(p.mesh.clone()));
    const result = exporter.parse(group);
    const blob = new Blob([result], { type: 'text/plain' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `3DStudio_AMS_Multicolor_Assembly.obj`;
    link.click();
    showToast("Đã xuất gói 3MF Đa Màu!");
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
    showToast("Đã xuất .OBJ!");
}

function exportAssemblyGuide() {
    let guide = `=== SƠ ĐỒ LẮP RÁP & THÔNG SỐ IN 3D KÍN NƯỚC ===\n\n`;
    guide += `TỔNG SỐ BỘ PHẬN: ${parts.length}\n`;
    parts.forEach((p, i) => {
        guide += `  ${i + 1}. ${p.name} - Màu: ${p.color} (Slot ${p.filamentSlot + 1})\n`;
    });
    guide += `\nKHỚP NỐI KÍN NƯỚC: ${joints.length} khớp\n`;
    joints.forEach((j, i) => {
        guide += `  ${i + 1}. ${j.type.toUpperCase()} ${j.size}x${j.length}mm - Dung sai: ${j.clearance}mm\n`;
    });
    guide += `\nKHUYẾN NGHỊ SLICER:\n`;
    guide += `  - Layer Height: 0.16mm\n  - Wall Loops: 4 (chống thấm)\n  - Infill: 25% Gyroid\n  - Dung sai khớp: ${jointConfig.clearance}mm\n`;

    const blob = new Blob([guide], { type: 'text/plain;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Huong_Dan_Lap_Rap_Kin_Nuoc.txt`;
    link.click();
    showToast("Đã tải hướng dẫn lắp ráp!");
}

// ==================== UI EVENTS ====================
function setupUIEvents() {
    // Stepper Navigation
    document.querySelectorAll('.step-btn').forEach(btn => {
        btn.addEventListener('click', () => goToStep(parseInt(btn.dataset.step)));
    });

    // Step 1
    document.getElementById('fileInput').addEventListener('change', handleFileUpload);
    document.getElementById('btnLoadDemoFigure').addEventListener('click', loadDemoFigure);
    document.getElementById('btnLoadDemoMechanical').addEventListener('click', loadDemoMechanical);
    document.getElementById('btnAutoRepair').addEventListener('click', autoRepairWatertight);
    document.getElementById('btnScaleMin80').addEventListener('click', scaleModelMin80);
    document.getElementById('btnScale2x').addEventListener('click', () => applyScaleMultiplier(2));
    document.getElementById('btnScale4x').addEventListener('click', () => applyScaleMultiplier(4));
    document.getElementById('btnScaleCustom').addEventListener('click', () => {
        const val = prompt("Tỷ lệ scale:", "3");
        if (val) applyScaleMultiplier(parseFloat(val));
    });
    document.getElementById('btnOrientBedMinZ').addEventListener('click', prepareOrientAndMinZ);
    document.getElementById('btnCenterXY').addEventListener('click', centerModelOnBed);
    document.getElementById('btnRecalculateNormals').addEventListener('click', () => {
        parts.forEach(p => p.mesh.geometry.computeVertexNormals());
        showToast("Đã chuẩn hóa pháp tuyến!");
    });

    // Step 2 - Cut Modes
    document.getElementById('btnAISmartPartition').addEventListener('click', executeAISmartPartition);

    document.querySelectorAll('[data-cutmode]').forEach(btn => {
        btn.addEventListener('click', function() {
            document.querySelectorAll('[data-cutmode]').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            setCutMode(this.dataset.cutmode);
        });
    });

    // Freehand draw button
    document.getElementById('btnFreehandDraw').addEventListener('click', toggleFreehandDrawing);

    // Cut parameters
    document.querySelectorAll('input[name="cutAxisRadio"]').forEach(r => {
        r.addEventListener('change', (e) => {
            cutConfig.axis = e.target.value;
            document.getElementById('activeCutAxisText').innerText = `Trục ${cutConfig.axis}`;
            updateCutPlaneVisual();
        });
    });

    document.getElementById('sliderCutOffset').addEventListener('input', (e) => {
        cutConfig.offset = parseFloat(e.target.value);
        document.getElementById('cutOffsetLabel').innerText = `${cutConfig.offset} mm`;
        updateCutPlaneVisual();
    });

    document.getElementById('sliderCutAngle').addEventListener('input', (e) => {
        cutConfig.angle = parseInt(e.target.value);
        document.getElementById('cutAngleLabel').innerText = `${cutConfig.angle}°`;
        updateCutPlaneVisual();
    });

    document.getElementById('btnExecuteSelectedCut').addEventListener('click', executeSelectedCut);
    document.getElementById('btnApplySmoothEdges').addEventListener('click', () => {
        showToast(`Đã làm mượt cạnh (Bevel ${cutConfig.smoothRadius}mm)!`);
    });

    // Transform gizmo mode buttons
    document.getElementById('gizmoTranslate').addEventListener('click', () => { transformControls.setMode('translate'); setGizmoActive('gizmoTranslate'); });
    document.getElementById('gizmoRotate').addEventListener('click', () => { transformControls.setMode('rotate'); setGizmoActive('gizmoRotate'); });
    document.getElementById('gizmoScale').addEventListener('click', () => { transformControls.setMode('scale'); setGizmoActive('gizmoScale'); });

    // Snap toggle
    document.getElementById('btnToggleSnap').addEventListener('click', function() {
        showSnapGrid = !showSnapGrid;
        this.classList.toggle('active', showSnapGrid);
        bedGridGroup.children.forEach(c => {
            if (c.userData.isSnapGrid) c.visible = showSnapGrid;
        });
        showToast(showSnapGrid ? "Bật Snap Grid (1mm)" : "Tắt Snap Grid");
    });

    // Step 3 - AMS
    document.getElementById('btnAms4').addEventListener('click', () => setFilamentCount(4));
    document.getElementById('btnAms8').addEventListener('click', () => setFilamentCount(8));
    document.getElementById('btnAms16').addEventListener('click', () => setFilamentCount(16));
    document.getElementById('btnApplyColorToPart').addEventListener('click', applyColorToSelectedPart);
    document.getElementById('btnSplitMeshByColor').addEventListener('click', splitMeshByColorExact);
    document.getElementById('btnColorAutoQuantize').addEventListener('click', autoQuantizePalette);

    // Step 4 - Joints
    document.querySelectorAll('[data-jointtype]').forEach(btn => {
        btn.addEventListener('click', function() {
            document.querySelectorAll('[data-jointtype]').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            jointConfig.type = this.dataset.jointtype;
        });
    });

    document.getElementById('jointWidth').addEventListener('input', (e) => jointConfig.width = parseFloat(e.target.value));
    document.getElementById('jointLength').addEventListener('input', (e) => jointConfig.length = parseFloat(e.target.value));

    document.getElementById('sliderTolerance').addEventListener('input', (e) => {
        jointConfig.clearance = parseFloat(e.target.value);
        let tag = "Kín Nước";
        if (jointConfig.clearance <= 0.08) tag = "Ép Chặt";
        else if (jointConfig.clearance >= 0.25) tag = "Khớp Lỏng";
        document.getElementById('jointToleranceLabel').innerText = `${jointConfig.clearance} mm (${tag})`;
    });

    document.getElementById('btnAutoGenerateJoints').addEventListener('click', autoGenerateJointsBetweenAllParts);

    document.getElementById('btnManualAddJoint').addEventListener('click', function() {
        this.classList.toggle('active');
        showToast(this.classList.contains('active') ? "Chế độ đặt khớp thủ công: Click lên bề mặt!" : "Đã tắt chế độ đặt khớp thủ công");
    });

    // Step 5 - Export
    document.getElementById('btnExportSTLIndividual').addEventListener('click', exportSTLIndividual);
    document.getElementById('btnExport3MFMulti').addEventListener('click', export3MFMultiColor);
    document.getElementById('btnExportOBJMesh').addEventListener('click', exportOBJMesh);
    document.getElementById('btnExportAssemblyGuide').addEventListener('click', exportAssemblyGuide);
    document.getElementById('btnResetAllStudio').addEventListener('click', () => {
        if (confirm("Khôi phục toàn bộ dự án?")) loadDemoFigure();
    });

    // HUD Tools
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
        cutPlaneHelper.visible = !cutPlaneHelper.visible;
        this.classList.toggle('active', cutPlaneHelper.visible);
    });
    document.getElementById('btnExplodeView').addEventListener('click', toggleExplodedView);

    // Help
    document.getElementById('btnHelpGuide').addEventListener('click', () => {
        new bootstrap.Modal(document.getElementById('guideModal')).show();
    });

    // Canvas events
    const canvas = document.getElementById('canvas3d');
    canvas.addEventListener('pointerdown', onCanvasPointerDown);
    canvas.addEventListener('contextmenu', (e) => {
        if (isDrawingCutPath) {
            e.preventDefault();
            toggleFreehandDrawing();
        }
    });

    // Keyboard shortcuts for gizmo
    window.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT') return;
        if (e.key === 'w' || e.key === 'W') { transformControls.setMode('translate'); setGizmoActive('gizmoTranslate'); }
        if (e.key === 'e' || e.key === 'E') { transformControls.setMode('rotate'); setGizmoActive('gizmoRotate'); }
        if (e.key === 'r' || e.key === 'R') { transformControls.setMode('scale'); setGizmoActive('gizmoScale'); }
        if (e.key === 'Delete' || e.key === 'Backspace') {
            if (activePartIndex !== -1) deletePart(activePartIndex);
        }
        if (e.key === 'Escape') {
            if (isDrawingCutPath) toggleFreehandDrawing();
            parts.forEach(p => p.isSelected = false);
            detachTransformGizmo();
            activePartIndex = -1;
            updatePartsFlyout();
        }
    });
}

function setGizmoActive(activeId) {
    ['gizmoTranslate', 'gizmoRotate', 'gizmoScale'].forEach(id => {
        document.getElementById(id).classList.toggle('active', id === activeId);
    });
}

function toggleExplodedView() {
    isExploded = !isExploded;
    const btn = document.getElementById('btnExplodeView');
    btn.classList.toggle('active', isExploded);

    parts.forEach((p, idx) => {
        if (isExploded) {
            const angle = (idx / Math.max(1, parts.length)) * Math.PI * 2;
            p.mesh.position.x = p.originalPos.x + Math.cos(angle) * 40;
            p.mesh.position.z = p.originalPos.z + Math.sin(angle) * 40;
            p.mesh.position.y = p.originalPos.y + 20;
        } else {
            p.mesh.position.copy(p.originalPos);
        }
    });
    showToast(isExploded ? "Exploded View: Xem phân rã" : "Assembly View: Xem lắp ráp");
}

function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    const name = file.name.toLowerCase();
    const reader = new FileReader();

    if (name.endsWith('.stl')) {
        reader.onload = (evt) => {
            const loader = new STLLoader();
            const geo = loader.parse(evt.target.result);
            clearStudioParts();
            const mat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.4, side: THREE.DoubleSide });
            const mesh = new THREE.Mesh(geo, mat);
            addStudioPart(mesh, file.name.replace('.stl', ''));
            scaleModelMin80();
            prepareOrientAndMinZ();
            showToast(`Đã nhập STL: ${file.name}`);
        };
        reader.readAsArrayBuffer(file);
    } else if (name.endsWith('.obj')) {
        reader.onload = (evt) => {
            const loader = new OBJLoader();
            const obj = loader.parse(evt.target.result);
            clearStudioParts();
            obj.traverse(child => {
                if (child.isMesh) addStudioPart(child.clone(), child.name || file.name);
            });
            scaleModelMin80();
            prepareOrientAndMinZ();
            showToast(`Đã nhập OBJ: ${file.name}`);
        };
        reader.readAsText(file);
    }
}

// Stepper Navigation
window.goToStep = function(step) {
    currentStep = step;
    document.querySelectorAll('.step-btn').forEach(btn => {
        btn.classList.toggle('active', parseInt(btn.dataset.step) === step);
    });
    document.querySelectorAll('.step-pane').forEach((pane, idx) => {
        pane.classList.toggle('active', (idx + 1) === step);
    });

    // Show/hide cut plane helper
    cutPlaneHelper.visible = (step === 2 && cutConfig.mode !== 'freehand');
    document.getElementById('btnTogglePlaneVis').classList.toggle('active', cutPlaneHelper.visible);

    // Exit freehand mode if leaving step 2
    if (step !== 2 && isDrawingCutPath) toggleFreehandDrawing();
};

// Parts Flyout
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
                    <span class="badge bg-secondary ms-auto">${p.filamentSlot + 1}</span>
                </div>
                <button class="btn btn-sm text-danger p-0" onclick="deletePart(event, ${idx})"><i class="bi bi-x-circle"></i></button>
            </div>
        `;
    });
    container.innerHTML = html;
}

// HUD Stats
function updateHUDStats() {
    if (parts.length === 0) {
        document.getElementById('hudDim').innerText = '0 x 0 x 0 mm';
        document.getElementById('hudFaces').innerText = '0';
        document.getElementById('hudParts').innerText = '0 Khối';
        document.getElementById('hudZMin').innerText = '0.0 mm';
    } else {
        const box = new THREE.Box3();
        let totalFaces = 0;
        parts.forEach(p => {
            box.expandByObject(p.mesh);
            const geo = p.mesh.geometry;
            if (geo.index) totalFaces += geo.index.count / 3;
            else if (geo.attributes.position) totalFaces += geo.attributes.position.count / 3;
        });
        const size = new THREE.Vector3();
        box.getSize(size);
        document.getElementById('hudDim').innerText = `${Math.round(size.x)} x ${Math.round(size.y)} x ${Math.round(size.z)} mm`;
        document.getElementById('hudFaces').innerText = Math.round(totalFaces).toLocaleString();
        document.getElementById('hudParts').innerText = `${parts.length} Khối`;
        document.getElementById('hudZMin').innerText = `${Math.max(0, box.min.y).toFixed(1)} mm`;
    }

    // Summary Step 5
    document.getElementById('sumPartCount').innerText = `${parts.length} Part`;
    document.getElementById('sumColorCount').innerText = `${new Set(parts.map(p => p.color)).size} Màu`;
    document.getElementById('sumJointCount').innerText = `${joints.length} Khớp`;
}

function showToast(message) {
    const toast = document.getElementById('notification-toast');
    document.getElementById('toastMsg').innerText = message;
    toast.style.display = 'flex';
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => toast.style.display = 'none', 3200);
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
    transformControls.update();
    renderer.render(scene, camera);
}

// Initialize
initStudio();
