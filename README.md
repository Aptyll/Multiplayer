# Multiplayer Arena

A real-time multiplayer top-down arena shooter built from scratch with vanilla JavaScript. No game engine, no framework — just raw WebSockets, an authoritative server, and the three netcode techniques that make modern multiplayer games feel responsive over the internet: **client-side prediction**, **server reconciliation**, and **entity interpolation**.

This README explains the full tech stack, how every system works, and how you could build something like this yourself.

---

## Table of Contents

1. [Tech Stack](#tech-stack)
2. [Project Structure](#project-structure)
3. [Getting Started](#getting-started)
4. [Architecture Overview](#architecture-overview)
5. [The Authoritative Server](#the-authoritative-server)
6. [The Network Model](#the-network-model)
7. [Client-Side Prediction](#client-side-prediction)
8. [Server Reconciliation](#server-reconciliation)
9. [Entity Interpolation](#entity-interpolation)
10. [Projectile Interpolation](#projectile-interpolation)
11. [The Client Game Loop](#the-client-game-loop)
12. [Input Handling](#input-handling)
13. [The Renderer](#the-renderer)
14. [Shooting & Projectiles](#shooting--projectiles)
15. [Collision Detection](#collision-detection)
16. [Health, Death & Respawn](#health-death--respawn)
17. [Time Synchronization](#time-synchronization)
18. [Debugging Tools](#debugging-tools)
19. [Shared Constants](#shared-constants)
20. [How to Build This Yourself](#how-to-build-this-yourself)
21. [Common Pitfalls](#common-pitfalls)
22. [Further Reading](#further-reading)

---

## Tech Stack

| Layer | Technology | Why |
|-------|-----------|-----|
| **Runtime** | Node.js | Fast, single-threaded event loop — perfect for a game server that ticks at 20 Hz |
| **HTTP Server** | Express 4 | Serves static files. That's it. One route. |
| **Networking** | Socket.IO 4 | WebSocket abstraction with automatic reconnection, fallback transports, and room support. Gives us reliable real-time bidirectional communication without writing protocol code. |
| **Client Rendering** | HTML5 Canvas 2D | Direct pixel control, no DOM overhead. A single `<canvas>` element handles the entire game world. |
| **Client Logic** | Vanilla JavaScript (ES6 modules via IIFEs) | No build step, no bundler, no framework. Each module is a revealing module pattern IIFE that exposes a clean public API. |
| **Styling** | CSS3 | Dark-mode UI with `backdrop-filter` blur, CSS custom properties, and minimal DOM overlays for HUD elements. |

**Total dependencies: 2** — `express` and `socket.io`. That's it.

---

## Project Structure

```
csp2/
├── server.js                 # Authoritative game server (tick loop, physics, networking)
├── package.json              # Dependencies and scripts
├── README.md                 # You are here
└── public/                   # Static client files
    ├── index.html            # Single-page HTML shell
    ├── css/
    │   └── style.css         # Dark-mode UI styling
    └── js/
        ├── shared.js         # Constants shared between client & server
        ├── input.js          # Keyboard/mouse capture, input packaging
        ├── prediction.js     # Client-side prediction & reconciliation
        ├── interpolation.js  # Snapshot interpolation for remote entities
        ├── renderer.js       # Canvas 2D rendering (camera, world, entities)
        └── main.js           # Entry point — wires everything together
```

---

## Getting Started

```bash
# Clone and install
npm install

# Development (auto-restarts on file changes)
npm run dev

# Production
npm start
```

Open `http://localhost:3000` in multiple browser tabs to test multiplayer locally.

**Controls:**
- **WASD / Arrow Keys** — Move
- **Mouse** — Aim
- **Left Click** — Shoot
- **Backtick (`)** — Toggle debug panel

---

## Architecture Overview

The game uses a **client-server architecture** with an **authoritative server**. This means:

```
┌─────────────────────────────────────────────────────────────────────┐
│                        SERVER (20 TPS)                              │
│                                                                     │
│  ┌──────────┐   ┌──────────────┐   ┌────────────┐   ┌───────────┐ │
│  │  Input    │──▶│   Physics    │──▶│ Collision  │──▶│ Broadcast │ │
│  │  Queue    │   │  (movement,  │   │ Detection  │   │  State    │ │
│  │          │   │ projectiles) │   │            │   │           │ │
│  └──────────┘   └──────────────┘   └────────────┘   └───────────┘ │
└─────────────────────────────────────────────────────────────────────┘
        ▲ inputs                              │ state snapshots
        │                                     ▼
┌─────────────────────────────────────────────────────────────────────┐
│                     CLIENT (60 FPS)                                  │
│                                                                     │
│  ┌──────────┐   ┌──────────────┐   ┌──────────────┐   ┌──────────┐│
│  │  Input   │──▶│  Prediction  │   │Interpolation │   │ Renderer ││
│  │ Sampling │   │  (local)     │   │  (remote)    │──▶│ (canvas) ││
│  └──────────┘   └──────────────┘   └──────────────┘   └──────────┘│
└─────────────────────────────────────────────────────────────────────┘
```

- The **server** is the single source of truth. It runs the physics simulation at a fixed 20 ticks per second. Clients never decide where they are — the server does.
- The **client** renders at 60 FPS. It uses prediction to make the local player feel responsive and interpolation to make remote players look smooth.
- Inputs flow **up** (client → server). State flows **down** (server → client).

---

## The Authoritative Server

The server (`server.js`) owns the entire game state:

- A `Map` of all connected players (position, health, angle, death state)
- An array of all active projectiles (position, velocity, owner, birth time)
- A tick counter and fixed-timestep game loop

### The Tick Loop

Every 50ms (20 times per second), the server runs one "tick":

```
┌─────────────────────────────────────────────────────┐
│                   GAME TICK                          │
│                                                      │
│  1. Process input queues for all players             │
│     ├── Dead? Check respawn timer                    │
│     └── Alive? Apply movement + check shoot          │
│                                                      │
│  2. Move all projectiles (position += velocity * dt) │
│                                                      │
│  3. Check projectile-player collisions               │
│     ├── On hit: deal damage, mark projectile dead    │
│     └── HP ≤ 0? Kill player, schedule respawn        │
│                                                      │
│  4. Remove dead/expired/out-of-bounds projectiles    │
│                                                      │
│  5. Broadcast state snapshot to every client          │
│     └── Includes per-client `yourSeq` for            │
│         reconciliation                                │
└─────────────────────────────────────────────────────┘
```

The fixed timestep (`dt = 50ms = 0.05s`) is critical — it means physics are deterministic regardless of server load. Every calculation uses the same delta time.

### Why 20 TPS?

20 ticks per second is a deliberate tradeoff:

- **Low enough** to keep bandwidth and CPU reasonable (each tick broadcasts state to every client)
- **High enough** that the 50ms gaps between updates are invisible once interpolation fills them in
- Most competitive FPS games run at 20-128 tick. 20 is the baseline that "feels good" with proper interpolation.

---

## The Network Model

Communication uses two Socket.IO events:

### Client → Server

| Event | Payload | Frequency |
|-------|---------|-----------|
| `input` | `{ seq, dx, dy, angle, shoot }` | Every frame (~60/s) |
| `ping-req` | `timestamp` | Every 2 seconds |

### Server → Client

| Event | Payload | Frequency |
|-------|---------|-----------|
| `welcome` | `{ id }` | Once on connect |
| `state` | `{ tick, timestamp, players[], projectiles[], yourSeq }` | Every tick (20/s) |
| `ping-res` | `timestamp` | Response to ping-req |

The `state` event is the backbone. Every tick, the server sends the **entire world state** to every client. This is simple and correct — at this scale, it works fine. For hundreds of players, you'd switch to delta compression or area-of-interest filtering.

The `yourSeq` field is the key to reconciliation — it tells each client "I've processed all your inputs up to this sequence number."

---

## Client-Side Prediction

**The problem:** Without prediction, pressing W wouldn't move your character until the input round-trips to the server and back. At 50ms ping, that's a 50ms delay before you see yourself move. At 150ms, it's unplayable.

**The solution:** Apply inputs locally *immediately*, before the server confirms them.

### How It Works

```
Frame 1: Player presses W
  ├── Send input { seq: 42, dy: -1 } to server
  ├── Apply locally: player.y -= speed * dt   ← INSTANT feedback
  └── Store in pendingInputs[]: { seq: 42, dy: -1 }

Frame 2: Player still holding W
  ├── Send input { seq: 43, dy: -1 } to server
  ├── Apply locally: player.y -= speed * dt
  └── Store in pendingInputs[]: { seq: 42 }, { seq: 43 }

... 50ms later: Server state arrives with yourSeq: 42
  ├── Server says player is at position Y=487
  ├── Snap local player to Y=487 (server is truth)
  ├── Remove inputs with seq ≤ 42 from pending
  └── Re-apply remaining inputs (seq: 43) on top
      └── Final position accounts for both server truth
          and not-yet-processed inputs
```

The prediction module (`prediction.js`) uses the exact same physics as the server — same speed, same clamping, same delta time. This means the predicted position almost always matches what the server will calculate. When it does match, the player sees no correction at all.

### The Physics Must Match

This is the single most important rule of client-side prediction: **the client and server must run identical physics**. Both use:

- `SHARED.PLAYER_SPEED` (200 px/s)
- Diagonal normalization (dividing by √2)
- Arena boundary clamping
- The same `dt` value (derived from `SHARED.TICK_INTERVAL`)

If even one of these differs, the client will constantly predict wrong positions and the player will see rubber-banding.

---

## Server Reconciliation

Reconciliation is what happens when the server's authoritative state arrives and we need to merge it with our local prediction.

### The Algorithm

```javascript
function reconcile(serverState, myId) {
  const serverMe = serverState.players.find(p => p.id === myId);

  // 1. Always trust the server for non-predicted state
  localPlayer.hp = serverMe.hp;
  localPlayer.dead = serverMe.dead;
  localPlayer.color = serverMe.color;

  // 2. Snap to server position (this IS the truth)
  localPlayer.x = serverMe.x;
  localPlayer.y = serverMe.y;
  localPlayer.angle = serverMe.angle;

  // 3. Discard inputs the server has already processed
  InputManager.clearProcessed(serverState.yourSeq);

  // 4. Re-apply inputs the server hasn't seen yet
  for (const input of InputManager.getPendingInputs()) {
    applyInput(input, dt);
  }
}
```

### Why Re-Apply?

When the server says "you're at position X", that reflects inputs up to sequence N. But the client has already applied inputs N+1, N+2, N+3 locally. If we just snap to the server position, those extra inputs would be lost and the player would teleport backward. Re-applying them preserves the smooth feel.

---

## Entity Interpolation

**The problem:** Remote players update at 20 Hz (every 50ms). If you render them at their raw server positions, they teleport between spots — it looks terrible.

**The solution:** Buffer two snapshots and render between them, smoothly sliding from one position to the next.

### The Interpolation Buffer

For each remote entity, we maintain a time-ordered list of position snapshots:

```
Entity "player_abc" buffer:
  [0] { timestamp: 1000, x: 100, y: 200 }
  [1] { timestamp: 1050, x: 110, y: 195 }
  [2] { timestamp: 1100, x: 120, y: 190 }
  [3] { timestamp: 1150, x: 130, y: 185 }
```

### Render Timestamp

We don't render at "now" — we render **100ms in the past**:

```javascript
const renderTimestamp = serverTime - INTERP_DELAY;  // 100ms behind
```

This guarantees we (almost) always have a snapshot on both sides of our render time, giving us two points to interpolate between.

### The Lerp

```
renderTimestamp = 1075  (halfway between snapshots 1 and 2)

prev = { timestamp: 1050, x: 110, y: 195 }
next = { timestamp: 1100, x: 120, y: 190 }

t = (1075 - 1050) / (1100 - 1050) = 0.5

result.x = 110 + (120 - 110) * 0.5 = 115
result.y = 195 + (190 - 195) * 0.5 = 192.5
```

At 60 FPS, this produces buttery-smooth movement from just 20 updates per second.

### Angle Interpolation

Angles need special handling because of wrapping. Lerping from 350 to 10 should go through 360/0, not backwards through 180. The `lerpAngle` function finds the shortest rotational path:

```javascript
function lerpAngle(a, b, t) {
  let diff = b - a;
  while (diff > Math.PI)  diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
```

### Why 100ms Delay?

The delay (`INTERP_DELAY`) must be at least as long as the gap between server ticks (50ms). We use 100ms (2 ticks) to provide a safety margin — even if one packet arrives late, we still have data to interpolate with. The tradeoff is that remote players are rendered 100ms behind real-time, but this is imperceptible in practice.

---

## Projectile Interpolation

Projectiles use the exact same interpolation system as remote players. Without it, bullets would visibly "pop" between positions every 50ms — very noticeable given their high speed (600 px/s).

### How It Works

Each projectile gets its own snapshot buffer in `interpolation.js`:

```
Projectile #17 buffer:
  [0] { timestamp: 1000, x: 500, y: 300 }
  [1] { timestamp: 1050, x: 530, y: 300 }  // moved 30px in 50ms
  [2] { timestamp: 1100, x: 560, y: 300 }
```

At render time, the same straddle-and-lerp algorithm produces smooth positions between these snapshots. A bullet traveling at 600 px/s moves 30 pixels per tick — interpolation fills in the 29 positions between those jumps.

Projectile buffers are automatically cleaned up when a projectile disappears from the server snapshot (it hit something, expired, or left the arena).

---

## The Client Game Loop

The client runs a standard `requestAnimationFrame` loop at the display's refresh rate (typically 60 FPS):

```
┌─────────────────────────────────────────────────────────────┐
│                    EACH FRAME                                │
│                                                              │
│  1. Sample keyboard + mouse input                            │
│  2. Send input to server via WebSocket                       │
│  3. Apply input locally (client-side prediction)             │
│  4. Compute render timestamp (server time - 100ms)           │
│  5. Interpolate remote players at render timestamp           │
│  6. Interpolate projectiles at render timestamp              │
│  7. Render everything to canvas                              │
│     ├── Arena (grid, borders)                                │
│     ├── Projectiles (yellow, glowing)                        │
│     ├── Remote players (interpolated)                        │
│     └── Local player (predicted, drawn on top)               │
│  8. Update HUD / debug panel                                 │
└─────────────────────────────────────────────────────────────┘
```

The key insight: the client loop runs at 60 FPS but server updates arrive at 20 Hz. Prediction and interpolation bridge the 3:1 ratio so everything looks smooth.

---

## Input Handling

The `InputManager` module (`input.js`) captures raw browser events and packages them into structured input objects.

### Input Packet

```javascript
{
  seq: 42,          // Monotonically increasing sequence number
  dx: -1,           // Horizontal: -1 (left), 0 (none), 1 (right)
  dy: 0,            // Vertical: -1 (up), 0 (none), 1 (down)
  angle: 1.2217,    // Mouse aim angle in radians
  shoot: true       // Left mouse button held
}
```

### Angle Calculation

The aim angle is computed from the mouse position relative to the player's world position:

```javascript
const worldMouseX = mouseX - canvas.width / 2 + camera.x;
const worldMouseY = mouseY - canvas.height / 2 + camera.y;
const angle = Math.atan2(worldMouseY - camera.y, worldMouseX - camera.x);
```

This converts screen-space mouse coordinates into a world-space angle from the player to the cursor.

### Pending Input Buffer

Every input that's sent to the server is also stored in a `pendingInputs` array. These are kept until the server acknowledges them (via `yourSeq`), at which point they're removed. Any remaining pending inputs get re-applied during reconciliation.

---

## The Renderer

The renderer (`renderer.js`) uses a 2D canvas with a camera system that follows the local player.

### Camera

The camera is dead-simple: it's always centered on the local player.

```javascript
camera.x = localPlayer.x;
camera.y = localPlayer.y;

const offsetX = canvas.width / 2 - camera.x;
const offsetY = canvas.height / 2 - camera.y;
ctx.translate(offsetX, offsetY);
```

After this transform, all drawing code uses world coordinates directly.

### Draw Order

1. **Arena** — Dark out-of-bounds fill, arena background, 80px grid, blue border
2. **Projectiles** — Yellow circles with glow (`shadowBlur`)
3. **Remote players** — Colored circles with direction lines and HP bars
4. **Local player** — Same as remote but drawn on top with an outer glow to distinguish from others

### Player Rendering

Each player is drawn as:
- A filled circle in their assigned color
- A white stroke border
- A direction line showing where they're aiming
- An HP bar above their head (green → yellow → red as health drops)

---

## Shooting & Projectiles

### Server-Side Creation

When the server processes an input with `shoot: true` and the cooldown (250ms) has elapsed:

1. Calculate velocity from the player's aim angle: `vx = cos(angle) * 600, vy = sin(angle) * 600`
2. Spawn position at the player's edge (radius + projectile radius + 2px padding to avoid self-collision)
3. Record birth time for lifetime tracking
4. Push to the projectiles array

### Projectile Lifecycle

```
Born → Move each tick → Check collisions → Remove if:
  ├── Hit a player (deal 20 damage)
  ├── Lifetime exceeded (2000ms)
  └── Out of arena bounds
```

### Client-Side Rendering

Projectiles are rendered as yellow circles with a glow effect. Thanks to interpolation, they glide smoothly between the 20 Hz server updates.

---

## Collision Detection

The server uses **circle-circle collision** — the simplest and fastest 2D collision check:

```javascript
function circleCollision(x1, y1, r1, x2, y2, r2) {
  const dx = x1 - x2;
  const dy = y1 - y2;
  return dx * dx + dy * dy <= (r1 + r2) * (r1 + r2);
}
```

No square root needed — comparing squared distances against the squared sum of radii is both cheaper and equivalent.

Collision is checked every tick between all projectiles and all players (skipping the projectile's owner and dead players).

---

## Health, Death & Respawn

- **Max HP:** 100
- **Damage per hit:** 20 (5 hits to kill)
- **Respawn time:** 2 seconds

When a player's HP hits 0:
1. Server sets `player.dead = true` and `player.respawnAt = now + 2000`
2. Client shows a full-screen "YOU DIED" overlay with backdrop blur
3. Dead players can't move or shoot (inputs are ignored)
4. After 2 seconds, the server respawns the player at a random position with full HP
5. Client hides the overlay and resumes normal play

---

## Time Synchronization

For interpolation to work, the client needs to know "server time". We estimate it simply:

```javascript
serverTimeOffset = state.timestamp - Date.now();
```

This is updated every tick. It's not perfectly accurate (it doesn't account for one-way latency), but it's stable enough for interpolation. The 100ms buffer in `INTERP_DELAY` absorbs the inaccuracy.

The render timestamp is then:

```javascript
const renderTimestamp = Date.now() + serverTimeOffset - INTERP_DELAY;
```

This gives us a point in "server time" that's 100ms in the past — right where we want to interpolate.

---

## Debugging Tools

Press **backtick (`)** to toggle the debug panel. It shows:

| Metric | What It Means |
|--------|---------------|
| **Server Tick** | Current tick number on the server |
| **Pending Inputs** | Inputs sent but not yet acknowledged by the server. High values = high latency. |
| **Interp Delay** | The interpolation buffer delay (100ms). |
| **Local X / Y** | Your predicted position. Compare with the server to see prediction accuracy. |

The HUD (always visible) shows:
- **Connection status** (green/red dot)
- **HP** (current health)
- **Players** (connected count)
- **Ping** (round-trip latency in ms)
- **FPS** (client frame rate)

---

## Shared Constants

`shared.js` defines constants used by both client and server. This is critical for prediction accuracy — if the client uses different values than the server, prediction will be wrong and players will see constant rubber-banding.

```javascript
const SHARED = {
  TICK_RATE: 20,                // Server ticks per second
  TICK_INTERVAL: 1000 / 20,    // 50ms per tick

  ARENA_W: 2000,               // Arena dimensions
  ARENA_H: 2000,

  PLAYER_SPEED: 200,           // Pixels per second
  PLAYER_RADIUS: 20,

  PROJECTILE_SPEED: 600,       // Pixels per second
  PROJECTILE_RADIUS: 5,
  PROJECTILE_LIFETIME: 2000,   // Auto-remove after 2s

  MAX_HP: 100,
  DAMAGE: 20,                  // Per hit
  RESPAWN_TIME: 2000,          // 2 seconds

  SHOOT_COOLDOWN: 250,         // Min time between shots

  INTERP_DELAY: 100,           // Interpolation buffer (ms)
};
```

On the server, this file is loaded via `require()`. On the client, it's loaded as a `<script>` tag before all other modules.

---

## How to Build This Yourself

If you want to build a smooth multiplayer game from scratch, here's the order to tackle it:

### Step 1: Authoritative Server with a Fixed Tick Loop

Start with a Node.js server that runs a `setInterval` game loop. Store all game state on the server. Accept raw inputs from clients (not positions!) and apply them server-side. Broadcast the full state every tick.

**Key decisions:**
- Tick rate: 20 Hz is a solid starting point
- Use a fixed `dt` derived from your tick interval for deterministic physics

### Step 2: Dumb Client (No Prediction)

Build a client that sends inputs and renders the server state directly. It will feel laggy — that's expected. But it will be *correct*. Get this working first.

### Step 3: Client-Side Prediction

Add a prediction module that applies inputs locally using the same physics as the server. Tag each input with a sequence number. Store inputs in a pending buffer.

**The test:** Your character should respond instantly to WASD. You should see no difference between 10ms and 200ms ping (for your own character).

### Step 4: Server Reconciliation

When server state arrives, snap to the server position and re-apply pending inputs. This corrects any prediction errors while maintaining responsiveness.

**The test:** Simulate packet loss or lag spikes. Your character should briefly "snap" but immediately resume smooth movement.

### Step 5: Entity Interpolation

Buffer snapshots for remote entities. Render them at `serverTime - 100ms`, interpolating between the two surrounding snapshots.

**The test:** Remote players should glide smoothly even at 20 TPS. No teleporting, no jitter.

### Step 6: Projectile Interpolation

Apply the same interpolation technique to projectiles. Fast-moving objects benefit the most from interpolation since the per-tick position jumps are largest.

### Step 7: Polish

- HUD with connection status, HP, ping, FPS
- Debug panel for development
- Death/respawn overlay
- Camera system
- Visual effects (glows, color-coded HP bars)

---

## Common Pitfalls

### 1. Physics Mismatch Between Client and Server
If the client uses `speed * frameDt` but the server uses `speed * tickDt`, positions will diverge and the player will rubber-band. Always use the same `dt` for prediction that the server uses for simulation.

### 2. Forgetting to Normalize Diagonal Movement
Moving diagonally at full speed on both axes gives `√2 ≈ 1.41x` the intended speed. Both client and server must normalize the input vector.

### 3. Interpolation Delay Too Low
If `INTERP_DELAY` is less than your tick interval, you'll frequently run out of snapshots to interpolate between and entities will freeze or jitter. Use at least 2x the tick interval.

### 4. Not Cleaning Up Stale Buffers
When a player disconnects or a projectile is destroyed, their interpolation buffer must be removed. Otherwise you'll render ghost entities at their last known position.

### 5. Sending Positions Instead of Inputs
Never let the client tell the server "I'm at position X." Clients send *inputs* (keys pressed, mouse angle). The server applies them. This prevents cheating and keeps the server authoritative.

### 6. Applying Inputs Out of Order
Inputs must be processed in sequence order. The server buffers them in a queue and drains it each tick, preserving ordering.

---

## Further Reading

These are the foundational resources for real-time multiplayer game networking:

- **[Gabriel Gambetta: Fast-Paced Multiplayer](https://www.gabrielgambetta.com/client-server-game-architecture.html)** — The definitive 4-part series on client-server game architecture. Covers prediction, reconciliation, and interpolation with interactive diagrams. This project implements all four parts.

- **[Valve Developer Wiki: Source Multiplayer Networking](https://developer.valvesoftware.com/wiki/Source_Multiplayer_Networking)** — How Valve's Source engine handles prediction, interpolation, and lag compensation. The gold standard for FPS networking.

- **[Glenn Fiedler: Networking for Game Programmers](https://gafferongames.com/categories/game-networking/)** — Deep dives into UDP vs TCP, snapshot interpolation, state synchronization, and more. Essential reading for anyone going beyond WebSockets to raw UDP.

- **[Overwatch GDC Talk: Networking Scripted Weapons and Abilities](https://www.youtube.com/watch?v=W3aieHjyNvw)** — How Blizzard handles prediction for complex abilities. Shows how the principles in this project scale to production.

---

## License

MIT
