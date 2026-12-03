/**
 * Coordinates keyboard input, vehicle physics simulation, and 3D model animation.
 */
export default class CarController {
  constructor(car, physics, input, spawn = { x: 0, z: 0, heading: 0 }) {
    this.car = car;
    this.physics = physics;
    this.input = input;
    this.spawn = { ...spawn };
    this.lastResetTriggered = false;

    this.reset();
  }

  reset() {
    this.physics.reset(this.spawn.x, this.spawn.z, this.spawn.heading);
    this.car.applyPhysicsState(this.physics.getState());
  }

  update(dt) {
    const controls = this.input.getInput();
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
