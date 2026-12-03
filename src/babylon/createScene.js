import {
  Color3,
  Color4,
  Constants,
  DirectionalLight,
  DynamicTexture,
  FreeCamera,
  HemisphericLight,
  MeshBuilder,
  PBRMaterial,
  RawCubeTexture,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Texture,
  Vector3,
} from "@babylonjs/core";

import Car from "./Car.js";
import CarController from "./CarController.js";
import CarPhysics from "./CarPhysics.js";
import KeyboardInput from "./KeyboardInput.js";
import TouchInput from "./TouchInput.js";

const GROUND_SIZE = 320;
const TRACK_RADIUS = 32.5;
const TRACK_STRAIGHT_HALF = 55;
const ROAD_WIDTH = 13;

function createOfflineEnvironmentTexture(scene) {
  const size = 32;
  const faces = [];

  const zenith = [42, 64, 98];
  const horizon = [132, 152, 176];
  const ground = [45, 50, 56];

  const faceDirs = [
    (u, v) => [1, -v, -u], // +X
    (u, v) => [-1, -v, u], // -X
    (u, v) => [u, 1, v], // +Y
    (u, v) => [u, -1, -v], // -Y
    (u, v) => [u, -v, 1], // +Z
    (u, v) => [-u, -v, -1], // -Z
  ];

  for (let f = 0; f < 6; f += 1) {
    const buffer = new Uint8Array(size * size * 4);
    const dirFn = faceDirs[f];

    for (let y = 0; y < size; y += 1) {
      const v = (2 * (y + 0.5)) / size - 1;
      for (let x = 0; x < size; x += 1) {
        const u = (2 * (x + 0.5)) / size - 1;
        const [dx, dy, dz] = dirFn(u, v);
        const len = Math.hypot(dx, dy, dz) || 1;
        const ny = dy / len;

        let r;
        let g;
        let b;
        if (ny >= 0) {
          const t = Math.pow(ny, 0.65);
          r = horizon[0] + (zenith[0] - horizon[0]) * t;
          g = horizon[1] + (zenith[1] - horizon[1]) * t;
          b = horizon[2] + (zenith[2] - horizon[2]) * t;
        } else {
          const t = Math.min(1, Math.pow(-ny, 0.5) * 1.4);
          r = horizon[0] + (ground[0] - horizon[0]) * t;
          g = horizon[1] + (ground[1] - horizon[1]) * t;
          b = horizon[2] + (ground[2] - horizon[2]) * t;
        }

        const idx = (y * size + x) * 4;
        buffer[idx] = Math.round(r);
        buffer[idx + 1] = Math.round(g);
        buffer[idx + 2] = Math.round(b);
        buffer[idx + 3] = 255;
      }
    }

    faces.push(buffer);
  }

  const cube = new RawCubeTexture(
    scene,
    faces,
    size,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  cube.coordinatesMode = Texture.CUBIC_MODE;
  return cube;
}

function createSkyDome(scene) {
  const skyTex = new DynamicTexture(
    "skyGradient",
    { width: 16, height: 256 },
    scene,
    false,
  );
  const ctx = skyTex.getContext();
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, "#0f1726");
  grad.addColorStop(0.42, "#22344d");
  grad.addColorStop(0.54, "#4b627b");
  grad.addColorStop(0.65, "#2b3640");
  grad.addColorStop(1.0, "#1c2228");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);
  skyTex.update();

  const skyMat = new StandardMaterial("skyMat", scene);
  skyMat.backFaceCulling = false;
  skyMat.disableLighting = true;
  skyMat.emissiveTexture = skyTex;
  skyMat.fogEnabled = false;

  const skyDome = MeshBuilder.CreateSphere(
    "skyDome",
    { diameter: 460, segments: 16 },
    scene,
  );
  skyDome.material = skyMat;
  skyDome.isPickable = false;
  skyDome.infiniteDistance = true;
  return skyDome;
}

