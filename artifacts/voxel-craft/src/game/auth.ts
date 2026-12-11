export interface AuthUser {
  id: string;
  username: string;
  isAdmin: boolean;
  isBanned: boolean;
  isUnder16: boolean;
  createdAt: number;
  lastPlayedAt: number;
}

const TOKEN_STORAGE_KEY = 'tipecraft.auth.token';
const USER_STORAGE_KEY = 'tipecraft.auth.user';

export function getAuthToken(): string {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function getCachedUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

function saveSession(token: string, user: AuthUser): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Ignorieren (z. B. privater Modus)
  }
}

export function logoutUser(): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
  } catch {
    // Ignorieren
  }
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  const token = getAuthToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      logoutUser();
      return null;
    }
    const data = (await res.json()) as { user?: AuthUser };
    if (data.user) {
      saveSession(token, data.user);
      return data.user;
    }
    return null;
  } catch {
    return getCachedUser();
  }
}

export async function loginUser(username: string, password: string): Promise<AuthUser> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Anmeldung fehlgeschlagen.');
  }
  saveSession(data.token, data.user);
  return data.user;
}

export async function registerUser(params: {
  username: string;
  password: string;
  birthDate: string;
  acceptedRules: boolean;
  parentConsent: boolean;
}): Promise<AuthUser> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Registrierung fehlgeschlagen.');
  }
  saveSession(data.token, data.user);
  return data.user;
}

export async function fetchAdminUsers(): Promise<AuthUser[]> {
  const token = getAuthToken();
  const res = await fetch('/api/admin/users', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as { users?: AuthUser[]; error?: string };
  if (!res.ok || !data.users) {
    throw new Error(data.error || 'Admin-Liste konnte nicht geladen werden.');
  }
  return data.users;
}

export async function setAdminUserBan(userId: string, banned: boolean): Promise<void> {
  const token = getAuthToken();
  const res = await fetch('/api/admin/ban', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ userId, banned }),
  });
  if (!res.ok) {
    const data = (await res.json()) as { error?: string };
    throw new Error(data.error || 'Aktion fehlgeschlagen.');
  }
}
