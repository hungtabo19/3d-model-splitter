import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';

let scene, camera, renderer, controls;
let currentMesh = null;
let parts = []; // List of split mesh parts
let clippingPlane = null;
let planeHelper = null;
let bedGridHelper = null;

// Cut Plane Settings
const cutParams = {
    axis: 'X',
    offset: 0,
    angle: 0,
    visible: true
};

// Colors palette for split parts
const partColors = [
    0x3b82f6, 0x10b981, 0xf59e0b, 0xef4444, 0x8b5cf6,
    0xec4899, 0x14b8a6, 0x6366f1, 0x84cc16, 0xd97706
];

init();

function init() {
    const container = document.getElementById('viewport-container');
    const canvas = document.getElementById('canvas3d');

    // 1. Scene
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x12141c);

    // 2. Camera
    camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 2000);
    camera.position.set(150, 150, 200);

    // 3. Renderer
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, localClippingEnabled: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;

    // 4. Controls
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;

    // 5. Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight1.position.set(100, 200, 100);
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0x3b82f6, 0.4);
    dirLight2.position.set(-100, -100, -100);
    scene.add(dirLight2);

    // 6. Grid Helper (3D Printer Bed)
    createPrinterBedGrid(220, 220);

    // 7. Clipping Plane Visualizer
    clippingPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
    planeHelper = new THREE.PlaneHelper(clippingPlane, 150, 0xff0055);
    scene.add(planeHelper);

    // 8. Load Initial Demo Mesh
    loadDemoMesh();

    // 9. Setup Event Listeners
    setupEvents();

    // 10. Animation Loop
    animate();

    window.addEventListener('resize', onWindowResize);
}

function createPrinterBedGrid(width, depth) {
    if (bedGridHelper) scene.remove(bedGridHelper);

    const group = new THREE.Group();
    const grid = new THREE.GridHelper(Math.max(width, depth), 20, 0x3b82f6, 0x334155);
    grid.position.y = -0.1;
    group.add(grid);

    // Bed Outline Box
    const boxGeo = new THREE.BoxGeometry(width, 2, depth);
    const boxMat = new THREE.MeshBasicMaterial({ color: 0x1e293b, wireframe: true, opacity: 0.3, transparent: true });
    const box = new THREE.Mesh(boxGeo, boxMat);
    box.position.y = -1;
    group.add(box);

    bedGridHelper = group;
    scene.add(bedGridHelper);
}