function createTestEnvironment(scene, shadowGenerator) {
  const texSize = 2048;
  const groundTex = new DynamicTexture("roadTexture", texSize, scene, true);
  const ctx = groundTex.getContext();
  const scale = texSize / GROUND_SIZE;

  const toPxX = (wx) => texSize / 2 + wx * scale;
  const toPxY = (wz) => texSize / 2 - wz * scale;

  // Base terrain
  ctx.fillStyle = "#293531";
  ctx.fillRect(0, 0, texSize, texSize);

  // Subtle 10m spatial reference grid
  ctx.strokeStyle = "rgba(255, 255, 255, 0.055)";
  ctx.lineWidth = 1.5;
  for (let m = -GROUND_SIZE / 2; m <= GROUND_SIZE / 2; m += 10) {
    const px = toPxX(m);
    const py = toPxY(m);
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, texSize);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(texSize, py);
    ctx.stroke();
  }

  // Loop path helper: straightaway along x=0, return along x=2*TRACK_RADIUS
  const loopCenterX = TRACK_RADIUS;
  const traceLoopPath = () => {
    ctx.beginPath();
    ctx.moveTo(toPxX(0), toPxY(-TRACK_STRAIGHT_HALF));
    ctx.lineTo(toPxX(0), toPxY(TRACK_STRAIGHT_HALF));
    ctx.arc(
      toPxX(loopCenterX),
      toPxY(TRACK_STRAIGHT_HALF),
      TRACK_RADIUS * scale,
      Math.PI,
      0,
      false,
    );
    ctx.lineTo(toPxX(TRACK_RADIUS * 2), toPxY(-TRACK_STRAIGHT_HALF));
    ctx.arc(
      toPxX(loopCenterX),
      toPxY(-TRACK_STRAIGHT_HALF),
      TRACK_RADIUS * scale,
      0,
      Math.PI,
      false,
    );
    ctx.closePath();
  };

  // Infield skidpad circle for steering & turning-radius tests
  ctx.fillStyle = "#31363c";
  ctx.beginPath();
  ctx.arc(toPxX(loopCenterX), toPxY(0), 20 * scale, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 2;
  for (const ringRadius of [8, 14, 19.5]) {
    ctx.beginPath();
    ctx.arc(toPxX(loopCenterX), toPxY(0), ringRadius * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Road shoulder curb
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  traceLoopPath();
  ctx.strokeStyle = "#4d555e";
  ctx.lineWidth = (ROAD_WIDTH + 2.2) * scale;
  ctx.stroke();

  // Road asphalt surface
  traceLoopPath();
  ctx.strokeStyle = "#2b3036";
  ctx.lineWidth = ROAD_WIDTH * scale;
  ctx.stroke();

  // Outer & inner white edge lines
  const drawEdgeLoop = (offsetRadius) => {
    ctx.beginPath();
    ctx.moveTo(toPxX(-offsetRadius), toPxY(-TRACK_STRAIGHT_HALF));
    ctx.lineTo(toPxX(-offsetRadius), toPxY(TRACK_STRAIGHT_HALF));
    ctx.arc(
      toPxX(loopCenterX),
      toPxY(TRACK_STRAIGHT_HALF),
      (TRACK_RADIUS + offsetRadius) * scale,
      Math.PI,
      0,
      false,
    );
    ctx.lineTo(
      toPxX(TRACK_RADIUS * 2 + offsetRadius),
      toPxY(-TRACK_STRAIGHT_HALF),
    );
    ctx.arc(
      toPxX(loopCenterX),
      toPxY(-TRACK_STRAIGHT_HALF),
      (TRACK_RADIUS + offsetRadius) * scale,
      0,
      Math.PI,
      false,
    );
    ctx.closePath();
    ctx.stroke();
  };

  ctx.strokeStyle = "rgba(236, 240, 244, 0.78)";
  ctx.lineWidth = 0.24 * scale;
  drawEdgeLoop(ROAD_WIDTH / 2 - 0.55);
  drawEdgeLoop(-(ROAD_WIDTH / 2 - 0.55));

  // Dashed yellow centerline
  traceLoopPath();
  ctx.strokeStyle = "#e6b84c";
  ctx.lineWidth = 0.22 * scale;
  ctx.setLineDash([2.4 * scale, 2.4 * scale]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Start / reset box at (0, 0)
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.lineWidth = 0.22 * scale;
  ctx.strokeRect(toPxX(-1.6), toPxY(2.8), 3.2 * scale, 5.6 * scale);

  groundTex.update();
  groundTex.anisotropicFilteringLevel = 8;

  const groundMat = new PBRMaterial("groundMat", scene);
  groundMat.albedoTexture = groundTex;
  groundMat.roughness = 0.92;
  groundMat.metallic = 0.02;

  const ground = MeshBuilder.CreateGround(
    "ground",
    { width: GROUND_SIZE, height: GROUND_SIZE, subdivisions: 2 },
    scene,
  );
  ground.material = groundMat;
  ground.receiveShadows = true;
  ground.isPickable = false;
  ground.freezeWorldMatrix();

  // Lightweight roadside bollards for speed/parallax cues
  const bollardMat = new PBRMaterial("bollardMat", scene);
  bollardMat.albedoColor = new Color3(0.86, 0.52, 0.18);
  bollardMat.roughness = 0.55;
  bollardMat.metallic = 0.1;

  const baseBollard = MeshBuilder.CreateCylinder(
    "bollardTemplate",
    { diameterTop: 0.22, diameterBottom: 0.3, height: 0.85, tessellation: 10 },
    scene,
  );
  baseBollard.material = bollardMat;
  baseBollard.isVisible = false;

  const markerPositions = [];
  for (let z = -48; z <= 48; z += 16) {
    markerPositions.push([-9.2, z]);
    markerPositions.push([TRACK_RADIUS * 2 + 9.2, z]);
  }
  for (let i = 1; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI;
    const outerR = TRACK_RADIUS + 9.2;
    markerPositions.push([
      loopCenterX - Math.cos(angle) * outerR,
      TRACK_STRAIGHT_HALF + Math.sin(angle) * outerR,
    ]);
    markerPositions.push([
      loopCenterX - Math.cos(angle) * outerR,
      -TRACK_STRAIGHT_HALF - Math.sin(angle) * outerR,
    ]);
  }

  markerPositions.forEach(([mx, mz], index) => {
    const bollard = baseBollard.createInstance(`bollard_${index}`);
    bollard.position.set(mx, 0.425, mz);
    bollard.isPickable = false;
    bollard.freezeWorldMatrix();
    shadowGenerator.addShadowCaster(bollard, false);
  });

  return ground;
}

function createHud(container) {
  const hud = document.createElement("div");
  hud.style.cssText = [
    "position: fixed",
    "left: max(14px, env(safe-area-inset-left))",
    "top: max(14px, env(safe-area-inset-top))",
    "padding: 10px 14px",
    "border-radius: 10px",
    "background: rgba(15, 22, 32, 0.72)",
    "backdrop-filter: blur(6px)",
    "-webkit-backdrop-filter: blur(6px)",
    "color: #f1f5f9",
    "font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    "font-size: 13px",
    "line-height: 1.4",
    "pointer-events: none",
    "user-select: none",
    "border: 1px solid rgba(255, 255, 255, 0.12)",
    "z-index: 10",
  ].join(";");

  const speedRow = document.createElement("div");
  speedRow.style.cssText =
    "font-size: 18px; font-weight: 700; letter-spacing: 0.02em;";
  speedRow.textContent = "0 km/h";

  const controlsRow = document.createElement("div");
  controlsRow.style.cssText =
    "margin-top: 3px; font-size: 11px; color: rgba(226, 232, 240, 0.8);";
  controlsRow.textContent = "Arrows: Drive  ·  Space: Handbrake  ·  R: Reset";

  hud.appendChild(speedRow);
  hud.appendChild(controlsRow);
  container.appendChild(hud);

  return {
    update(speedKmh, speedSigned, isTouchActive = false) {
      const rounded = Math.round(speedKmh);
      const gear = rounded === 0 ? "N" : speedSigned < -0.05 ? "R" : "D";
      speedRow.textContent = `${rounded} km/h  [${gear}]`;
      controlsRow.style.display = isTouchActive ? "none" : "block";
    },
    dispose() {
      hud.remove();
    },
  };
}

/**
 * Builds the Babylon.js driving prototype scene and wires vehicle updates and follow camera.
 */
export async function createScene(engine, container) {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.11, 0.16, 0.24, 1);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogColor = new Color3(0.22, 0.29, 0.38);
  scene.fogDensity = 0.0028;

  scene.environmentTexture = createOfflineEnvironmentTexture(scene);
  scene.environmentIntensity = 0.7;

  createSkyDome(scene);

  // Ambient + Directional lights
  const ambientLight = new HemisphericLight(
    "ambientLight",
    new Vector3(0, 1, 0),
    scene,
  );
  ambientLight.diffuse = new Color3(0.72, 0.82, 0.96);
  ambientLight.groundColor = new Color3(0.22, 0.24, 0.27);
  ambientLight.intensity = 0.75;

  const sunLight = new DirectionalLight(
    "sunLight",
    new Vector3(-0.45, -0.82, 0.35).normalize(),
    scene,
  );
  sunLight.position = new Vector3(18, 36, -14);
  sunLight.diffuse = new Color3(1.0, 0.94, 0.85);
  sunLight.intensity = 2.0;
  sunLight.orthoLeft = -16;
  sunLight.orthoRight = 16;
  sunLight.orthoTop = 16;
  sunLight.orthoBottom = -16;
  sunLight.shadowMinZ = 2;
  sunLight.shadowMaxZ = 90;

  const shadowGenerator = new ShadowGenerator(1024, sunLight);
  shadowGenerator.usePoissonSampling = true;

  createTestEnvironment(scene, shadowGenerator);

  // Vehicle setup
  const car = new Car(scene);
  await car.load("./models/detective_sedan.glb", shadowGenerator);

  const physics = new CarPhysics();
  const keyboardInput = new KeyboardInput(window);
  const touchInput = new TouchInput(container);
  const controller = new CarController(
    car,
    physics,
    [keyboardInput, touchInput],
    {
      x: 0,
      z: 0,
      heading: 0,
    },
  );

  // Third-person follow camera
  const camera = new FreeCamera(
    "followCamera",
    new Vector3(0, 2.6, -7.4),
    scene,
  );
  camera.minZ = 0.2;
  camera.maxZ = 500;
  camera.fov = 0.78;

  const cameraTarget = new Vector3(0, 1.05, 2.2);
  const desiredPos = new Vector3();
  const desiredTarget = new Vector3();

  const updateFollowCamera = (dt, snap = false) => {
    const state = controller.state;
    const fx = Math.sin(state.heading);
    const fz = Math.cos(state.heading);

    const followDistance = 7.4 + Math.abs(state.speed) * 0.055;
    const followHeight = 2.65;
    const lookAhead = 2.4;
    const lookHeight = 1.05;

    desiredPos.set(
      state.x - fx * followDistance,
      followHeight,
      state.z - fz * followDistance,
    );
    desiredTarget.set(
      state.x + fx * lookAhead,
      lookHeight,
      state.z + fz * lookAhead,
    );

    if (snap) {
      camera.position.copyFrom(desiredPos);
      cameraTarget.copyFrom(desiredTarget);
    } else {
      const posAlpha = 1 - Math.exp(-6.5 * dt);
      const lookAlpha = 1 - Math.exp(-9.5 * dt);
      Vector3.LerpToRef(camera.position, desiredPos, posAlpha, camera.position);
      Vector3.LerpToRef(cameraTarget, desiredTarget, lookAlpha, cameraTarget);
    }

    camera.setTarget(cameraTarget);
  };

  updateFollowCamera(0, true);

  const hud = createHud(container);

  scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    const state = controller.update(dt);

    sunLight.position.set(state.x + 18, 36, state.z - 14);
    updateFollowCamera(dt, controller.lastResetTriggered);
    hud.update(controller.speedKmh, state.speed, touchInput.visible);
  });

  scene.onDisposeObservable.add(() => {
    keyboardInput.dispose();
    touchInput.dispose();
    hud.dispose();
  });

  // Expose lightweight state accessor for automated inspection/debugging
  if (typeof window !== "undefined") {
    window.__detectiveDrive = {
      scene,
      car,
      physics,
      controller,
      camera,
      keyboardInput,
      touchInput,
    };
  }

  return scene;
}
