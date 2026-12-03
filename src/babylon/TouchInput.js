function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function createIndicatorSvg(direction) {
  const paths = {
    left: "M10 3L5 8l5 5",
    right: "M6 3l5 5-5 5",
    up: "M3 10l5-5 5 5",
    down: "M3 6l5 5 5-5",
  };
  return `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[direction]}"/></svg>`;
}

function createJoystickElement(axis) {
  const base = document.createElement("div");
  base.className = `dd-joystick dd-joystick--${axis}`;

  const guide = document.createElement("div");
  guide.className = `dd-joystick-guide dd-joystick-guide--${axis}`;
  base.appendChild(guide);

  const dirs = axis === "horizontal" ? ["left", "right"] : ["up", "down"];
  for (const dir of dirs) {
    const indicator = document.createElement("span");
    indicator.className = `dd-joystick-indicator dd-joystick-indicator--${dir}`;
    indicator.innerHTML = createIndicatorSvg(dir);
    base.appendChild(indicator);
  }

  const thumb = document.createElement("div");
  thumb.className = "dd-joystick-thumb";
  base.appendChild(thumb);

  return { base, thumb };
}

/**
 * Dual virtual joystick touch controller using Pointer Events for landscape mobile play.
 * Exposes the same normalized getInput() interface as KeyboardInput.
 */
export default class TouchInput {
  constructor(container, options = {}) {
    this.container = container;
    this.deadzone = options.deadzone ?? 0.08;
    this.steeringSensitivity = options.steeringSensitivity ?? 1.0;
    this.throttleSensitivity = options.throttleSensitivity ?? 1.0;

    this.steering = 0;
    this.accelerate = 0;
    this.brake = 0;
    this.visible = false;

    this.overlay = document.createElement("div");
    this.overlay.className = "dd-touch-controls";
    this.overlay.setAttribute("aria-hidden", "true");

    const leftEl = createJoystickElement("horizontal");
    const rightEl = createJoystickElement("vertical");

    this.leftStick = {
      axis: "horizontal",
      base: leftEl.base,
      thumb: leftEl.thumb,
      pointerId: null,
      centerX: 0,
      centerY: 0,
      maxRadius: 44,
    };

    this.rightStick = {
      axis: "vertical",
      base: rightEl.base,
      thumb: rightEl.thumb,
      pointerId: null,
      centerX: 0,
      centerY: 0,
      maxRadius: 44,
    };

    this.overlay.appendChild(this.leftStick.base);
    this.overlay.appendChild(this.rightStick.base);
    this.container.appendChild(this.overlay);

    this._coarseQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(pointer: coarse)")
        : null;

    this._bindEvents();
    this.updateVisibility();
  }

  static isTouchDevice() {
    if (typeof window === "undefined") {
      return false;
    }
    const hasMatchMedia = typeof window.matchMedia === "function";
    const coarsePointer =
      hasMatchMedia && window.matchMedia("(pointer: coarse)").matches;
    const finePointer =
      hasMatchMedia && window.matchMedia("(pointer: fine)").matches;
    const anyCoarse =
      hasMatchMedia && window.matchMedia("(any-pointer: coarse)").matches;
    const hasTouchApi =
      "ontouchstart" in window || (navigator.maxTouchPoints ?? 0) > 0;

    return coarsePointer || ((anyCoarse || hasTouchApi) && !finePointer);
  }

  setSteeringSensitivity(value) {
    this.steeringSensitivity = Math.max(0.25, Math.min(2.5, value));
  }

  updateVisibility() {
    const shouldShow = TouchInput.isTouchDevice();
    if (shouldShow !== this.visible) {
      this.visible = shouldShow;
      this.overlay.classList.toggle("is-visible", shouldShow);
      if (!shouldShow) {
        this.resetAll();
      }
    }
    return this.visible;
  }

  _bindEvents() {
    this._onLeftDown = (e) => this._handlePointerDown(this.leftStick, e);
    this._onRightDown = (e) => this._handlePointerDown(this.rightStick, e);
    this._onLeftLostCapture = () => this._releaseStick(this.leftStick);
    this._onRightLostCapture = () => this._releaseStick(this.rightStick);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onResetAll = this.resetAll.bind(this);
    this._onVisibilityChange = () => {
      if (document.hidden) {
        this.resetAll();
      }
    };
    this._onMediaChange = () => this.updateVisibility();
    this._onContextMenu = (e) => e.preventDefault();

    this.leftStick.base.addEventListener("pointerdown", this._onLeftDown);
    this.rightStick.base.addEventListener("pointerdown", this._onRightDown);
    this.leftStick.base.addEventListener(
      "lostpointercapture",
      this._onLeftLostCapture,
    );
    this.rightStick.base.addEventListener(
      "lostpointercapture",
      this._onRightLostCapture,
    );
    this.overlay.addEventListener("contextmenu", this._onContextMenu);

    window.addEventListener("pointermove", this._onPointerMove, {
      passive: false,
    });
    window.addEventListener("pointerup", this._onPointerUp);
    window.addEventListener("pointercancel", this._onPointerUp);
    window.addEventListener("blur", this._onResetAll);
    window.addEventListener("pagehide", this._onResetAll);
    window.addEventListener("resize", this._onMediaChange);
    document.addEventListener("visibilitychange", this._onVisibilityChange);

    if (this._coarseQuery?.addEventListener) {
      this._coarseQuery.addEventListener("change", this._onMediaChange);
    }
  }