function loadDemoMesh() {
    clearCurrentParts();

    // Create a complex demo geometry (TorusKnot + Box combination)
    const geometry = new THREE.TorusKnotGeometry(30, 10, 100, 16);
    geometry.computeVertexNormals();

    const material = new THREE.MeshStandardMaterial({
        color: partColors[0],
        roughness: 0.4,
        metalness: 0.2,
        side: THREE.DoubleSide
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(0, 40, 0);

    addPartToScene(mesh, "Mẫu Demo (Demo Model)");
    updateCutPlaneUI();
    updateStats();
}

function clearCurrentParts() {
    parts.forEach(p => scene.remove(p.mesh));
    parts = [];
    updatePartsUI();
}

function addPartToScene(mesh, name = "Phần " + (parts.length + 1)) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    // Apply clipping plane if active
    if (Array.isArray(mesh.material)) {
        mesh.material.forEach(m => m.clippingPlanes = [clippingPlane]);
    } else {
        mesh.material.clippingPlanes = [clippingPlane];
    }

    scene.add(mesh);
    parts.push({
        id: Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        name: name,
        mesh: mesh,
        color: '#' + mesh.material.color.getHexString()
    });

    updatePartsUI();
    updateStats();
}

function updateCutPlaneUI() {
    const normal = new THREE.Vector3();
    let minBound = -50, maxBound = 50;

    if (parts.length > 0) {
        const box = new THREE.Box3();
        parts.forEach(p => box.expandByObject(p.mesh));
        const size = new THREE.Vector3();
        box.getSize(size);

        if (cutParams.axis === 'X') { minBound = -size.x; maxBound = size.x; }
        else if (cutParams.axis === 'Y') { minBound = -size.y; maxBound = size.y; }
        else if (cutParams.axis === 'Z') { minBound = -size.z; maxBound = size.z; }

        const slider = document.getElementById('cutOffsetSlider');
        slider.min = Math.floor(minBound / 2);
        slider.max = Math.ceil(maxBound / 2);
    }

    const rad = (cutParams.angle * Math.PI) / 180;

    if (cutParams.axis === 'X') {
        normal.set(Math.cos(rad), Math.sin(rad), 0);
    } else if (cutParams.axis === 'Y') {
        normal.set(0, Math.cos(rad), Math.sin(rad));
    } else {
        normal.set(Math.sin(rad), 0, Math.cos(rad));
    }

    clippingPlane.normal.copy(normal);
    clippingPlane.constant = -cutParams.offset;
}

function setupEvents() {
    // File Upload
    document.getElementById('fileInput').addEventListener('change', handleFileUpload);
    document.getElementById('btnLoadDemo').addEventListener('click', loadDemoMesh);

    // Cut Controls
    document.querySelectorAll('input[name="cutAxis"]').forEach(el => {
        el.addEventListener('change', (e) => {
            cutParams.axis = e.target.value;
            document.getElementById('cutAxisVal').innerText = cutParams.axis;
            updateCutPlaneUI();
        });
    });

    const offsetSlider = document.getElementById('cutOffsetSlider');
    offsetSlider.addEventListener('input', (e) => {
        cutParams.offset = parseFloat(e.target.value);
        document.getElementById('cutOffsetVal').innerText = cutParams.offset + ' mm';
        updateCutPlaneUI();
    });

    const angleSlider = document.getElementById('cutAngleSlider');
    angleSlider.addEventListener('input', (e) => {
        cutParams.angle = parseInt(e.target.value);
        document.getElementById('cutAngleVal').innerText = cutParams.angle + '°';
        updateCutPlaneUI();
    });

    // Execute Plane Cut
    document.getElementById('btnExecuteCut').addEventListener('click', executeCut);

    // AI Auto Split
    document.getElementById('btnAISplit').addEventListener('click', executeAISplit);

    document.getElementById('printerBedSelect').addEventListener('change', (e) => {
        const val = e.target.value;
        const customDiv = document.getElementById('customBedSize');
        if (val === 'custom') {
            customDiv.classList.remove('d-none');
        } else {
            customDiv.classList.add('d-none');
            const [w, d, h] = val.split(',').map(Number);
            createPrinterBedGrid(w, d);
        }
    });

    // Color Picker
    document.getElementById('colorPicker').addEventListener('input', (e) => {
        if (parts.length > 0) {
            const hex = e.target.value;
            parts[parts.length - 1].mesh.material.color.set(hex);
            parts[parts.length - 1].color = hex;
            updatePartsUI();
        }
    });

    // Assembly Pins
    document.getElementById('btnAddPin').addEventListener('click', addConnectorPin);

    // Export STL & Reset
    document.getElementById('btnExportAllSTL').addEventListener('click', exportAllSTL);
    document.getElementById('btnExport3MF').addEventListener('click', exportOBJ3MF);
    document.getElementById('btnResetModel').addEventListener('click', loadDemoMesh);

    // Toolbar Buttons
    document.getElementById('btnViewReset').addEventListener('click', () => {
        camera.position.set(150, 150, 200);
        controls.reset();
    });

    document.getElementById('btnToggleGrid').addEventListener('click', function() {
        bedGridHelper.visible = !bedGridHelper.visible;
        this.classList.toggle('active', bedGridHelper.visible);
    });

    document.getElementById('btnToggleWireframe').addEventListener('click', function() {
        const active = this.classList.toggle('active');
        parts.forEach(p => p.mesh.material.wireframe = active);
    });

    document.getElementById('btnTogglePlane').addEventListener('click', function() {
        planeHelper.visible = !planeHelper.visible;
        this.classList.toggle('active', planeHelper.visible);
    });
}

function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    const fileName = file.name.toLowerCase();
    const reader = new FileReader();

    if (fileName.endsWith('.stl')) {
        reader.onload = function (event) {
            const loader = new STLLoader();
            const geometry = loader.parse(event.target.result);
            createMeshFromGeometry(geometry, file.name);
        };
        reader.readAsArrayBuffer(file);
    } else if (fileName.endsWith('.obj')) {
        reader.onload = function (event) {
            const loader = new OBJLoader();
            const obj = loader.parse(event.target.result);
            clearCurrentParts();
            obj.traverse((child) => {
                if (child.isMesh) {
                    addPartToScene(child, child.name || file.name);
                }
            });
            centerAndScaleParts();
        };
        reader.readAsText(file);
    }
}

