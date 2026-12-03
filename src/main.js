import "./style.css";
import { Engine } from "@babylonjs/core";
import { createScene } from "./babylon/createScene.js";

async function bootstrap() {
  const container = document.getElementById("app");
  if (!container) {
    throw new Error("Missing #app container element");
  }

  const canvas = document.createElement("canvas");
  canvas.id = "renderCanvas";
  container.appendChild(canvas);

  const engine = new Engine(
    canvas,
    true,
    {
      preserveDrawingBuffer: false,
      stencil: true,
      antialias: true,
      powerPreference: "high-performance",
    },
    false,
  );

  const syncResolution = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    engine.setHardwareScalingLevel(1 / dpr);
    engine.resize();
  };

  syncResolution();

  const scene = await createScene(engine, container);

  engine.runRenderLoop(() => {
    scene.render();
  });

  window.addEventListener("resize", syncResolution);
  window.addEventListener("orientationchange", syncResolution);
}

bootstrap().catch((error) => {
  console.error("Failed to initialize Detective Drive Babylon scene:", error);
});
