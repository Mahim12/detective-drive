function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function moveToward(current, target, maxDelta) {
  if (Math.abs(target - current) <= maxDelta) {
    return target;
  }
  return current + Math.sign(target - current) * maxDelta;
}

function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

const DEFAULT_CONFIG = {
  wheelbase: 2.7,
  wheelRadius: 0.34,
  maxSpeed: 24,
  maxReverseSpeed: 8.5,
  acceleration: 9.5,
  reverseAcceleration: 6.5,
  brakeDeceleration: 19,
  handbrakeDeceleration: 28,
  rollingResistance: 1.5,
  aeroDrag: 0.016,
  maxSteerAngle: 0.56,
  highSpeedSteerDamping: 0.012,
  steerRate: 2.8,
  steerReturnRate: 4.0,
  reverseEngageDelay: 0.18,
  maxPitchForward: 0.036,
  maxPitchBackward: 0.028,
  maxBodyRoll: 0.045,
  pitchGain: 0.0028,
  rollGain: 0.0045,
  suspensionDamping: 8.5,
};

/**
 * Kinematic bicycle vehicle model with smooth state transitions and suspension animations.
 */
export default class CarPhysics {
  constructor(options = {}) {
    this.config = { ...DEFAULT_CONFIG, ...options };
    this.reset(0, 0, 0);
  }

  reset(x = 0, z = 0, heading = 0) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.speed = 0;
    this.steerAngle = 0;
    this.wheelRotation = 0;
    this.pitch = 0;
    this.roll = 0;
    this.longitudinalAccel = 0;
    this.lateralAccel = 0;
    this._brakedToStop = false;
    this._reverseDelayTimer = 0;
  }

  /**
   * Advances vehicle kinematics and visual animation parameters by dt seconds.
   */
  update(input, rawDt) {
    const dt = clamp(rawDt, 0, 0.05);
    if (dt <= 0) {
      return this.getState();
    }

    const cfg = this.config;
    const prevSpeed = this.speed;

    // 1. Gradual speed-sensitive steering so low-speed turns stay nimble while high-speed turns stay stable
    const effectiveMaxSteer =
      cfg.maxSteerAngle /
      (1 + cfg.highSpeedSteerDamping * this.speed * this.speed);
    const targetSteer = clamp(input.steering, -1, 1) * effectiveMaxSteer;
    const steerSpeed =
      Math.abs(targetSteer) > Math.abs(this.steerAngle)
        ? cfg.steerRate
        : cfg.steerReturnRate;
    this.steerAngle = moveToward(this.steerAngle, targetSteer, steerSpeed * dt);

    // 2. Longitudinal speed transitions (accelerate, brake, reverse, handbrake, coast)
    this._updateSpeed(input, dt);

    // 3. Bicycle kinematics integrated with midpoint heading
    const avgSpeed = 0.5 * (prevSpeed + this.speed);
    const distance = avgSpeed * dt;
    const yawRate = (avgSpeed / cfg.wheelbase) * Math.tan(this.steerAngle);
    const midHeading = this.heading + 0.5 * yawRate * dt;

    this.x += Math.sin(midHeading) * distance;
    this.z += Math.cos(midHeading) * distance;
    this.heading += yawRate * dt;

    // 4. Wheel spin proportional to distance travelled divided by wheel radius
    this.wheelRotation += distance / cfg.wheelRadius;

    // 5. Subtle body pitch (accel/brake) and roll (cornering)
    const rawLongAccel = (this.speed - prevSpeed) / dt;
    const rawLatAccel = avgSpeed * yawRate;

    this.longitudinalAccel = damp(this.longitudinalAccel, rawLongAccel, 10, dt);
    this.lateralAccel = damp(this.lateralAccel, rawLatAccel, 10, dt);

    // Positive pitch dips nose down (braking forward); negative lifts nose up (accelerating forward)
    const targetPitch = clamp(
      -this.longitudinalAccel * cfg.pitchGain,
      -cfg.maxPitchBackward,
      cfg.maxPitchForward,
    );
    // Lateral accel > 0 when turning right (+X); body leans outward (-X -> negative Z roll)
    const targetRoll = clamp(
      -this.lateralAccel * cfg.rollGain,
      -cfg.maxBodyRoll,
      cfg.maxBodyRoll,
    );

    this.pitch = damp(this.pitch, targetPitch, cfg.suspensionDamping, dt);
    this.roll = damp(this.roll, targetRoll, cfg.suspensionDamping, dt);

    return this.getState();
  }

  _updateSpeed(input, dt) {
    const cfg = this.config;
    const dragDecel =
      cfg.rollingResistance + cfg.aeroDrag * this.speed * this.speed;

    if (input.handbrake) {
      this.speed = moveToward(this.speed, 0, cfg.handbrakeDeceleration * dt);
      this._brakedToStop = this.speed === 0;
      this._reverseDelayTimer = 0;
      return;
    }

    if (input.accelerate > 0) {
      this._brakedToStop = false;
      this._reverseDelayTimer = 0;

      if (this.speed < -0.15) {
        this.speed = moveToward(this.speed, 0, cfg.brakeDeceleration * dt);
      } else {
        const speedNorm = clamp(this.speed / cfg.maxSpeed, 0, 1);
        const torqueFalloff = 1 - 0.35 * speedNorm;
        const nextSpeed =
          this.speed + cfg.acceleration * torqueFalloff * input.accelerate * dt;
        this.speed = Math.min(nextSpeed, cfg.maxSpeed);
      }
      return;
    }

    if (input.brake > 0) {
      if (this.speed > 0.15) {
        this.speed = moveToward(
          this.speed,
          0,
          cfg.brakeDeceleration * input.brake * dt,
        );
        if (this.speed === 0) {
          this._brakedToStop = true;
          this._reverseDelayTimer = cfg.reverseEngageDelay;
        }
      } else if (this._brakedToStop && this._reverseDelayTimer > 0) {
        this.speed = 0;
        this._reverseDelayTimer = Math.max(0, this._reverseDelayTimer - dt);
      } else {
        this._brakedToStop = false;
        const revNorm = clamp(-this.speed / cfg.maxReverseSpeed, 0, 1);
        const torqueFalloff = 1 - 0.3 * revNorm;
        const nextSpeed =
          this.speed -
          cfg.reverseAcceleration * torqueFalloff * input.brake * dt;
        this.speed = Math.max(nextSpeed, -cfg.maxReverseSpeed);
      }
      return;
    }

    // Coasting: rolling resistance + aerodynamic drag
    this._brakedToStop = false;
    this._reverseDelayTimer = 0;
    this.speed = moveToward(this.speed, 0, dragDecel * dt);
    if (Math.abs(this.speed) < 0.03) {
      this.speed = 0;
    }
  }

  getState() {
    return {
      x: this.x,
      z: this.z,
      heading: this.heading,
      speed: this.speed,
      steerAngle: this.steerAngle,
      wheelRotation: this.wheelRotation,
      pitch: this.pitch,
      roll: this.roll,
    };
  }
}
