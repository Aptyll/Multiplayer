// ── Main Entry Point ───────────────────────────────────────────────
// Boots socket connection, orchestrates the game loop, connects
// input → prediction → interpolation → renderer.

(() => {
  const canvas = document.getElementById('game-canvas');
  const socket = io();

  let myId = null;
  let connected = false;
  let lastServerTimestamp = 0;
  let serverTimeOffset = 0; // difference between server time and client time
  let debugVisible = false;
  let ping = 0;

  // FPS tracking
  let frameCount = 0;
  let fpsAccum = 0;
  let currentFps = 0;

  // ── DOM refs ─────────────────────────────────────────────────────
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  const hpValue = document.getElementById('hp-value');
  const playerCount = document.getElementById('player-count');
  const pingValue = document.getElementById('ping-value');
  const fpsValue = document.getElementById('fps-value');
  const debugPanel = document.getElementById('debug-panel');
  const debugTick = document.getElementById('debug-tick');
  const debugPending = document.getElementById('debug-pending');
  const debugInterp = document.getElementById('debug-interp');
  const debugX = document.getElementById('debug-x');
  const debugY = document.getElementById('debug-y');
  const respawnOverlay = document.getElementById('respawn-overlay');

  // ── Init modules ─────────────────────────────────────────────────
  Renderer.init(canvas);
  InputManager.init(canvas);

  // ── Socket events ────────────────────────────────────────────────
  socket.on('connect', () => {
    connected = true;
    statusDot.className = 'connected';
    statusText.textContent = 'Connected';
  });

  socket.on('disconnect', () => {
    connected = false;
    statusDot.className = 'disconnected';
    statusText.textContent = 'Disconnected';
    Interpolation.clear();
  });

  socket.on('welcome', (data) => {
    myId = data.id;
  });

  socket.on('state', (state) => {
    lastServerTimestamp = state.timestamp;
    // Estimate offset so we can compute "server time" on the client
    serverTimeOffset = state.timestamp - Date.now();

    // Feed remote entity interpolation
    Interpolation.pushSnapshot(state.timestamp, state.players, myId);

    // Feed projectile interpolation
    Interpolation.pushProjectileSnapshot(state.timestamp, state.projectiles);

    // Reconcile local player prediction
    const serverMe = state.players.find((p) => p.id === myId);
    if (serverMe) {
      if (!Prediction.getLocalPlayer()) {
        Prediction.init(serverMe);
      }
      Prediction.reconcile(state, myId);

      // Update HUD
      hpValue.textContent = serverMe.hp;
      playerCount.textContent = state.players.length;

      // Respawn overlay
      if (serverMe.dead) {
        respawnOverlay.classList.remove('hidden');
      } else {
        respawnOverlay.classList.add('hidden');
      }
    }

    // Debug
    debugTick.textContent = state.tick;
  });

  socket.on('ping-res', (timestamp) => {
    ping = Date.now() - timestamp;
    pingValue.textContent = ping;
  });

  // ── Ping loop ────────────────────────────────────────────────────
  setInterval(() => {
    if (connected) {
      socket.emit('ping-req', Date.now());
    }
  }, 2000);

  // ── Debug panel toggle ───────────────────────────────────────────
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Backquote') {
      debugVisible = !debugVisible;
      debugPanel.classList.toggle('hidden', !debugVisible);
    }
  });

  // ── Client Game Loop (requestAnimationFrame) ─────────────────────
  const CLIENT_DT = SHARED.TICK_INTERVAL / 1000; // use server tick dt for prediction physics

  let lastFrameTime = performance.now();

  function gameLoop(now) {
    requestAnimationFrame(gameLoop);

    const frameDt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;

    // FPS counter (update display once per second)
    frameCount++;
    fpsAccum += frameDt;
    if (fpsAccum >= 1) {
      currentFps = Math.round(frameCount / fpsAccum);
      fpsValue.textContent = currentFps;
      frameCount = 0;
      fpsAccum = 0;
    }

    if (!connected || !myId) return;

    const localPlayer = Prediction.getLocalPlayer();
    if (!localPlayer) return;

    // 1. Sample input & send to server
    if (!localPlayer.dead) {
      const input = InputManager.sample(Renderer.getCamera());
      socket.emit('input', input);

      // 2. Client-side prediction: apply locally
      Prediction.applyInput(input, CLIENT_DT);
      InputManager.pushPending(input);
    }

    // 3. Compute render timestamp for interpolation (server time - delay)
    const renderTimestamp = (Date.now() + serverTimeOffset) - SHARED.INTERP_DELAY;
    const remoteEntities = Interpolation.getInterpolatedEntities(renderTimestamp);
    const interpolatedProjectiles = Interpolation.getInterpolatedProjectiles(renderTimestamp);

    // 4. Render
    Renderer.render(localPlayer, remoteEntities, interpolatedProjectiles);

    // 5. Debug panel updates
    if (debugVisible) {
      debugPending.textContent = InputManager.getPendingInputs().length;
      debugInterp.textContent = SHARED.INTERP_DELAY;
      debugX.textContent = Math.round(localPlayer.x);
      debugY.textContent = Math.round(localPlayer.y);
    }
  }

  requestAnimationFrame(gameLoop);
})();
