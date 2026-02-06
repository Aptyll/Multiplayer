// ── Input Capture ──────────────────────────────────────────────────
// Tracks WASD/arrow keys, mouse position + click, packages inputs with
// sequence numbers, emits them to the server, and pushes to a pending
// buffer for client-side prediction.

const InputManager = (() => {
  const keys = {};
  let mouseX = 0;
  let mouseY = 0;
  let mouseDown = false;
  let seq = 0;
  let canvas = null;

  // Pending inputs buffer — prediction.js reads and reconciles against this
  const pendingInputs = [];

  function init(canvasEl) {
    canvas = canvasEl;

    window.addEventListener('keydown', (e) => {
      keys[e.code] = true;
    });

    window.addEventListener('keyup', (e) => {
      keys[e.code] = false;
    });

    canvas.addEventListener('mousemove', (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
    });

    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) mouseDown = true;
    });

    canvas.addEventListener('mouseup', (e) => {
      if (e.button === 0) mouseDown = false;
    });

    // Prevent right-click menu on canvas
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function sample(camera) {
    // Movement direction from keys
    let dx = 0;
    let dy = 0;
    if (keys['KeyW'] || keys['ArrowUp'])    dy -= 1;
    if (keys['KeyS'] || keys['ArrowDown'])  dy += 1;
    if (keys['KeyA'] || keys['ArrowLeft'])  dx -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) dx += 1;

    // Compute world-space mouse angle relative to the local player
    const worldMouseX = mouseX - canvas.width / 2 + camera.x;
    const worldMouseY = mouseY - canvas.height / 2 + camera.y;
    const angle = Math.atan2(worldMouseY - camera.y, worldMouseX - camera.x);

    seq++;

    const input = {
      seq,
      dx,
      dy,
      angle,
      shoot: mouseDown,
    };

    return input;
  }

  function getPendingInputs() {
    return pendingInputs;
  }

  function pushPending(input) {
    pendingInputs.push(input);
  }

  function clearProcessed(lastProcessedSeq) {
    // Remove all inputs the server has confirmed
    while (pendingInputs.length > 0 && pendingInputs[0].seq <= lastProcessedSeq) {
      pendingInputs.shift();
    }
  }

  return { init, sample, getPendingInputs, pushPending, clearProcessed };
})();
