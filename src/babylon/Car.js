import {
  Quaternion,
  SceneLoader,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF/index.js";

const REQUIRED_NODES = [
  "CarRoot",
  "CarBody",
  "FrontLeftSteeringPivot",
  "FrontLeftWheel",
  "FrontRightSteeringPivot",
  "FrontRightWheel",
  "RearLeftWheel",
  "RearRightWheel",
];

function ensureQuaternion(node) {
  if (!node.rotationQuaternion) {
    node.rotationQuaternion = Quaternion.Identity();
  }
}

/**
 * Loads and animates the detective_sedan.glb vehicle hierarchy in Babylon.js.
 */
export default class Car {
  constructor(scene) {
    this.scene = scene;
    this.vehicleRoot = new TransformNode("VehicleRoot", scene);
    this.vehicleRoot.rotationQuaternion = Quaternion.Identity();

    this.meshes = [];
    this.nodes = {};
    this._tempForward = new Vector3(0, 0, 1);
  }

  async load(
    modelPath = "./models/detective_sedan.glb",
    shadowGenerator = null,
  ) {
    const lastSlash = modelPath.lastIndexOf("/");
    const rootUrl = lastSlash >= 0 ? modelPath.slice(0, lastSlash + 1) : "./";
    const fileName =
      lastSlash >= 0 ? modelPath.slice(lastSlash + 1) : modelPath;

    const result = await SceneLoader.ImportMeshAsync(
      "",
      rootUrl,
      fileName,
      this.scene,
    );

    this.meshes = result.meshes;

    // Parent glTF __root__ under VehicleRoot so original hierarchy and GLB transforms stay intact
    const gltfRoot = result.meshes[0];
    if (gltfRoot) {
      gltfRoot.parent = this.vehicleRoot;
    }

    for (const name of REQUIRED_NODES) {
      const node = this.scene.getNodeByName(name);
      if (!node) {
        throw new Error(
          `Missing expected vehicle node "${name}" in ${modelPath}`,
        );
      }
      ensureQuaternion(node);
      this.nodes[name] = node;
    }

    if (shadowGenerator) {
      for (const mesh of this.meshes) {
        if (mesh.getTotalVertices() > 0) {
          shadowGenerator.addShadowCaster(mesh, false);
        }
      }
    }

    return this;
  }

  applyPhysicsState(state) {
    this.vehicleRoot.position.set(state.x, 0, state.z);
    Quaternion.FromEulerAnglesToRef(
      0,
      state.heading,
      0,
      this.vehicleRoot.rotationQuaternion,
    );

    // Inside glTF __root__ (180 deg Y + Z scale -1), +Y rotation turns wheels left,
    // so negate steerAngle to match positive steerAngle = right turn.
    const visualSteer = -state.steerAngle;
    Quaternion.FromEulerAnglesToRef(
      0,
      visualSteer,
      0,
      this.nodes.FrontLeftSteeringPivot.rotationQuaternion,
    );
    Quaternion.FromEulerAnglesToRef(
      0,
      visualSteer,
      0,
      this.nodes.FrontRightSteeringPivot.rotationQuaternion,
    );

    // All four wheels spin around local X according to distance travelled / wheel radius.
    const wheelSpin = state.wheelRotation;
    Quaternion.FromEulerAnglesToRef(
      wheelSpin,
      0,
      0,
      this.nodes.FrontLeftWheel.rotationQuaternion,
    );
    Quaternion.FromEulerAnglesToRef(
      wheelSpin,
      0,
      0,
      this.nodes.FrontRightWheel.rotationQuaternion,
    );
    Quaternion.FromEulerAnglesToRef(
      wheelSpin,
      0,
      0,
      this.nodes.RearLeftWheel.rotationQuaternion,
    );
    Quaternion.FromEulerAnglesToRef(
      wheelSpin,
      0,
      0,
      this.nodes.RearRightWheel.rotationQuaternion,
    );

    // Subtle suspension pitch (local X) and roll (local Z) on CarBody only.
    Quaternion.FromEulerAnglesToRef(
      state.pitch,
      0,
      state.roll,
      this.nodes.CarBody.rotationQuaternion,
    );
  }

  get position() {
    return this.vehicleRoot.position;
  }

  getForwardDirection() {
    const yaw = this.vehicleRoot.rotationQuaternion
      ? this.vehicleRoot.rotationQuaternion.toEulerAngles().y
      : 0;
    this._tempForward.set(Math.sin(yaw), 0, Math.cos(yaw));
    return this._tempForward;
  }

  dispose() {
    this.vehicleRoot.dispose(false, true);
  }
}
