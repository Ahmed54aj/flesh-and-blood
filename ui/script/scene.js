import * as THREE from 'three';

const W = 0.7, H = 0.98, T = 0.012;
const MAT_TOP = 0.1;
const PITCH = { 0: '#6b6358', 1: '#a3202a', 2: '#c9a227', 3: '#2f5d8a' };
const PREVIEW_POSITION = new THREE.Vector3(0, 2.2, 0.3);
const PREVIEW_SCALE = new THREE.Vector3(4, 4, 4);
const PREVIEW_ROTATION = new THREE.Euler(0.95, 0, 0);
const D20_RADIUS = 0.68;
const D20_REST_Y = D20_RADIUS * 0.85;
const PITCH_ZONE_WIDTH = 1.32;
const PITCH_ZONE_HEIGHT = 1.5;
const D20_TEXTURE_FACES = [
  [0.08, 1, 0.81, 0.10], [0.28, 1, 0.81, 0.10], [0.48, 1, 0.81, 0.10], [0.68, 1, 0.81, 0.10], [0.88, 1, 0.81, 0.10],
  [0.10, 0.81, 0.625, 0.105], [0.34, 0.81, 0.625, 0.105], [0.56, 0.81, 0.625, 0.105], [0.80, 0.81, 0.625, 0.105],
  [0.10, 0.625, 0.438, 0.105], [0.35, 0.625, 0.438, 0.105], [0.57, 0.625, 0.438, 0.105], [0.80, 0.625, 0.438, 0.105],
  [0.10, 0.438, 0.246, 0.105], [0.32, 0.438, 0.246, 0.105], [0.57, 0.438, 0.246, 0.105], [0.80, 0.438, 0.246, 0.105],
  [0.07, 0.246, 0.062, 0.10], [0.32, 0.246, 0.062, 0.10], [0.57, 0.246, 0.062, 0.10],
];
const geo = new THREE.BoxGeometry(W, T, H); // lies flat; +y is the face, text reads toward +z

function d20NumberTexture(number) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  context.fillStyle = '#c91017';
  context.beginPath();
  context.arc(64, 64, 48, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = '#7d080d';
  context.lineWidth = 5;
  context.stroke();
  context.fillStyle = '#fff2dd';
  context.font = 'bold 52px Georgia, serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(String(number), 64, 66);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createD20(normalMap, roughnessMap) {
  const sourceGeometry = new THREE.IcosahedronGeometry(D20_RADIUS, 0);
  const geometry = sourceGeometry.index ? sourceGeometry.toNonIndexed() : sourceGeometry;
  const uvs = geometry.attributes.uv;
  D20_TEXTURE_FACES.forEach(([centerX, topY, bottomY, halfWidth], face) => {
    const firstVertex = face * 3;
    uvs.setXY(firstVertex, centerX, topY);
    uvs.setXY(firstVertex + 1, centerX - halfWidth, bottomY);
    uvs.setXY(firstVertex + 2, centerX + halfWidth, bottomY);
  });
  uvs.needsUpdate = true;
  const mesh = new THREE.Group();
  const body = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({
    color: '#c91017',
    metalness: 0.12,
    roughness: 0.34,
    normalMap,
    normalScale: new THREE.Vector2(0.2, 0.2),
    roughnessMap,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    flatShading: true,
  }));
  mesh.add(body);
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color: '#57090c' }),
  );
  mesh.add(edges);

  const normals = [];
  const vertices = geometry.attributes.position;
  for (let face = 0; face < 20; face++) {
    const first = new THREE.Vector3().fromBufferAttribute(vertices, face * 3);
    const second = new THREE.Vector3().fromBufferAttribute(vertices, face * 3 + 1);
    const third = new THREE.Vector3().fromBufferAttribute(vertices, face * 3 + 2);
    const center = first.clone().add(second).add(third).multiplyScalar(1 / 3);
    const normal = center.clone().normalize();
    normals.push(normal);

    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.36, 0.36),
      new THREE.MeshBasicMaterial({
        map: d20NumberTexture(face + 1),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    label.position.copy(center).multiplyScalar(1.015);
    label.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    mesh.add(label);
  }
  return { mesh, normals };
}

