// ── Canvas Renderer ────────────────────────────────────────────────
// Draws the arena grid, players (circle + direction), projectiles,
// HP bars, and a camera that follows the local player.

const Renderer = (() => {
  let canvas, ctx;
  let camera = { x: 0, y: 0 };

  function init(canvasEl) {
    canvas = canvasEl;
    ctx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }

  function getCamera() {
    return camera;
  }

  function render(localPlayer, remoteEntities, projectiles) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // ── Update camera to follow local player ──
    if (localPlayer) {
      camera.x = localPlayer.x;
      camera.y = localPlayer.y;
    }

    const offsetX = canvas.width / 2 - camera.x;
    const offsetY = canvas.height / 2 - camera.y;

    ctx.save();
    ctx.translate(offsetX, offsetY);

    drawArena();
    drawProjectiles(projectiles);

    // Draw remote players
    for (const entity of remoteEntities) {
      if (!entity.dead) {
        drawPlayer(entity);
      }
    }

    // Draw local player on top
    if (localPlayer && !localPlayer.dead) {
      drawPlayer({
        ...localPlayer,
        isLocal: true,
      });
    }

    ctx.restore();
  }

  function drawArena() {
    // Out-of-bounds darkened area (covers entire view)
    ctx.fillStyle = '#080b10';
    ctx.fillRect(-5000, -5000, SHARED.ARENA_W + 10000, SHARED.ARENA_H + 10000);

    // Arena background
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, SHARED.ARENA_W, SHARED.ARENA_H);

    // Grid
    ctx.strokeStyle = 'rgba(48, 54, 61, 0.6)';
    ctx.lineWidth = 1;
    const gridSize = 80;

    for (let x = 0; x <= SHARED.ARENA_W; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, SHARED.ARENA_H);
      ctx.stroke();
    }
    for (let y = 0; y <= SHARED.ARENA_H; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(SHARED.ARENA_W, y);
      ctx.stroke();
    }

    // Arena border
    ctx.strokeStyle = '#58a6ff';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, SHARED.ARENA_W, SHARED.ARENA_H);
  }

  function drawPlayer(player) {
    const { x, y, angle, hp, color } = player;
    const r = SHARED.PLAYER_RADIUS;

    // Outer glow for local player
    if (player.isLocal) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 15;
    }

    // Body circle
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;

    // Direction indicator (line from center)
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * (r + 10), y + Math.sin(angle) * (r + 10));
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.stroke();

    // HP bar
    const barW = r * 2.5;
    const barH = 5;
    const barX = x - barW / 2;
    const barY = y - r - 14;
    const hpRatio = hp / SHARED.MAX_HP;

    // Background
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(barX, barY, barW, barH);

    // Fill
    const hpColor = hpRatio > 0.5 ? '#3fb950' : hpRatio > 0.25 ? '#d29922' : '#f85149';
    ctx.fillStyle = hpColor;
    ctx.fillRect(barX, barY, barW * hpRatio, barH);

    // Border
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barW, barH);
  }

  function drawProjectiles(projectiles) {
    for (const p of projectiles) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, SHARED.PROJECTILE_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = '#ffea00';
      ctx.shadowColor = '#ffea00';
      ctx.shadowBlur = 8;
      ctx.fill();
    }
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }

  return { init, render, getCamera, resize };
})();
