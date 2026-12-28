export function nodeSeed(id: string) {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index++) {
    hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

export function createOrbitProjection(yaw: number, pitch: number, distance: number) {
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);

  return (x: number, y: number, z: number) => {
    const rotatedX = x * cosYaw - z * sinYaw;
    const rotatedZ = x * sinYaw + z * cosYaw;
    const depth = y * sinPitch + rotatedZ * cosPitch;
    const perspective = distance / Math.max(distance - depth, distance * 0.45);
    return {
      x: rotatedX * perspective,
      y: (y * cosPitch - rotatedZ * sinPitch) * perspective,
      depth,
      perspective,
    };
  };
}

export function createGraphOrbit(
  canvas: HTMLCanvasElement,
  draggable: boolean,
  motionPreference: MediaQueryList,
  signal: AbortSignal
) {
  let targetYaw = 0.48;
  let targetPitch = 0.3;
  let yaw = motionPreference.matches ? targetYaw : -0.65;
  let pitch = motionPreference.matches ? targetPitch : 0.05;
  let lastFrame = performance.now();
  let pointer: { id: number; x: number; y: number } | undefined;
  let moved = false;

  function orbit(dx: number, dy: number) {
    targetYaw += dx * 0.007;
    targetPitch = Math.max(-1.25, Math.min(1.25, targetPitch + dy * 0.007));
  }

  canvas.style.touchAction = draggable ? 'none' : 'auto';
  canvas.style.cursor = draggable ? 'grab' : '';

  if (draggable) {
    canvas.addEventListener(
      'pointerdown',
      (event) => {
        if (!event.isPrimary || event.button !== 0) return;
        moved = false;
        pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
        canvas.setPointerCapture(event.pointerId);
      },
      { signal }
    );

    canvas.addEventListener(
      'pointermove',
      (event) => {
        if (!pointer || event.pointerId !== pointer.id) return;
        const dx = event.clientX - pointer.x;
        const dy = event.clientY - pointer.y;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        canvas.style.cursor = 'grabbing';
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        orbit(dx, dy);
      },
      { signal }
    );

    canvas.addEventListener(
      'lostpointercapture',
      (event) => {
        if (event.pointerId !== pointer?.id) return;
        pointer = undefined;
        canvas.style.cursor = 'grab';
      },
      { signal }
    );

    const directions = new Map([
      ['ArrowLeft', [-28, 0]],
      ['ArrowRight', [28, 0]],
      ['ArrowUp', [0, -28]],
      ['ArrowDown', [0, 28]],
    ]);
    canvas.addEventListener(
      'keydown',
      (event) => {
        const direction = directions.get(event.key);
        if (!direction) return;
        event.preventDefault();
        orbit(direction[0], direction[1]);
      },
      { signal }
    );
  }

  return {
    canSelect: () => !moved,
    projection(time: number, distance: number) {
      const elapsed = Math.max(0, time - lastFrame);
      lastFrame = time;
      const amount = motionPreference.matches ? 1 : 1 - Math.exp(-elapsed / 120);
      yaw += (targetYaw - yaw) * amount;
      pitch += (targetPitch - pitch) * amount;
      return createOrbitProjection(yaw, pitch, distance);
    },
  };
}
