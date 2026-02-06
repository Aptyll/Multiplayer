// ── Entity Interpolation ───────────────────────────────────────────
// Stores snapshot history for remote players and interpolates between
// the two snapshots that straddle (now - INTERP_DELAY) for smooth
// rendering without jitter.

const Interpolation = (() => {
  // entityId → [ { timestamp, x, y, angle, hp, dead, color } ]
  const buffers = new Map();
  // projectileId → [ { timestamp, x, y, ownerId } ]
  const projBuffers = new Map();

  const MAX_BUFFER_SIZE = 20; // keep last N snapshots

  function pushSnapshot(timestamp, players, myId) {
    for (const p of players) {
      if (p.id === myId) continue; // local player handled by prediction

      if (!buffers.has(p.id)) {
        buffers.set(p.id, []);
      }

      const buf = buffers.get(p.id);
      buf.push({
        timestamp,
        x: p.x,
        y: p.y,
        angle: p.angle,
        hp: p.hp,
        dead: p.dead,
        color: p.color,
      });

      // Evict old snapshots
      while (buf.length > MAX_BUFFER_SIZE) {
        buf.shift();
      }
    }

    // Remove buffers for players no longer present
    const currentIds = new Set(players.map((p) => p.id));
    for (const id of buffers.keys()) {
      if (!currentIds.has(id) || id === myId) {
        buffers.delete(id);
      }
    }
  }

  function getInterpolatedEntities(renderTimestamp) {
    const entities = [];

    for (const [id, buf] of buffers) {
      if (buf.length < 2) {
        // Not enough data to interpolate — just use latest
        if (buf.length === 1) {
          entities.push({ id, ...buf[0] });
        }
        continue;
      }

      // Find the two snapshots straddling renderTimestamp
      let prev = buf[0];
      let next = buf[1];
      for (let i = 1; i < buf.length; i++) {
        if (buf[i].timestamp >= renderTimestamp) {
          prev = buf[i - 1];
          next = buf[i];
          break;
        }
        // If renderTimestamp is past all snapshots, use last two
        prev = buf[i - 1];
        next = buf[i];
      }

      // Compute interpolation factor
      const range = next.timestamp - prev.timestamp;
      let t = range > 0 ? (renderTimestamp - prev.timestamp) / range : 1;
      t = Math.max(0, Math.min(1, t));

      entities.push({
        id,
        x: prev.x + (next.x - prev.x) * t,
        y: prev.y + (next.y - prev.y) * t,
        angle: lerpAngle(prev.angle, next.angle, t),
        hp: next.hp,
        dead: next.dead,
        color: next.color,
      });
    }

    return entities;
  }

  // ── Projectile interpolation ──────────────────────────────────────

  function pushProjectileSnapshot(timestamp, projectiles) {
    for (const p of projectiles) {
      if (!projBuffers.has(p.id)) {
        projBuffers.set(p.id, []);
      }

      const buf = projBuffers.get(p.id);
      buf.push({
        timestamp,
        x: p.x,
        y: p.y,
        ownerId: p.ownerId,
      });

      while (buf.length > MAX_BUFFER_SIZE) {
        buf.shift();
      }
    }

    // Remove buffers for projectiles no longer in the snapshot
    const currentIds = new Set(projectiles.map((p) => p.id));
    for (const id of projBuffers.keys()) {
      if (!currentIds.has(id)) {
        projBuffers.delete(id);
      }
    }
  }

  function getInterpolatedProjectiles(renderTimestamp) {
    const result = [];

    for (const [id, buf] of projBuffers) {
      if (buf.length < 2) {
        if (buf.length === 1) {
          result.push({ id, ...buf[0] });
        }
        continue;
      }

      // Find the two snapshots straddling renderTimestamp
      let prev = buf[0];
      let next = buf[1];
      for (let i = 1; i < buf.length; i++) {
        if (buf[i].timestamp >= renderTimestamp) {
          prev = buf[i - 1];
          next = buf[i];
          break;
        }
        prev = buf[i - 1];
        next = buf[i];
      }

      const range = next.timestamp - prev.timestamp;
      let t = range > 0 ? (renderTimestamp - prev.timestamp) / range : 1;
      t = Math.max(0, Math.min(1, t));

      result.push({
        id,
        x: prev.x + (next.x - prev.x) * t,
        y: prev.y + (next.y - prev.y) * t,
        ownerId: next.ownerId,
      });
    }

    return result;
  }

  // ── Utilities ────────────────────────────────────────────────────

  // Shortest-path angle interpolation
  function lerpAngle(a, b, t) {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  function clear() {
    buffers.clear();
    projBuffers.clear();
  }

  return {
    pushSnapshot,
    getInterpolatedEntities,
    pushProjectileSnapshot,
    getInterpolatedProjectiles,
    clear,
  };
})();
