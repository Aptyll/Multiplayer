// ── Real-Time Multiplayer Arena — Authoritative Server ─────────────
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const SHARED = require('./public/js/shared.js');

// ── Express + Socket.io setup ──────────────────────────────────────
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  pingInterval: 2000,
  pingTimeout: 5000,
});

app.use(express.static(path.join(__dirname, 'public')));

// ── Game State ─────────────────────────────────────────────────────
const players = new Map();   // socketId → Player
let projectiles = [];        // { id, ownerId, x, y, vx, vy, born }
let nextProjectileId = 0;
let currentTick = 0;

const PLAYER_COLORS = [
  '#00e5ff', '#ff4081', '#76ff03', '#ffea00',
  '#e040fb', '#ff6e40', '#64ffda', '#d500f9',
];

function randomSpawn() {
  const pad = SHARED.PLAYER_RADIUS * 2;
  return {
    x: pad + Math.random() * (SHARED.ARENA_W - pad * 2),
    y: pad + Math.random() * (SHARED.ARENA_H - pad * 2),
  };
}

function createPlayer(id) {
  const pos = randomSpawn();
  return {
    id,
    x: pos.x,
    y: pos.y,
    angle: 0,
    hp: SHARED.MAX_HP,
    color: PLAYER_COLORS[players.size % PLAYER_COLORS.length],
    lastSeq: 0,
    inputQueue: [],
    lastShotTime: 0,
    dead: false,
    respawnAt: 0,
  };
}

// ── Physics helpers ────────────────────────────────────────────────
function clampToArena(x, y, radius) {
  return {
    x: Math.max(radius, Math.min(SHARED.ARENA_W - radius, x)),
    y: Math.max(radius, Math.min(SHARED.ARENA_H - radius, y)),
  };
}

function circleCollision(ax, ay, ar, bx, by, br) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy < (ar + br) * (ar + br);
}

function applyInput(player, input, dt) {
  // Normalize diagonal movement
  let dx = input.dx;
  let dy = input.dy;
  const mag = Math.sqrt(dx * dx + dy * dy);
  if (mag > 0) {
    dx /= mag;
    dy /= mag;
  }

  player.x += dx * SHARED.PLAYER_SPEED * dt;
  player.y += dy * SHARED.PLAYER_SPEED * dt;

  const clamped = clampToArena(player.x, player.y, SHARED.PLAYER_RADIUS);
  player.x = clamped.x;
  player.y = clamped.y;

  player.angle = input.angle;
}

// ── Connection handling ────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`[+] ${socket.id} connected`);

  const player = createPlayer(socket.id);
  players.set(socket.id, player);

  // Tell the new client their ID
  socket.emit('welcome', { id: socket.id });

  socket.on('input', (input) => {
    const p = players.get(socket.id);
    if (!p || p.dead) return;
    // Buffer inputs — server will drain them each tick
    p.inputQueue.push(input);
  });

  socket.on('ping-req', (timestamp) => {
    socket.emit('ping-res', timestamp);
  });

  socket.on('disconnect', () => {
    console.log(`[-] ${socket.id} disconnected`);
    players.delete(socket.id);
  });
});

// ── Authoritative Game Loop (fixed timestep) ──────────────────────
const DT = SHARED.TICK_INTERVAL / 1000; // seconds per tick

function gameTick() {
  const now = Date.now();
  currentTick++;

  // 1. Process player inputs
  for (const [id, player] of players) {
    // Handle respawn
    if (player.dead) {
      if (now >= player.respawnAt) {
        const pos = randomSpawn();
        player.x = pos.x;
        player.y = pos.y;
        player.hp = SHARED.MAX_HP;
        player.dead = false;
        player.inputQueue = [];
      }
      continue;
    }

    // Drain all queued inputs
    while (player.inputQueue.length > 0) {
      const input = player.inputQueue.shift();
      applyInput(player, input, DT);
      player.lastSeq = input.seq;

      // Handle shooting
      if (input.shoot && now - player.lastShotTime >= SHARED.SHOOT_COOLDOWN) {
        player.lastShotTime = now;
        const vx = Math.cos(input.angle) * SHARED.PROJECTILE_SPEED;
        const vy = Math.sin(input.angle) * SHARED.PROJECTILE_SPEED;
        projectiles.push({
          id: nextProjectileId++,
          ownerId: id,
          x: player.x + Math.cos(input.angle) * (SHARED.PLAYER_RADIUS + SHARED.PROJECTILE_RADIUS + 2),
          y: player.y + Math.sin(input.angle) * (SHARED.PLAYER_RADIUS + SHARED.PROJECTILE_RADIUS + 2),
          vx,
          vy,
          born: now,
        });
      }
    }
  }

  // 2. Move projectiles
  for (const proj of projectiles) {
    proj.x += proj.vx * DT;
    proj.y += proj.vy * DT;
  }

  // 3. Projectile–player collision
  for (const proj of projectiles) {
    if (proj.removed) continue;
    for (const [id, player] of players) {
      if (player.dead || id === proj.ownerId) continue;
      if (circleCollision(proj.x, proj.y, SHARED.PROJECTILE_RADIUS, player.x, player.y, SHARED.PLAYER_RADIUS)) {
        player.hp -= SHARED.DAMAGE;
        proj.removed = true;
        if (player.hp <= 0) {
          player.hp = 0;
          player.dead = true;
          player.respawnAt = now + SHARED.RESPAWN_TIME;
        }
        break;
      }
    }
  }

  // 4. Remove projectiles that hit walls, expired, or hit a player
  projectiles = projectiles.filter((p) => {
    if (p.removed) return false;
    if (Date.now() - p.born > SHARED.PROJECTILE_LIFETIME) return false;
    if (p.x < 0 || p.x > SHARED.ARENA_W || p.y < 0 || p.y > SHARED.ARENA_H) return false;
    return true;
  });

  // 5. Broadcast state to each client (with per-client yourSeq)
  const playersArr = [];
  for (const [, p] of players) {
    playersArr.push({
      id: p.id,
      x: p.x,
      y: p.y,
      angle: p.angle,
      hp: p.hp,
      color: p.color,
      dead: p.dead,
    });
  }

  const projectilesArr = projectiles.map((p) => ({
    id: p.id,
    x: p.x,
    y: p.y,
    ownerId: p.ownerId,
  }));

  for (const [id, player] of players) {
    const socket = io.sockets.sockets.get(id);
    if (!socket) continue;
    socket.emit('state', {
      tick: currentTick,
      timestamp: now,
      players: playersArr,
      projectiles: projectilesArr,
      yourSeq: player.lastSeq,
    });
  }
}

setInterval(gameTick, SHARED.TICK_INTERVAL);

// ── Start server ───────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Arena server listening on http://localhost:${PORT}`);
});
