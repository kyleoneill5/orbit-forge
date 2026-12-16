const KEY = 'orbit-forge-save-v1';

export const SECRET_IDS = ['nova', 'leviathan', 'helios', 'phantom', 'hook'];

export function defaultSave() {
  return {
    v: 1,
    settings: {
      sound: true,
      sfx: 0.85,
      music: 0.45,
      units: 'metric',
      quality: 'high',
      realistic: false,
      haptics: true,
      shake: true,
      cinematic: true,
    },
    completed: {},
    secrets: { nova: null, leviathan: null, helios: null, phantom: null, hook: null },
    owner: false,
    moonTaps: 0,
    catchStreak: 0,
    visited: ['earth'],
    designs: [],
    tutorialDone: false,
    budget: 0,
  };
}

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultSave();
    const data = JSON.parse(raw);
    const base = defaultSave();
    return {
      ...base,
      ...data,
      settings: { ...base.settings, ...(data.settings || {}) },
      secrets: { ...base.secrets, ...(data.secrets || {}) },
      completed: data.completed || {},
      designs: Array.isArray(data.designs) ? data.designs : [],
      visited: Array.isArray(data.visited) ? data.visited : ['earth'],
    };
  } catch {
    return defaultSave();
  }
}

export function writeSave(save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    /* private mode */
  }
}

export function applyOwner(save) {
  save.owner = true;
  for (const id of SECRET_IDS) {
    if (save.secrets[id] !== 'seen') save.secrets[id] = 'unlocked';
  }
}

export function secretOpen(save, id) {
  const st = save.secrets?.[id];
  return st === 'unlocked' || st === 'seen';
}