function canvasTex(draw) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 358;
  draw(c.getContext('2d'), c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function wrap(g, text, x, y, maxW, lh) {
  let line = '';
  for (const word of text.split(' ')) {
    const test = line ? `${line} ${word}` : word;
    if (g.measureText(test).width > maxW && line) { g.fillText(line, x, y); y += lh; line = word; }
    else line = test;
  }
  g.fillText(line, x, y);
}

const backTex = canvasTex((g, w, h) => {
  g.fillStyle = '#1a1512'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#a3202a'; g.lineWidth = 6; g.strokeRect(14, 14, w - 28, h - 28);
  g.beginPath(); g.arc(w / 2, h / 2, 44, 0, Math.PI * 2); g.stroke();
});

const faceCache = new Map();
function faceTex({ name, pitch = 0, label }) {
  const key = `${name}|${pitch}|${label}`;
  if (!faceCache.has(key)) faceCache.set(key, canvasTex((g, w, h) => {
    g.fillStyle = '#eadfc8'; g.fillRect(0, 0, w, h);
    g.fillStyle = PITCH[pitch]; g.fillRect(0, 0, w, 54);
    g.fillStyle = '#14110f'; g.font = '600 26px Georgia, serif'; g.textAlign = 'center';
    wrap(g, name, w / 2, 110, w - 36, 30);
    g.font = 'italic 20px Georgia, serif'; g.fillStyle = '#5a4f42';
    g.fillText(label || (pitch ? `Pitch ${pitch}` : ''), w / 2, h - 28);
  }));
  return faceCache.get(key);
}

function zoneTex(label, width = 256, height = 358) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgba(25, 17, 12, 0.72)';
  context.fillRect(0, 0, width, height);
  context.strokeStyle = '#b8913f';
  context.lineWidth = 5;
  context.strokeRect(9, 9, width - 18, height - 18);
  context.fillStyle = '#eadfc8';
  context.font = `${width > 300 ? 38 : 24}px "IM Fell English", Georgia, serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(label.toUpperCase(), width / 2, height / 2, width - 24);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function zoneCardTex() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 358;
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgba(25, 17, 12, 0.42)';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#b8913f';
  context.lineWidth = 5;
  context.strokeRect(9, 9, canvas.width - 18, canvas.height - 18);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function zoneLabelTex(label) {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 80;
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgba(13, 11, 9, 0.9)';
  context.fillRect(2, 2, canvas.width - 4, canvas.height - 4);
  context.strokeStyle = '#b8913f';
  context.lineWidth = 3;
  context.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);
  context.fillStyle = '#fff0cc';
  context.font = '600 30px Georgia, serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  let fontSize = 30;
  while (context.measureText(label.toUpperCase()).width > canvas.width - 24 && fontSize > 18) {
    fontSize -= 2;
    context.font = `600 ${fontSize}px Georgia, serif`;
  }
  context.fillText(label.toUpperCase(), canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function defaultPlaymatTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  context.fillStyle = '#171817';
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 9000; i++) {
    const shade = 25 + Math.floor(Math.random() * 20);
    context.fillStyle = `rgba(${shade}, ${shade}, ${shade}, 0.22)`;
    context.fillRect(Math.random() * canvas.width, Math.random() * canvas.height, 1, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function roundedMatShape(width, height) {
  const radius = 0.16;
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2 + radius, -height / 2);
  shape.lineTo(width / 2 - radius, -height / 2);
  shape.quadraticCurveTo(width / 2, -height / 2, width / 2, -height / 2 + radius);
  shape.lineTo(width / 2, height / 2 - radius);
  shape.quadraticCurveTo(width / 2, height / 2, width / 2 - radius, height / 2);
  shape.lineTo(-width / 2 + radius, height / 2);
  shape.quadraticCurveTo(-width / 2, height / 2, -width / 2, height / 2 - radius);
  shape.lineTo(-width / 2, -height / 2 + radius);
  shape.quadraticCurveTo(-width / 2, -height / 2, -width / 2 + radius, -height / 2);
  return shape;
}

function roundedMatGeometry(width, height) {
  const geometry = new THREE.ExtrudeGeometry(roundedMatShape(width, height), {
    depth: 0.065, bevelEnabled: true, bevelSegments: 3, steps: 1,
    bevelSize: 0.035, bevelThickness: 0.035,
  });
  geometry.computeVertexNormals();
  return geometry;
}

function roundedMatSurfaceGeometry(width, height) {
  const geometry = new THREE.ShapeGeometry(roundedMatShape(width - 0.06, height - 0.06), 8);
  const positions = geometry.attributes.position;
  const uvs = geometry.attributes.uv;
  for (let i = 0; i < positions.count; i++) {
    uvs.setXY(i, positions.getX(i) / width + 0.5, positions.getY(i) / height + 0.5);
  }
  uvs.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

const side = new THREE.MeshStandardMaterial({ color: '#1a1512' });
const std = (map) => new THREE.MeshStandardMaterial({ map });

export function createStage(host, cardBackUrl) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.appendChild(renderer.domElement);
  const textureLoader = new THREE.TextureLoader();
  const loadD20Texture = (filename) => {
    const url = new URL(`../assets/textures/${filename}`, import.meta.url).href;
    const texture = textureLoader.load(url, undefined, undefined, () => {
      console.warn(`Could not load d20 texture: ${url}`);
    });
    texture.colorSpace = THREE.NoColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return texture;
  };
  const d20NormalMap = loadD20Texture('NormalMap.png');
  const d20RoughnessMap = loadD20Texture('roughnessDado.png');
  const textureCache = new Map();
  const textureFor = (url) => {
    if (!textureCache.has(url)) {
      const texture = textureLoader.load(url, undefined, undefined, () => console.warn(`Could not load card image: ${url}`));
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      textureCache.set(url, texture);
    }
    return textureCache.get(url);
  };
  const cardBack = textureFor(cardBackUrl);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#14110f');
  const diceGroup = new THREE.Group();
  scene.add(diceGroup);
  const diceAnimations = [];
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 50);
  camera.position.set(0, 9, 6.5);
  camera.lookAt(0, 0, 0.3);
  scene.add(new THREE.HemisphereLight('#fff2dd', '#201a14', 1.2));
  const key = new THREE.DirectionalLight('#ffe6c0', 1.6);
  key.position.set(3, 8, 4);
  scene.add(key);

  const table = new THREE.Mesh(new THREE.PlaneGeometry(16, 11.2), new THREE.MeshStandardMaterial({ color: '#2a2119' }));
  table.rotation.x = -Math.PI / 2; table.position.y = -0.01;
  scene.add(table);

  const group = new THREE.Group();
  scene.add(group);
  const layout = new THREE.Group();
  scene.add(layout);
  const tutorialGroup = new THREE.Group();
  scene.add(tutorialGroup);
  const matSurfaceTexture = defaultPlaymatTexture();
  const matSurfaceMaterial = new THREE.MeshStandardMaterial({ map: matSurfaceTexture, roughness: 0.88, metalness: 0.08 });
  const matEdgeMaterial = new THREE.MeshStandardMaterial({ color: '#090a09', roughness: 0.55, metalness: 0.12 });
  const matMeshes = [];
  let uploadedMatTexture = null;
  let playmatImageRequest = 0;
  const tweens = [];
  const clickableCards = [];
  const yourHand = [];
  const yourEquipmentMeshes = [];
  const reflowOpponentHands = [];
  const pitchedCards = [];
  const combatCards = [];
  const addClickableCard = (mesh) => {
    if (!clickableCards.includes(mesh)) clickableCards.push(mesh);
  };
  const removeClickableCard = (mesh) => {
    const index = clickableCards.indexOf(mesh);
    if (index >= 0) clickableCards.splice(index, 1);
  };
  let hovered = null;
  let preview = null;
  let initiativeActive = false;
  let humanTurnActive = false;
  let humanDefenseActive = false;
  let humanReactionActive = false;
  let cardDrag = null;
  let suppressCardClick = false;
  let suppressCardClickTimer = null;
  const suppressNextCardClick = () => {
    suppressCardClick = true;
    clearTimeout(suppressCardClickTimer);
    suppressCardClickTimer = setTimeout(() => { suppressCardClick = false; }, 500);
  };
  let onCardAction = () => {};
  let reflowHumanHand = () => {};
  let pitchCount = 0;
  let npcPitchCount = 0;
  let combatCount = 0;
  let pendingPlayMesh = null;
  let boardScaleX = 1;
  let tutorialHintState = { cardIds: [], zone: null, arrowCardId: null };

  const boardCardScale = () => Math.min(1, boardScaleX * 1.28);
  const cameraFactorFor = (aspect) => aspect < 0.68 ? 1.22 : aspect < 1 ? 1.3 : aspect > 2.3 ? 1.5 : 1.2;
  const handLayout = (count) => {
    const aspect = host.clientWidth / host.clientHeight;
    const cameraFactor = cameraFactorFor(aspect);
    const cameraY = 9 * cameraFactor;
    const cameraZ = 6.5 * cameraFactor - 0.3;
    const cameraDistance = Math.hypot(cameraY, cameraZ);
    const handDepth = cameraDistance - (cameraZ / cameraDistance) * (4.9 - 0.3);
    const availableWidth = Math.max(0.2, 2 * Math.tan(Math.PI / 8) * aspect * handDepth - 0.2);
    const gap = Math.min(0.25, availableWidth / Math.max(1, count * 4));
    const cardWidth = Math.min(W, (availableWidth - gap * Math.max(0, count - 1)) / Math.max(1, count));
    return { spacing: cardWidth + gap, scaleX: cardWidth / W };
  };
  const scaleBoardCard = (mesh) => {
    mesh.userData.boardCard = true;
    mesh.scale.setScalar(boardCardScale());
  };

  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    const aspect = w / h;
    const nextScale = THREE.MathUtils.clamp(aspect / 1.08, 0.32, 1);
    if (nextScale !== boardScaleX) {
      const ratio = nextScale / boardScaleX;
      for (const mesh of group.children) {
        mesh.position.x *= ratio;
        if (mesh.userData.restPosition) mesh.userData.restPosition.x *= ratio;
        if (mesh.userData.boardStack) mesh.scale.x *= ratio;
      }
      for (const mesh of layout.children) mesh.position.x *= ratio;
      for (const mesh of layout.children) {
        if (mesh.userData.zoneMarker && !mesh.userData.zoneCardMarker && !mesh.userData.zoneLabelMarker) {
          mesh.scale.x *= ratio;
        }
      }
      for (const mat of matMeshes) mat.scale.x *= ratio;
      for (const tween of tweens) {
        tween.from.x *= ratio;
        tween.to.x *= ratio;
      }
      if (preview) preview.sourcePosition.x *= ratio;
      for (const die of diceGroup.children) die.position.x *= ratio;
      for (const animation of diceAnimations) {
        animation.startPosition.x *= ratio;
        animation.targetPosition.x *= ratio;
      }
      boardScaleX = nextScale;
      const zoneScale = boardCardScale();
      for (const mesh of layout.children) {
        if (mesh.userData.zoneCardMarker) {
          mesh.scale.setScalar(zoneScale);
        } else if (mesh.userData.zoneLabelMarker) {
          mesh.scale.setScalar(zoneScale);
          const labelOffset = H / 2 + mesh.userData.zoneLabelHeight / 2 + mesh.userData.zoneLabelGap;
          mesh.position.z = (mesh.userData.zoneZ + labelOffset * zoneScale) * mesh.userData.zoneSide;
        }
      }
      for (const mesh of group.children) {
        if (mesh.userData.boardCard) mesh.scale.setScalar(boardCardScale());
      }
      reflowHumanHand();
      reflowOpponentHands.forEach((reflow) => reflow());
      setTutorialHints(tutorialHintState);
    }
    renderer.setSize(w, h);
    camera.aspect = aspect;
    const cameraFactor = cameraFactorFor(aspect);
    camera.position.set(0, 9 * cameraFactor, 6.5 * cameraFactor);
    camera.lookAt(0, 0, 0.3);
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);

  function makeCard(card, faceUp) {
    const top = std(faceUp ? (card.image ? textureFor(card.image) : faceTex(card)) : cardBack);
    const m = new THREE.Mesh(geo, [side, side, top, std(cardBack), side, side]);
    m.userData = { base: 0, card };
    group.add(m);
    return m;
  }

  function moveTo(mesh, to, ms = 600, delay = 0) {
    mesh.userData.settled = false;
    tweens.push({ mesh, from: mesh.position.clone(), to, start: performance.now() + delay, ms });
  }

  function makeDeckStack(x, z, count) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(W, 1, H), [side, side, std(cardBack), side, side, side]);
    mesh.scale.x = boardScaleX;
    mesh.userData.boardStack = true;
    mesh.position.set(x, 0, z);
    group.add(mesh);
    const set = (n) => { mesh.visible = n > 0; mesh.scale.y = Math.max(n * T, 0.001); mesh.position.y = MAT_TOP + mesh.scale.y / 2; };
    set(count);
    return {
      set,
      top: () => new THREE.Vector3(mesh.position.x, MAT_TOP + mesh.scale.y + T, mesh.position.z),
    };
  }

  const zones = {
    head: [-3.5, 1.32], graveyard: [3.5, 1.32],
    chest: [-3.5, 2.55], arms: [-2.5, 2.55], weaponLeft: [-1, 2.55],
    hero: [0, 2.55], weaponRight: [1, 2.55],
    pitch: [2.5, 2.55], deck: [3.5, 2.55],
    legs: [-3.5, 3.78], arsenal: [0, 3.78], banished: [3.5, 3.78],
  };

  for (const sideSign of [-1, 1]) {
    const mat = new THREE.Mesh(roundedMatGeometry(8.3, 5.5), matEdgeMaterial);
    mat.position.set(0, 0, sideSign * 2.8);
    mat.rotation.x = -Math.PI / 2;
    layout.add(mat);
    matMeshes.push(mat);

    const surface = new THREE.Mesh(roundedMatSurfaceGeometry(8.3, 5.5), matSurfaceMaterial);
    surface.position.set(0, MAT_TOP + 0.001, sideSign * 2.8);
    surface.rotation.set(-Math.PI / 2, sideSign < 0 ? Math.PI : 0, 0);
    layout.add(surface);
  }

  function makeZone(label, x, z, sideSign) {
    const material = new THREE.MeshBasicMaterial({
      map: zoneCardTex(), transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const marker = new THREE.Mesh(new THREE.PlaneGeometry(W, H), material);
    marker.position.set(x * sideSign * boardScaleX, MAT_TOP + 0.002, z * sideSign);
    marker.scale.setScalar(boardCardScale());
    marker.rotation.set(-Math.PI / 2, sideSign < 0 ? Math.PI : 0, 0);
    marker.userData.zoneMarker = true;
    marker.userData.zoneCardMarker = true;
    layout.add(marker);

    const labelHeight = 0.22;
    const labelGap = 0.02;
    const labelMaterial = new THREE.MeshBasicMaterial({
      map: zoneLabelTex(label), transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const zoneLabel = new THREE.Mesh(new THREE.PlaneGeometry(0.94, labelHeight), labelMaterial);
    zoneLabel.position.set(
      x * sideSign * boardScaleX,
      MAT_TOP + 0.003,
      (z + (H / 2 + labelHeight / 2 + labelGap) * boardCardScale()) * sideSign,
    );
    zoneLabel.scale.setScalar(boardCardScale());
    zoneLabel.rotation.set(-Math.PI / 2, sideSign < 0 ? Math.PI : 0, 0);
    zoneLabel.userData.zoneMarker = true;
    zoneLabel.userData.zoneLabelMarker = true;
    zoneLabel.userData.zoneZ = z;
    zoneLabel.userData.zoneSide = sideSign;
    zoneLabel.userData.zoneLabelHeight = labelHeight;
    zoneLabel.userData.zoneLabelGap = labelGap;
    layout.add(zoneLabel);
  }

  function createBoardLayout() {
    const chain = new THREE.Mesh(
      new THREE.PlaneGeometry(10.5, 0.62),
      new THREE.MeshBasicMaterial({ map: zoneTex('Combat Chain', 1024, 128), transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    );
    chain.position.y = MAT_TOP + 0.002;
    chain.rotation.x = -Math.PI / 2;
    chain.scale.x = boardScaleX;
    chain.userData.zoneMarker = true;
    layout.add(chain);
    for (const sideSign of [-1, 1]) {
      for (const [key, [x, z]] of Object.entries(zones)) {
        const label = key.startsWith('weapon') ? 'Weapon' : key;
        makeZone(label, x, z, sideSign);
      }
    }
  }
  createBoardLayout();

  function clearTutorialHints() {
    for (const object of tutorialGroup.children) {
      object.traverse((child) => {
        child.geometry?.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.filter(Boolean).forEach((material) => material.dispose());
      });
    }
    tutorialGroup.clear();
  }

  function setTutorialHints({ cardIds = [], zone = null, arrowCardId = null } = {}) {
    tutorialHintState = { cardIds, zone, arrowCardId };
    clearTutorialHints();
    if (!cardIds.length && !zone) return;

    const cards = [...yourHand, ...yourEquipmentMeshes];
    for (const mesh of cards) {
      if (!cardIds.some((cardId) => String(cardId) === String(mesh.userData.card?.cardId))) continue;
      const outline = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(
          W * mesh.scale.x + 0.1,
          0.025,
          H * mesh.scale.z + 0.1,
        )),
        new THREE.LineBasicMaterial({ color: '#46f0d4' }),
      );
      outline.position.set(mesh.position.x, mesh.position.y + 0.045, mesh.position.z);
      outline.rotation.y = mesh.rotation.y;
      outline.userData.tutorialCard = mesh;
      tutorialGroup.add(outline);
    }

    if (zone) {
      const bounds = zone === 'pitch'
        ? { x: zones.pitch[0] * boardScaleX, z: zones.pitch[1], width: PITCH_ZONE_WIDTH * boardScaleX, height: PITCH_ZONE_HEIGHT }
        : { x: 0, z: 0, width: 10.5 * boardScaleX, height: 1.3 };
      const halfWidth = bounds.width / 2;
      const halfHeight = bounds.height / 2;
      const outline = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(bounds.x - halfWidth, MAT_TOP + 0.04, bounds.z - halfHeight),
          new THREE.Vector3(bounds.x + halfWidth, MAT_TOP + 0.04, bounds.z - halfHeight),
          new THREE.Vector3(bounds.x + halfWidth, MAT_TOP + 0.04, bounds.z + halfHeight),
          new THREE.Vector3(bounds.x - halfWidth, MAT_TOP + 0.04, bounds.z + halfHeight),
        ]),
        new THREE.LineBasicMaterial({ color: '#46f0d4' }),
      );
      tutorialGroup.add(outline);

      const source = cards.find((mesh) =>
        String(mesh.userData.card?.cardId) === String(arrowCardId));
      if (source) {
        const origin = new THREE.Vector3(source.position.x, MAT_TOP + 0.18, source.position.z);
        const target = new THREE.Vector3(bounds.x, MAT_TOP + 0.18, bounds.z);
        const direction = target.clone().sub(origin);
        const length = direction.length();
        if (length > 0.3) {
          direction.normalize();
          const arrow = new THREE.ArrowHelper(direction, origin, length, '#46f0d4', 0.28, 0.18);
          arrow.userData.tutorialCard = source;
          arrow.userData.tutorialTarget = target;
          tutorialGroup.add(arrow);
        }
      }
    }
  }

  function setPlaymatOptions({ showZones = true, imageUrl = '' } = {}) {
    const imageRequest = ++playmatImageRequest;
    for (const marker of layout.children) {
      if (marker.userData.zoneMarker) marker.visible = showZones;
    }
    if (uploadedMatTexture) {
      uploadedMatTexture.dispose();
      uploadedMatTexture = null;
    }
    matSurfaceMaterial.map = matSurfaceTexture;
    matSurfaceMaterial.needsUpdate = true;
    if (imageUrl) {
      uploadedMatTexture = textureLoader.load(imageUrl, (texture) => {
        if (imageRequest !== playmatImageRequest) {
          texture.dispose();
          URL.revokeObjectURL(imageUrl);
          return;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        matSurfaceMaterial.map = texture;
        matSurfaceMaterial.needsUpdate = true;
        URL.revokeObjectURL(imageUrl);
      }, undefined, () => {
        URL.revokeObjectURL(imageUrl);
        console.warn('Could not load the selected playmat image.');
      });
    }
  }

  function rollInitiative(onStatus = () => {}) {
    return new Promise((resolve) => {
      initiativeActive = true;
      hovered = null;
      const youDie = createD20(d20NormalMap, d20RoughnessMap);
      const npcDie = createD20(d20NormalMap, d20RoughnessMap);
      youDie.mesh.position.set(-1.5 * boardScaleX, D20_REST_Y, 2.4);
      npcDie.mesh.position.set(1.5 * boardScaleX, D20_REST_Y, -2.4);
      diceGroup.add(youDie.mesh, npcDie.mesh);

      const canvas = renderer.domElement;
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const planePoint = new THREE.Vector3();
      let phase = 'you';
      let drag = null;

      const projectToTable = (event) => {
        updatePointer(event);
        return ray.ray.intersectPlane(plane, planePoint) ? planePoint.clone() : null;
      };

      const finish = (results) => {
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
        canvas.style.cursor = 'default';
        initiativeActive = false;
        resolve(results);
      };

      const animateDie = (die, result, target, throwVector, onComplete) => {
        const axis = new THREE.Vector3(-throwVector.z, 0.35, throwVector.x).normalize();
        if (!axis.length()) axis.set(1, 0.3, 0.4).normalize();
        const targetRotation = new THREE.Quaternion().setFromUnitVectors(
          die.normals[result - 1],
          new THREE.Vector3(0, 1, 0),
        );
        diceAnimations.push({
          die,
          result,
          startPosition: die.mesh.position.clone(),
          targetPosition: target,
          startRotation: die.mesh.quaternion.clone(),
          targetRotation,
          axis,
          turns: 3 + Math.floor(Math.random() * 3),
          throwPower: throwVector.length(),
          startTime: performance.now(),
          duration: 1500 + Math.min(throwVector.length() * 120, 500),
          onComplete,
        });
      };

      const throwYouDie = () => {
        phase = 'you-rolling';
        const result = 1 + Math.floor(Math.random() * 20);
        const throwVector = drag.current.clone().sub(drag.origin);
        const target = youDie.mesh.position.clone().addScaledVector(throwVector, 0.4);
        target.x = THREE.MathUtils.clamp(target.x, -5.5 * boardScaleX, 5.5 * boardScaleX);
        target.z = THREE.MathUtils.clamp(target.z, 0.7, 4.2);
        target.y = D20_REST_Y;
        onStatus('Your d20 is rolling...');
        animateDie(youDie, result, target, throwVector, () => {
          onStatus(`You rolled ${result}. The NPC is rolling...`);
          phase = 'npc-wait';
          setTimeout(() => {
            phase = 'npc-rolling';
            const npcResult = 1 + Math.floor(Math.random() * 20);
            const npcTarget = new THREE.Vector3(
              THREE.MathUtils.randFloat(-4, 4) * boardScaleX,
              D20_REST_Y,
              THREE.MathUtils.randFloat(-4.2, -0.7),
            );
            const npcVector = npcTarget.clone().sub(npcDie.mesh.position);
            animateDie(npcDie, npcResult, npcTarget, npcVector, () => {
              if (result === npcResult) {
                onStatus(`Both rolled ${result}. Tie! Drag your d20 to roll again.`);
                phase = 'tie-reset';
                setTimeout(() => {
                  youDie.mesh.position.set(-1.5 * boardScaleX, D20_REST_Y, 2.4);
                  npcDie.mesh.position.set(1.5 * boardScaleX, D20_REST_Y, -2.4);
                  youDie.mesh.quaternion.identity();
                  npcDie.mesh.quaternion.identity();
                  phase = 'you';
                }, 900);
                return;
              }
              const first = result > npcResult ? 'You' : 'NPC';
              finish({ you: result, npc: npcResult, first });
            });
          }, 650);
        });
      };

      function onPointerDown(event) {
        if (phase !== 'you') return;
        updatePointer(event);
        if (!ray.intersectObject(youDie.mesh, true).length) return;
        const point = projectToTable(event);
        if (!point) return;
        drag = { pointerId: event.pointerId, origin: point, current: point.clone(), screenDistance: 0, x: event.clientX, y: event.clientY };
        canvas.setPointerCapture(event.pointerId);
        canvas.style.cursor = 'grabbing';
        event.preventDefault();
      }

      function onPointerMove(event) {
        if (drag && event.pointerId === drag.pointerId) {
          const point = projectToTable(event);
          if (point) {
            drag.current.copy(point);
            youDie.mesh.position.set(
              THREE.MathUtils.clamp(point.x, -5.5 * boardScaleX, 5.5 * boardScaleX),
              D20_REST_Y,
              THREE.MathUtils.clamp(point.z, 0.7, 4.2),
            );
          }
          drag.screenDistance += Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
          drag.x = event.clientX;
          drag.y = event.clientY;
          return;
        }
        updatePointer(event);
        canvas.style.cursor = phase === 'you' && ray.intersectObject(youDie.mesh, true).length ? 'grab' : 'default';
      }

      function onPointerUp(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (drag.screenDistance < 24) {
          drag = null;
          canvas.style.cursor = 'grab';
          onStatus('Click and drag your d20 across the table to throw it.');
          return;
        }
        const release = projectToTable(event);
        if (release) drag.current.copy(release);
        throwYouDie();
        drag = null;
      }

      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointercancel', onPointerUp);
      onStatus('Drag and release your d20 to roll for first turn.');
    });
  }

  // side: +1 = you (bottom of screen), -1 = opponent (top)
  function deal(sideSign, player, { showHand, onAction = () => {} }) {
    const handMeshes = [];
    const equipmentMeshes = [];
    if (showHand) onCardAction = onAction;
    const rotation = sideSign < 0 ? Math.PI : 0;
    const positionFor = (key) => {
      const [x, z] = zones[key];
      return new THREE.Vector3(x * sideSign * boardScaleX, MAT_TOP + T / 2, z * sideSign);
    };
    const addCard = (card, position) => {
      const mesh = makeCard(card, true);
      scaleBoardCard(mesh);
      mesh.position.copy(position);
      mesh.rotation.y = rotation;
      mesh.userData.restPosition = mesh.position.clone();
      mesh.userData.restRotation = mesh.rotation.clone();
      addClickableCard(mesh);
      if (showHand && card.isEquipment && card.defense > 0) yourEquipmentMeshes.push(mesh);
      if (!showHand && card.isEquipment && card.defense > 0) equipmentMeshes.push(mesh);
      return mesh;
    };

    const h = makeCard({ name: player.hero.name, image: player.hero.image, label: 'Hero' }, true);
    scaleBoardCard(h);
    h.position.copy(positionFor('hero'));
    h.rotation.y = rotation;
    h.userData.restPosition = h.position.clone();
    addClickableCard(h);

    const weaponPositions = [positionFor('weaponLeft'), positionFor('weaponRight')];
    let weaponIndex = 0;
    for (const equipment of player.equipment) {
      const isWeaponSlot = equipment.slot === 'weapon' || equipment.slot === 'other';
      const position = isWeaponSlot
        ? weaponPositions[Math.min(weaponIndex++, weaponPositions.length - 1)]
        : positionFor(equipment.slot);
      addCard({ ...equipment, label: equipment.slot, isEquipment: true }, position);
    }

    let remaining = player.library.length + player.hand.length;
    const [deckX, deckZ] = zones.deck;
    const stack = makeDeckStack(deckX * sideSign * boardScaleX, deckZ * sideSign, remaining);

    const addHandCard = (card, i, delay = 0) => {
      const mesh = makeCard(card, showHand);
      const { spacing, scaleX } = handLayout(player.hand.length);
      mesh.scale.x = scaleX;
      mesh.userData.handCard = true;
      mesh.rotation.y = rotation;
      mesh.position.copy(stack.top());
      mesh.userData.base = MAT_TOP + T / 2 + i * 0.002;
      const x = (i - (player.hand.length - 1) / 2) * spacing * sideSign;
      const target = new THREE.Vector3(x, mesh.userData.base, 4.9 * sideSign);
      mesh.userData.restPosition = target.clone();
      moveTo(mesh, target, 650, delay);
      setTimeout(() => stack.set(--remaining), delay);
      if (showHand) addClickableCard(mesh);
      if (showHand) {
        yourHand.push(mesh);
      } else handMeshes.push(mesh);
      return mesh;
    };

    const removeHandMesh = (mesh) => {
      if (!mesh) return;
      group.remove(mesh);
      removeClickableCard(mesh);
    };

    const reflowOpponentHand = () => {
      const { spacing, scaleX } = handLayout(handMeshes.length);
      handMeshes.forEach((mesh, index) => {
        const x = (index - (handMeshes.length - 1) / 2) * spacing * sideSign;
        mesh.scale.x = scaleX;
        const target = new THREE.Vector3(x, MAT_TOP + T / 2 + index * 0.002, 4.9 * sideSign);
        mesh.userData.restPosition = target.clone();
        if (mesh.userData.settled) moveTo(mesh, target, 260);
      });
    };
    if (!showHand) reflowOpponentHands.push(reflowOpponentHand);

    const layoutHand = () => {
      const { spacing, scaleX } = handLayout(yourHand.length);
      yourHand.forEach((mesh, index) => {
        const x = (index - (yourHand.length - 1) / 2) * spacing;
        mesh.scale.x = scaleX;
        const target = new THREE.Vector3(x, MAT_TOP + T / 2 + index * 0.002, 4.9);
        mesh.userData.base = target.y;
        mesh.userData.restPosition = target.clone();
        if (mesh !== cardDrag?.mesh && mesh.userData.settled) moveTo(mesh, target, 260);
      });
    };

    if (showHand) reflowHumanHand = layoutHand;
    player.hand.forEach((card, i) => {
      addHandCard(card, i, 400 + i * 220);
    });
    if (showHand) layoutHand();

    return {
      addCards(cards) {
        const start = showHand ? yourHand.length : handMeshes.length;
        cards.forEach((card, index) => addHandCard(card, start + index, 100 + index * 180));
        if (showHand) layoutHand();
        else reflowOpponentHand();
      },
      discardCard(card) {
        const hand = showHand ? yourHand : handMeshes;
        const index = hand.findIndex((mesh) => mesh.userData.card === card);
        if (index < 0) return;
        const [mesh] = hand.splice(index, 1);
        removeHandMesh(mesh);
        if (showHand) layoutHand();
        else reflowOpponentHand();
      },
      cyclePitch() {
        const sidePitch = pitchedCards.filter((mesh) => mesh.userData.sideSign === sideSign);
        sidePitch.forEach((mesh) => {
          group.remove(mesh);
          removeClickableCard(mesh);
        });
        for (const mesh of sidePitch) pitchedCards.splice(pitchedCards.indexOf(mesh), 1);
        remaining += sidePitch.length;
        stack.set(remaining);
        if (sideSign > 0) pitchCount = 0;
        else npcPitchCount = 0;
      },
      closeCombatChain() {
        combatCards.forEach((mesh) => {
          if (mesh.userData.card?.isEquipment) {
            mesh.rotation.copy(mesh.userData.restRotation);
            moveTo(mesh, mesh.userData.restPosition, 350);
          } else {
            group.remove(mesh);
            removeClickableCard(mesh);
          }
        });
        combatCards.length = 0;
        combatCount = 0;
      },
      pitchCard(card) {
        const handMesh = handMeshes.shift();
        removeHandMesh(handMesh);
        reflowOpponentHand();
        const mesh = makeCard(card, true);
        mesh.rotation.y = rotation;
        const count = sideSign > 0 ? pitchCount++ : npcPitchCount++;
        const [pitchX, pitchZ] = zones.pitch;
        const column = count % 3;
        const row = Math.floor(count / 3);
        const columnOffset = column === 1 ? -0.2 : column === 2 ? 0.2 : 0;
        mesh.position.set(
          (pitchX + columnOffset) * sideSign * boardScaleX,
          MAT_TOP + T / 2 + count * 0.003,
          (pitchZ + row * 0.12) * sideSign,
        );
        mesh.userData.sideSign = sideSign;
        group.add(mesh);
        pitchedCards.push(mesh);
        addClickableCard(mesh);
        return mesh;
      },
      playAttack(card) {
        const handMesh = handMeshes.shift();
        removeHandMesh(handMesh);
        reflowOpponentHand();
        const mesh = makeCard(card, true);
        mesh.rotation.y = rotation;
        mesh.position.copy(stack.top());
        group.add(mesh);
        placeCombatCard(mesh, 'attack', sideSign);
        return mesh;
      },
      playWeaponAttack(weapon) {
        const mesh = makeCard({ ...weapon, isEquipment: false, isWeaponAttackVisual: true }, true);
        mesh.rotation.y = rotation;
        placeCombatCard(mesh, 'attack', sideSign);
        return mesh;
      },
      addDefender(card) {
        let mesh;
        if (card.isEquipment) {
          mesh = equipmentMeshes.find((candidate) => candidate.userData.card.cardId === card.cardId);
          if (!mesh) return null;
        } else {
          const handMesh = handMeshes.shift();
          removeHandMesh(handMesh);
          reflowOpponentHand();
          mesh = makeCard(card, true);
          mesh.rotation.y = rotation;
          group.add(mesh);
        }
        placeCombatCard(mesh, 'defender', sideSign);
        return mesh;
      },
      playReaction(card, isDefender = false) {
        const handMesh = handMeshes.shift();
        removeHandMesh(handMesh);
        reflowOpponentHand();
        const mesh = makeCard(card, true);
        mesh.rotation.y = rotation;
        group.add(mesh);
        placeCombatCard(mesh, isDefender ? 'defender' : 'reaction', sideSign);
        return mesh;
      },
    };
  }

  function clearInitiativeDice() {
    diceAnimations.length = 0;
    for (const die of diceGroup.children) {
      die.traverse((object) => {
        object.geometry?.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.filter(Boolean).forEach((material) => {
          material.map?.dispose();
          material.dispose();
        });
      });
    }
    diceGroup.clear();
  }

  function reset() {
    group.clear();
    clearTutorialHints();
    tutorialHintState = { cardIds: [], zone: null, arrowCardId: null };
    clearTimeout(suppressCardClickTimer);
    suppressCardClick = false;
    clearInitiativeDice();
    tweens.length = 0;
    clickableCards.length = 0;
    yourHand.length = 0;
    yourEquipmentMeshes.length = 0;
    reflowOpponentHands.length = 0;
    pitchedCards.length = 0;
    combatCards.length = 0;
    humanTurnActive = false;
    humanDefenseActive = false;
    humanReactionActive = false;
    cardDrag = null;
    pendingPlayMesh = null;
    pitchCount = 0;
    combatCount = 0;
    hovered = null;
    preview = null;
    host.classList.remove('card-preview-open');
    document.body.classList.remove('card-preview-open');
    renderer.domElement.style.cursor = 'default';
  }

  function setReactionActive(active) {
    humanReactionActive = active;
    if (active) {
      humanTurnActive = true;
      humanDefenseActive = false;
    } else {
      humanTurnActive = false;
    }
    renderer.domElement.style.cursor = 'default';
  }

  function setTurnActive(active) {
    humanTurnActive = active;
    if (active) {
      humanDefenseActive = false;
      humanReactionActive = false;
    }
    if (!active && cardDrag) {
      moveTo(cardDrag.mesh, cardDrag.mesh.userData.restPosition, 260);
      cardDrag = null;
    }
    renderer.domElement.style.cursor = 'default';
  }

  function setDefenseActive(active) {
    humanDefenseActive = active;
    if (active) {
      humanTurnActive = false;
      humanReactionActive = false;
    }
    if (!active && cardDrag) {
      moveTo(cardDrag.mesh, cardDrag.mesh.userData.restPosition, 260);
      cardDrag = null;
    }
    renderer.domElement.style.cursor = 'default';
  }

  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function updatePointer(e) {
    const r = renderer.domElement.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
  }

  const handPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -MAT_TOP);
  const handPlanePoint = new THREE.Vector3();
  const pointOnHandPlane = (event) => {
    updatePointer(event);
    return ray.ray.intersectPlane(handPlane, handPlanePoint) ? handPlanePoint.clone() : null;
  };

  renderer.domElement.addEventListener('pointerdown', (event) => {
    if ((!humanTurnActive && !humanDefenseActive && !humanReactionActive) || initiativeActive || preview) return;
    updatePointer(event);
    const candidates = humanDefenseActive ? [...yourHand, ...yourEquipmentMeshes] : yourHand;
    const cardMesh = ray.intersectObjects(candidates, false)[0]?.object;
    if (!cardMesh?.userData.card || !cardMesh.userData.settled) return;
    const point = pointOnHandPlane(event);
    if (!point) return;
    cardDrag = {
      mesh: cardMesh,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      screenDistance: 0,
      lastX: event.clientX,
      lastY: event.clientY,
    };
    renderer.domElement.style.cursor = 'grabbing';
    event.preventDefault();
  });

  addEventListener('pointermove', (e) => {
    if (initiativeActive) return;
    if (cardDrag && e.pointerId === cardDrag.pointerId) {
      const point = pointOnHandPlane(e);
      if (point) cardDrag.mesh.position.set(point.x, MAT_TOP + T / 2 + 0.18, point.z);
      cardDrag.screenDistance += Math.hypot(e.clientX - cardDrag.lastX, e.clientY - cardDrag.lastY);
      cardDrag.lastX = e.clientX;
      cardDrag.lastY = e.clientY;
      return;
    }
    updatePointer(e);
    hovered = preview ? null : ray.intersectObjects(clickableCards, false)[0]?.object ?? null;
    if (preview) {
      const overPreview = ray.intersectObject(preview.mesh, false).length > 0;
      renderer.domElement.style.cursor = overPreview ? 'pointer' : 'default';
      return;
    }
    renderer.domElement.style.cursor =
      (((humanTurnActive || humanReactionActive) && yourHand.includes(hovered)) ||
        (humanDefenseActive && (yourHand.includes(hovered) || yourEquipmentMeshes.includes(hovered))))
        ? 'grab'
        : 'default';
  });

  const zoneForDrop = (point) => {
    const [pitchX, pitchZ] = zones.pitch;
    const scaledPitchX = pitchX * boardScaleX;
    if (Math.abs(point.x - scaledPitchX) <= PITCH_ZONE_WIDTH * boardScaleX / 2 &&
      Math.abs(point.z - pitchZ) <= PITCH_ZONE_HEIGHT / 2) return 'pitch';
    if (point.x >= -5.25 * boardScaleX && point.x <= 5.25 * boardScaleX &&
      point.z >= -0.5 && point.z <= 0.5) return 'combat';
    return null;
  };

  const placeCombatCard = (mesh, role = 'attack', sideSign = 1) => {
    addClickableCard(mesh);
    scaleBoardCard(mesh);
    const column = combatCount % 10;
    const row = Math.floor(combatCount / 10);
    if (!mesh.userData.card?.isEquipment) mesh.rotation.set(0, sideSign < 0 ? Math.PI : 0, 0);
    moveTo(mesh, new THREE.Vector3(
      (-4.2 + column * 0.92) * boardScaleX,
      MAT_TOP + T / 2 + combatCount * 0.003,
      (role === 'defender' ? -0.18 : 0.18) + row * 0.72,
    ), 300);
    mesh.userData.combatRole = role;
    combatCards.push(mesh);
    combatCount++;
  };

  const resolvePendingPlay = () => {
    if (!pendingPlayMesh) return;
    placeCombatCard(pendingPlayMesh);
    pendingPlayMesh = null;
  };

  addEventListener('pointerup', (event) => {
    if (!cardDrag || event.pointerId !== cardDrag.pointerId) return;
    const { mesh, screenDistance, pointerType } = cardDrag;
    const point = pointOnHandPlane(event);
    const movementThreshold = pointerType === 'touch' ? 6 : 12;
    if (screenDistance >= movementThreshold) {
      suppressNextCardClick();
    }
    const zone = screenDistance < movementThreshold || !point
      ? null
      : humanDefenseActive
        ? zoneForDrop(point) === 'combat' ? 'defend' : null
        : humanReactionActive
          ? zoneForDrop(point) === 'combat' ? 'reaction' : zoneForDrop(point)
        : zoneForDrop(point);
    cardDrag = null;
    if (!zone) {
      moveTo(mesh, mesh.userData.restPosition, 260);
      renderer.domElement.style.cursor = 'default';
      return;
    }

    const outcome = onCardAction(zone, mesh.userData.card);
    if (!outcome?.accepted) {
      moveTo(mesh, mesh.userData.restPosition, 260);
      renderer.domElement.style.cursor = 'default';
      return;
    }

    suppressNextCardClick();
    if (zone === 'defend') {
      if (!mesh.userData.card.isEquipment) {
        yourHand.splice(yourHand.indexOf(mesh), 1);
        removeClickableCard(mesh);
      }
      placeCombatCard(mesh, 'defender', 1);
    } else {
      yourHand.splice(yourHand.indexOf(mesh), 1);
      removeClickableCard(mesh);
    }
    if (zone === 'pitch') {
      const [x, z] = zones.pitch;
      const column = pitchCount % 3;
      const row = Math.floor(pitchCount / 3);
      const columnOffset = column === 1 ? -0.2 : column === 2 ? 0.2 : 0;
      mesh.rotation.set(0, 0, 0);
      moveTo(mesh, new THREE.Vector3(
        (x + columnOffset) * boardScaleX,
        MAT_TOP + T / 2 + pitchCount * 0.003,
        z + row * 0.12,
      ), 300);
      mesh.userData.sideSign = 1;
      scaleBoardCard(mesh);
      pitchedCards.push(mesh);
      addClickableCard(mesh);
      pitchCount++;
      if (outcome.completePendingPlay) {
        resolvePendingPlay();
        outcome.afterPlacement?.();
      }
      if (outcome.completePendingReaction && pendingPlayMesh) {
        placeCombatCard(pendingPlayMesh, pendingPlayMesh.userData.card?.defenseReaction ? 'defender' : 'reaction', 1);
        pendingPlayMesh = null;
        outcome.afterPlacement?.();
      }
    } else if (outcome.pendingPlay || outcome.pendingReaction) {
      pendingPlayMesh = mesh;
      addClickableCard(mesh);
      mesh.rotation.set(0, 0, 0);
      moveTo(mesh, new THREE.Vector3(-0.55 * boardScaleX, MAT_TOP + T / 2, 0.18), 300);
    } else if (zone === 'reaction') {
      placeCombatCard(mesh, mesh.userData.card?.defenseReaction ? 'defender' : 'reaction', 1);
      outcome.afterPlacement?.();
    } else if (zone === 'combat') {
      placeCombatCard(mesh, 'attack', 1);
      outcome.afterPlacement?.();
    }
    reflowHumanHand();
    hovered = null;
    renderer.domElement.style.cursor = 'default';
  });
  addEventListener('pointercancel', (event) => {
    if (!cardDrag || event.pointerId !== cardDrag.pointerId) return;
    moveTo(cardDrag.mesh, cardDrag.mesh.userData.restPosition, 260);
    cardDrag = null;
    renderer.domElement.style.cursor = 'default';
  });

  renderer.domElement.addEventListener('click', (e) => {
    if (suppressCardClick) {
      suppressCardClick = false;
      clearTimeout(suppressCardClickTimer);
      return;
    }
    if (cardDrag) return;
    if (initiativeActive) return;
    updatePointer(e);
    if (preview) {
      preview.closing = true;
      return;
    }

    const cardMesh = ray.intersectObjects(clickableCards, false)[0]?.object;
    if (!cardMesh?.userData.card) return;
    preview = {
      mesh: makeCard(cardMesh.userData.card, true),
      sourcePosition: cardMesh.position.clone(),
      sourceRotation: cardMesh.rotation.clone(),
      sourceScale: cardMesh.scale.clone(),
      closing: false,
    };
    host.classList.add('card-preview-open');
    document.body.classList.add('card-preview-open');
    preview.mesh.position.copy(cardMesh.position);
    preview.mesh.rotation.copy(cardMesh.rotation);
    preview.mesh.scale.copy(cardMesh.scale);
  });

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    for (let i = tweens.length - 1; i >= 0; i--) {
      const t = tweens[i];
      const k = Math.min(Math.max((now - t.start) / t.ms, 0), 1);
      const e = 1 - Math.pow(1 - k, 3);
      t.mesh.position.lerpVectors(t.from, t.to, e);
      t.mesh.position.y += Math.sin(k * Math.PI) * 0.6; // little arc while dealing
      if (k === 1) { t.mesh.userData.settled = true; tweens.splice(i, 1); }
    }
    for (let i = diceAnimations.length - 1; i >= 0; i--) {
      const animation = diceAnimations[i];
      const t = Math.min((now - animation.startTime) / animation.duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      animation.die.mesh.position.lerpVectors(animation.startPosition, animation.targetPosition, eased);
      animation.die.mesh.position.y += Math.sin(t * Math.PI) * (0.85 + animation.throwPower * 0.12);
      const spin = new THREE.Quaternion().setFromAxisAngle(animation.axis, Math.PI * 2 * animation.turns * (1 - eased));
      animation.die.mesh.quaternion.copy(animation.startRotation).slerp(animation.targetRotation, eased).multiply(spin);
      if (t === 1) {
        animation.die.mesh.position.copy(animation.targetPosition);
        animation.die.mesh.quaternion.copy(animation.targetRotation);
        diceAnimations.splice(i, 1);
        animation.onComplete(animation.result);
      }
    }
    for (const m of yourHand) {
      if (!m.userData.settled) continue;
      const target = m.userData.base + (m === hovered ? 0.12 : 0);
      m.position.y += (target - m.position.y) * 0.2;
      m.rotation.x += ((m === hovered ? 0.05 : 0) - m.rotation.x) * 0.2;
    }
    for (const hint of tutorialGroup.children) {
      const card = hint.userData.tutorialCard;
      if (!card) continue;
      if (hint.userData.tutorialTarget) {
        const origin = new THREE.Vector3(card.position.x, MAT_TOP + 0.18, card.position.z);
        const direction = hint.userData.tutorialTarget.clone().sub(origin);
        const length = direction.length();
        if (length > 0.3) {
          hint.position.copy(origin);
          hint.setDirection(direction.normalize());
          hint.setLength(length, 0.28, 0.18);
          hint.visible = true;
        } else hint.visible = false;
      } else {
        hint.position.set(card.position.x, card.position.y + 0.045, card.position.z);
        hint.rotation.y = card.rotation.y;
      }
    }
    if (preview) {
      const targetPosition = preview.closing ? preview.sourcePosition : PREVIEW_POSITION;
      const targetScale = preview.closing ? preview.sourceScale : PREVIEW_SCALE;
      const targetRotation = preview.closing
        ? preview.sourceRotation
        : PREVIEW_ROTATION.set(0.95 + pointer.y * 0.08, pointer.x * 0.14, -pointer.x * 0.04);
      preview.mesh.position.lerp(targetPosition, 0.16);
      preview.mesh.scale.lerp(targetScale, 0.16);
      preview.mesh.rotation.x = THREE.MathUtils.lerp(preview.mesh.rotation.x, targetRotation.x, 0.16);
      preview.mesh.rotation.y = THREE.MathUtils.lerp(preview.mesh.rotation.y, targetRotation.y, 0.16);
      preview.mesh.rotation.z = THREE.MathUtils.lerp(preview.mesh.rotation.z, targetRotation.z, 0.16);

        if (preview.closing && preview.mesh.position.distanceTo(targetPosition) < 0.02 &&
          preview.mesh.scale.distanceTo(targetScale) < 0.02) {
        group.remove(preview.mesh);
        preview = null;
        host.classList.remove('card-preview-open');
        document.body.classList.remove('card-preview-open');
      }
    }
    renderer.render(scene, camera);
  });

  return {
    deal, reset, resize, rollInitiative, clearInitiativeDice, setPlaymatOptions,
    setTurnActive, setDefenseActive, setReactionActive, setTutorialHints,
  };
}