  _handlePointerDown(stick, event) {
    if (!this.visible || stick.pointerId !== null) {
      return;
    }

    event.preventDefault();
    stick.pointerId = event.pointerId;

    const rect = stick.base.getBoundingClientRect();
    const thumbRect = stick.thumb.getBoundingClientRect();
    stick.centerX = rect.left + rect.width / 2;
    stick.centerY = rect.top + rect.height / 2;
    stick.maxRadius = Math.max(24, (rect.width - thumbRect.width) / 2);

    stick.base.classList.add("is-active");
    if (typeof stick.base.setPointerCapture === "function") {
      try {
        stick.base.setPointerCapture(event.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported for synthetic events
      }
    }

    this._updateStickFromPoint(stick, event.clientX, event.clientY);
  }

  _handlePointerMove(event) {
    const stick = this._getStickByPointerId(event.pointerId);
    if (!stick) {
      return;
    }
    event.preventDefault();
    this._updateStickFromPoint(stick, event.clientX, event.clientY);
  }

  _handlePointerUp(event) {
    const stick = this._getStickByPointerId(event.pointerId);
    if (!stick) {
      return;
    }
    this._releaseStick(stick);
  }

  _getStickByPointerId(pointerId) {
    if (this.leftStick.pointerId === pointerId) {
      return this.leftStick;
    }
    if (this.rightStick.pointerId === pointerId) {
      return this.rightStick;
    }
    return null;
  }

  _updateStickFromPoint(stick, clientX, clientY) {
    let dx = clientX - stick.centerX;
    let dy = clientY - stick.centerY;

    const dist = Math.hypot(dx, dy);
    if (dist > stick.maxRadius && dist > 0) {
      const scale = stick.maxRadius / dist;
      dx *= scale;
      dy *= scale;
    }

    stick.thumb.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;

    if (stick.axis === "horizontal") {
      const normX = clamp(dx / stick.maxRadius, -1, 1);
      this.steering = this._applyCurve(normX, this.steeringSensitivity);
    } else {
      // Screen Y is downward, so upward drag (dy < 0) means accelerate
      const normY = clamp(-dy / stick.maxRadius, -1, 1);
      const shaped = this._applyCurve(normY, this.throttleSensitivity);
      this.accelerate = shaped > 0 ? shaped : 0;
      this.brake = shaped < 0 ? -shaped : 0;
    }
  }

  _applyCurve(rawValue, sensitivity) {
    const abs = Math.abs(rawValue);
    if (abs <= this.deadzone) {
      return 0;
    }
    const rescaled = (abs - this.deadzone) / (1 - this.deadzone);
    return clamp(Math.sign(rawValue) * rescaled * sensitivity, -1, 1);
  }

  _releaseStick(stick) {
    stick.pointerId = null;
    stick.base.classList.remove("is-active");
    stick.thumb.style.transform = "translate3d(0px, 0px, 0)";

    if (stick.axis === "horizontal") {
      this.steering = 0;
    } else {
      this.accelerate = 0;
      this.brake = 0;
    }
  }

  resetAll() {
    this._releaseStick(this.leftStick);
    this._releaseStick(this.rightStick);
  }

  /**
   * Returns normalized driving input matching KeyboardInput's contract.
   */
  getInput() {
    if (!this.visible) {
      return {
        accelerate: 0,
        brake: 0,
        steering: 0,
        handbrake: false,
        reset: false,
      };
    }

    return {
      accelerate: this.accelerate,
      brake: this.brake,
      steering: this.steering,
      handbrake: false,
      reset: false,
    };
  }

  dispose() {
    this.resetAll();

    this.leftStick.base.removeEventListener("pointerdown", this._onLeftDown);
    this.rightStick.base.removeEventListener("pointerdown", this._onRightDown);
    this.leftStick.base.removeEventListener(
      "lostpointercapture",
      this._onLeftLostCapture,
    );
    this.rightStick.base.removeEventListener(
      "lostpointercapture",
      this._onRightLostCapture,
    );
    this.overlay.removeEventListener("contextmenu", this._onContextMenu);

    window.removeEventListener("pointermove", this._onPointerMove);
    window.removeEventListener("pointerup", this._onPointerUp);
    window.removeEventListener("pointercancel", this._onPointerUp);
    window.removeEventListener("blur", this._onResetAll);
    window.removeEventListener("pagehide", this._onResetAll);
    window.removeEventListener("resize", this._onMediaChange);
    document.removeEventListener("visibilitychange", this._onVisibilityChange);

    if (this._coarseQuery?.removeEventListener) {
      this._coarseQuery.removeEventListener("change", this._onMediaChange);
    }

    this.overlay.remove();
  }
}
