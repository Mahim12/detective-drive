function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Coordinates normalized input sources, vehicle physics simulation, and 3D model animation.
 */
export default class CarController {
  constructor(car, physics, inputOrInputs, spawn = { x: 0, z: 0, heading: 0 }) {
    this.car = car;
    this.physics = physics;
    this.inputs = Array.isArray(inputOrInputs)
      ? inputOrInputs
      : [inputOrInputs];
    this.spawn = { ...spawn };
    this.lastResetTriggered = false;

    this.reset();
  }

  reset() {
    this.physics.reset(this.spawn.x, this.spawn.z, this.spawn.heading);
    this.car.applyPhysicsState(this.physics.getState());
  }

  _readCombinedInput() {
    let accelerate = 0;
    let brake = 0;
    let steering = 0;
    let handbrake = false;
    let reset = false;

    for (const source of this.inputs) {
      if (!source) {
        continue;
      }
      const sample = source.getInput();
      accelerate += sample.accelerate ?? 0;
      brake += sample.brake ?? 0;
      steering += sample.steering ?? 0;
      handbrake = handbrake || Boolean(sample.handbrake);
      reset = reset || Boolean(sample.reset);
    }

    return {
      accelerate: clamp(accelerate, 0, 1),
      brake: clamp(brake, 0, 1),
      steering: clamp(steering, -1, 1),
      handbrake,
      reset,
    };
  }

  update(dt) {
    const controls = this._readCombinedInput();
    this.lastResetTriggered = controls.reset;

    if (controls.reset) {
      this.reset();
      return this.physics.getState();
    }

    const state = this.physics.update(controls, dt);
    this.car.applyPhysicsState(state);
    return state;
  }

  get state() {
    return this.physics.getState();
  }

  get speedKmh() {
    return Math.abs(this.physics.speed) * 3.6;
  }
}