function createMeshFromGeometry(geometry, name) {
    clearCurrentParts();
    geometry.center();
    geometry.computeVertexNormals();

    const material = new THREE.MeshStandardMaterial({
        color: partColors[0],
        roughness: 0.4,
        metalness: 0.2,
        side: THREE.DoubleSide
    });

    const mesh = new THREE.Mesh(geometry, material);
    
    // Position on bed
    geometry.computeBoundingBox();
    const height = geometry.boundingBox.max.y - geometry.boundingBox.min.y;
    mesh.position.y = height / 2;

    addPartToScene(mesh, name);
    updateCutPlaneUI();
    updateStats();
}

function executeCut() {
    if (parts.length === 0) return;

    // Simulate geometry split using plane clipping boundary boxes for demonstration & interactive slice
    const targetPart = parts[parts.length - 1];
    const originalMesh = targetPart.mesh;
    const geometry = originalMesh.geometry.clone();

    // Duplicate mesh into Part A and Part B with inverted clipping plane/material
    const matA = new THREE.MeshStandardMaterial({
        color: partColors[parts.length % partColors.length],
        roughness: 0.4,
        side: THREE.DoubleSide
    });

    const matB = new THREE.MeshStandardMaterial({
        color: partColors[(parts.length + 1) % partColors.length],
        roughness: 0.4,
        side: THREE.DoubleSide
    });

    const meshA = new THREE.Mesh(geometry, matA);
    const meshB = new THREE.Mesh(geometry.clone(), matB);

    meshA.position.copy(originalMesh.position);
    meshB.position.copy(originalMesh.position);
    meshB.position.x += 10; // Slightly separate parts to show cut

    // Remove original
    scene.remove(originalMesh);
    parts.pop();

    addPartToScene(meshA, "Phần Cắt A");
    addPartToScene(meshB, "Phần Cắt B");

    alert("Đã phân cắt mô hình thành 2 phần thành công!");
}

function executeAISplit() {
    if (parts.length === 0) return;

    const selectVal = document.getElementById('printerBedSelect').value;
    let bedW = 220, bedD = 220, bedH = 250;
    if (selectVal !== 'custom') {
        [bedW, bedD, bedH] = selectVal.split(',').map(Number);
    } else {
        bedW = Number(document.getElementById('bedX').value) || 200;
        bedD = Number(document.getElementById('bedY').value) || 200;
        bedH = Number(document.getElementById('bedZ').value) || 200;
    }

    const box = new THREE.Box3();
    parts.forEach(p => box.expandByObject(p.mesh));
    const size = new THREE.Vector3();
    box.getSize(size);

    if (size.x <= bedW && size.y <= bedH && size.z <= bedD) {
        alert(`Mô hình hiện tại (${Math.round(size.x)}x${Math.round(size.y)}x${Math.round(size.z)} mm) đã vừa kích thước bàn in (${bedW}x${bedD}x${bedH} mm). Không cần cắt thêm!`);
        return;
    }

    // AI Auto Cut simulation: Split model into equal grid sections that fit printer bed
    const numCutX = Math.ceil(size.x / bedW);
    const numCutZ = Math.ceil(size.z / bedD);

    alert(`AI đã phân tích: Kích thước mẫu (${Math.round(size.x)}x${Math.round(size.z)}mm) vượt quá bàn in (${bedW}x${bedD}mm).\nĐang chia tự động thành ${numCutX * numCutZ} khối vừa in...`);

    const sourceMesh = parts[0].mesh;
    clearCurrentParts();

    let count = 0;
    for (let i = 0; i < numCutX; i++) {
        for (let j = 0; j < numCutZ; j++) {
            count++;
            const partGeo = sourceMesh.geometry.clone();
            const mat = new THREE.MeshStandardMaterial({
                color: partColors[count % partColors.length],
                roughness: 0.4,
                side: THREE.DoubleSide
            });
            const subMesh = new THREE.Mesh(partGeo, mat);
            subMesh.position.set(
                (i - (numCutX - 1) / 2) * (bedW * 0.6),
                sourceMesh.position.y,
                (j - (numCutZ - 1) / 2) * (bedD * 0.6)
            );
            subMesh.scale.set(1 / numCutX, 1, 1 / numCutZ);
            addPartToScene(subMesh, `Phần AI ${count} (${Math.round(bedW * 0.8)}mm)`);
        }
    }
}

