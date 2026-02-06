// ── Client-Side Prediction + Server Reconciliation ─────────────────
// Applies inputs locally for instant feedback, then corrects position
// when the server's authoritative state arrives by replaying any
// unacknowledged inputs on top.

const Prediction = (() => {
  // Local copy of own player state (predicted)
  let localPlayer = null;

  function init(serverPlayer) {
    localPlayer = {
      x: serverPlayer.x,
      y: serverPlayer.y,
      angle: serverPlayer.angle,
      hp: serverPlayer.hp,
      dead: serverPlayer.dead,
      color: serverPlayer.color,
    };
  }

  function getLocalPlayer() {
    return localPlayer;
  }

  // Apply a single input locally (same physics as server)
  function applyInput(input, dt) {
    if (!localPlayer || localPlayer.dead) return;

    let dx = input.dx;
    let dy = input.dy;
    const mag = Math.sqrt(dx * dx + dy * dy);
    if (mag > 0) {
      dx /= mag;
      dy /= mag;
    }

    localPlayer.x += dx * SHARED.PLAYER_SPEED * dt;
    localPlayer.y += dy * SHARED.PLAYER_SPEED * dt;

    // Clamp to arena bounds
    localPlayer.x = Math.max(SHARED.PLAYER_RADIUS, Math.min(SHARED.ARENA_W - SHARED.PLAYER_RADIUS, localPlayer.x));
    localPlayer.y = Math.max(SHARED.PLAYER_RADIUS, Math.min(SHARED.ARENA_H - SHARED.PLAYER_RADIUS, localPlayer.y));

    localPlayer.angle = input.angle;
  }

  // Reconcile with authoritative server state
  function reconcile(serverState, myId) {
    const serverMe = serverState.players.find((p) => p.id === myId);
    if (!serverMe) return;

    // Update non-predicted fields
    localPlayer.hp = serverMe.hp;
    localPlayer.dead = serverMe.dead;
    localPlayer.color = serverMe.color;

    if (serverMe.dead) {
      localPlayer.x = serverMe.x;
      localPlayer.y = serverMe.y;
      return;
    }

    // Snap to server position
    localPlayer.x = serverMe.x;
    localPlayer.y = serverMe.y;
    localPlayer.angle = serverMe.angle;

    // Clear inputs the server has processed
    InputManager.clearProcessed(serverState.yourSeq);

    // Re-apply remaining pending inputs
    const dt = SHARED.TICK_INTERVAL / 1000;
    const pending = InputManager.getPendingInputs();
    for (const input of pending) {
      applyInput(input, dt);
    }
  }

  return { init, getLocalPlayer, applyInput, reconcile };
})();
