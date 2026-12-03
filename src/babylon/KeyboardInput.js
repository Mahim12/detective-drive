const DRIVING_CODES = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
]);

/**
 * Tracks keyboard controls for driving, handbrake, and vehicle reset.
 */
export default class KeyboardInput {
  constructor(target = window) {
    this.target = target;
    this.pressed = new Set();
    this.resetRequested = false;

    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onBlur = this._handleBlur.bind(this);

    this.target.addEventListener("keydown", this._onKeyDown, {
      passive: false,
    });
    this.target.addEventListener("keyup", this._onKeyUp);
    this.target.addEventListener("blur", this._onBlur);
  }

  _handleKeyDown(event) {
    if (DRIVING_CODES.has(event.code)) {
      event.preventDefault();
    }

    if (event.code === "KeyR" && !event.repeat) {
      this.resetRequested = true;
    }

    this.pressed.add(event.code);
  }

  _handleKeyUp(event) {
    this.pressed.delete(event.code);
  }

  _handleBlur() {
    this.pressed.clear();
  }

  /**
   * Returns normalized driving input for the current frame.
   */
  getInput() {
    const accelerate = this.pressed.has("ArrowUp") ? 1 : 0;
    const brake = this.pressed.has("ArrowDown") ? 1 : 0;
    const steerLeft = this.pressed.has("ArrowLeft") ? 1 : 0;
    const steerRight = this.pressed.has("ArrowRight") ? 1 : 0;
    const handbrake = this.pressed.has("Space");

    const reset = this.resetRequested;
    this.resetRequested = false;

    return {
      accelerate,
      brake,
      steering: steerRight - steerLeft,
      handbrake,
      reset,
    };
  }

  dispose() {
    this.target.removeEventListener("keydown", this._onKeyDown);
    this.target.removeEventListener("keyup", this._onKeyUp);
    this.target.removeEventListener("blur", this._onBlur);
    this.pressed.clear();
  }
}