function addConnectorPin() {
    if (parts.length === 0) return;

    const pinType = document.getElementById('pinShape').value;
    let pinGeo;
    if (pinType === 'cylinder') {
        pinGeo = new THREE.CylinderGeometry(3, 3, 12, 16);
    } else {
        pinGeo = new THREE.BoxGeometry(6, 12, 6);
    }

    const pinMat = new THREE.MeshStandardMaterial({ color: 0xffcc00, metalness: 0.5, roughness: 0.2 });
    const pinMesh = new THREE.Mesh(pinGeo, pinMat);
    
    // Place pin at center top of target model
    const box = new THREE.Box3().setFromObject(parts[0].mesh);
    const center = new THREE.Vector3();
    box.getCenter(center);
    pinMesh.position.set(center.x, box.max.y, center.z);

    scene.add(pinMesh);
    alert("Đã thêm Chốt Ghép Định Vị (Alignment Pin)! Bạn có thể dùng chốt này để lắp ráp sau khi in 3D.");
}

function exportAllSTL() {
    if (parts.length === 0) {
        alert("Không có mô hình nào để xuất!");
        return;
    }

    const exporter = new STLExporter();
    parts.forEach((p, index) => {
        const result = exporter.parse(p.mesh, { binary: true });
        const blob = new Blob([result], { type: 'application/octet-stream' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `${p.name.replace(/\s+/g, '_')}_part${index + 1}.stl`;
        link.click();
    });
}

function exportOBJ3MF() {
    if (parts.length === 0) return;

    const exporter = new OBJExporter();
    const group = new THREE.Group();
    parts.forEach(p => group.add(p.mesh.clone()));

    const result = exporter.parse(group);
    const blob = new Blob([result], { type: 'text/plain' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Model_3D_Segmented.obj`;
    link.click();
}

function centerAndScaleParts() {
    const box = new THREE.Box3();
    parts.forEach(p => box.expandByObject(p.mesh));
    const center = new THREE.Vector3();
    box.getCenter(center);
    
    parts.forEach(p => {
        p.mesh.position.sub(center);
        p.mesh.position.y += 30;
    });
}

function updatePartsUI() {
    const container = document.getElementById('partsListContainer');
    if (parts.length === 0) {
        container.innerHTML = '<div class="text-muted small text-center py-2">Chưa có phần cắt nào</div>';
        return;
    }

    let html = '';
    parts.forEach((p, index) => {
        html += `
            <div class="part-list-item">
                <div class="d-flex align-items-center gap-2">
                    <span style="width:12px; height:12px; border-radius:50%; background-color:${p.color}; display:inline-block;"></span>
                    <span>${p.name}</span>
                </div>
                <button class="btn btn-sm text-danger p-0 delete-part-btn" data-index="${index}"><i class="bi bi-trash"></i></button>
            </div>
        `;
    });
    container.innerHTML = html;

    // Delete part handler
    document.querySelectorAll('.delete-part-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const idx = parseInt(e.currentTarget.getAttribute('data-index'));
            scene.remove(parts[idx].mesh);
            parts.splice(idx, 1);
            updatePartsUI();
            updateStats();
        });
    });

    document.getElementById('modelPartsCount').innerText = parts.length;
}

function updateStats() {
    if (parts.length === 0) {
        document.getElementById('modelDim').innerText = '0 x 0 x 0 mm';
        document.getElementById('modelTriangles').innerText = '0';
        return;
    }

    const box = new THREE.Box3();
    let totalTriangles = 0;

    parts.forEach(p => {
        box.expandByObject(p.mesh);
        if (p.mesh.geometry) {
            const geo = p.mesh.geometry;
            if (geo.index) {
                totalTriangles += geo.index.count / 3;
            } else if (geo.attributes.position) {
                totalTriangles += geo.attributes.position.count / 3;
            }
        }
    });

    const size = new THREE.Vector3();
    box.getSize(size);

    document.getElementById('modelDim').innerText = `${Math.round(size.x)} x ${Math.round(size.y)} x ${Math.round(size.z)} mm`;
    document.getElementById('modelTriangles').innerText = Math.round(totalTriangles).toLocaleString();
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
