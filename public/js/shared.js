// ── Shared Game Constants ──────────────────────────────────────────
// Used by both client modules and referenced on the server via its own copy.

const SHARED = {
  TICK_RATE: 20,                 // Server ticks per second
  TICK_INTERVAL: 1000 / 20,     // ms per tick (50)

  ARENA_W: 2000,
  ARENA_H: 2000,

  PLAYER_SPEED: 200,            // pixels per second
  PLAYER_RADIUS: 20,

  PROJECTILE_SPEED: 600,        // pixels per second
  PROJECTILE_RADIUS: 5,
  PROJECTILE_LIFETIME: 2000,    // ms before auto-remove

  MAX_HP: 100,
  DAMAGE: 20,
  RESPAWN_TIME: 2000,           // ms before respawn

  SHOOT_COOLDOWN: 250,          // ms between shots

  INTERP_DELAY: 100,            // ms of interpolation buffer for remote entities
};

// Make available to Node.js if loaded via require()
if (typeof module !== 'undefined' && module.exports) {
  module.exports = SHARED;
}
