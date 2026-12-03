export const SESSION_SNAPSHOT_KEY = 'mi-session-preview-v1';

export function toSessionSnapshot(user) {
  if (!user?.id && !user?._id && !user?.userId) return null;
  return {
    id: String(user.id ?? user._id ?? user.userId),
    name: user.name || user.displayName || user.display_name || user.username || '',
    avatarUrl: user.avatarUrl || user.avatar_url || user.avatar || null,
  };
}

export function readSessionSnapshot(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  if (!storage) return null;
  try {
    const value = JSON.parse(storage.getItem(SESSION_SNAPSHOT_KEY) || 'null');
    return value?.id ? value : null;
  } catch {
    return null;
  }
}

export function writeSessionSnapshot(user, storage = typeof window !== 'undefined' ? window.localStorage : null) {
  if (!storage) return;
  try {
    const snapshot = toSessionSnapshot(user);
    if (snapshot) storage.setItem(SESSION_SNAPSHOT_KEY, JSON.stringify(snapshot));
    else storage.removeItem(SESSION_SNAPSHOT_KEY);
  } catch {
    // localStorage can be unavailable or full; authentication must continue.
  }
}
