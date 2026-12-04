/**
 * Core simulation tuning. Units: metres, seconds, radians.
 * Roblox reference: 1 stud ~= 0.28 m. Roblox default WalkSpeed 16 studs/s ~= 4.5 m/s; the
 * Roblox game used a faster walk, so these values are tuned for "feels the same".
 * SOURCE: PLACEHOLDER until Roblox scripts are extracted (P1).
 */
export const SIM = {
  tickHz: 30,
  snapshotHz: 20,
  inputHz: 30,
  /** Seconds of interpolation delay for remote entities on clients. */
  interpDelay: 0.1,
} as const;

export const CHARACTER = {
  radius: 0.45,
  height: 1.8,
  eyeHeight: 1.55,
  walkSpeed: 7,
  sprintSpeed: 11,
  carryBagSpeedMul: 0.8,
  accelGround: 60,
  accelAir: 12,
  jumpSpeed: 7.5,
  gravity: 24,
  stepHeight: 0.45,
  maxHealth: 100,
  respawnSeconds: 5,
  spawnProtectSeconds: 5,
  turnLerp: 14,
} as const;

export const WORLD = {
  /** Players outside this radius are pushed back (no swimming in the MVP). */
  playableRadius: 207,
  killY: -20,
} as const;

export const CAMERA = {
  distance: 6.5,
  minDistance: 2.5,
  maxDistance: 11,
  vehicleDistance: 10,
  height: 1.6,
  shoulderOffset: 0.6,
  minPitch: -1.2,
  maxPitch: 0.75,
  mouseSensitivity: 0.0026,
  touchSensitivity: 0.006,
  collisionPadding: 0.25,
  /** Radius of the camera's collision sphere; keeps the near plane out of walls. */
  cameraRadius: 0.4,
  /** Hide your own character when the camera is pushed closer than this. */
  hideSelfDistance: 1.4,
  /** Driving: the camera swings back behind the car after this many seconds without mouse/touch look. */
  autoFollowDelay: 0.9,
  autoFollowMinSpeed: 3,
  /** Fraction of the remaining angle closed per second. */
  autoFollowRate: 0.92,
  vehiclePitch: -0.22,
  /** Aiming (right mouse): field of view and camera distance. */
  aimFov: 48,
  aimDistance: 3.6,
  /** Visual recoil kick per shot (radians), before the shake setting. */
  recoilKick: 0.012,
} as const;

/** WebRTC networking (P7). */
export const NET = {
  /**
   * ICE servers. Empty works for tabs on one machine and most home networks on the same LAN.
   * Online play needs STUN, and TURN for strict NATs; those come with the online backend setup.
   */
  iceServers: [] as readonly { urls: string | string[]; username?: string; credential?: string }[],
  connectTimeoutMs: 10000,
  /** Unreliable sends are skipped while more than this many bytes wait in the channel buffer. */
  maxUnreliableBuffer: 64 * 1024,
} as const;
