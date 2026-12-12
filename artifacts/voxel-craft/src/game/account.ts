import type { ArmorSlots, InventorySlot } from './inventoryModel';

export interface AuthAccount {
  id: string;
  username: string;
  isAdmin: boolean;
}

export const ACCOUNT_TOKEN_STORAGE_KEY = 'tipecraft-account-token';

export interface ServerInventoryProfile {
  slots: InventorySlot[];
  armor: ArmorSlots;
  offhand: InventorySlot;
  health: number;
  hunger: number;
}

export async function fetchServerInventory(
  token: string,
  serverId: string,
): Promise<ServerInventoryProfile | null> {
  const response = await fetch(`/api/accounts/inventory/${encodeURIComponent(serverId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json() as { inventory?: ServerInventoryProfile | null; error?: string };
  if (!response.ok) throw new Error(data.error ?? 'Das Multiplayer-Inventar konnte nicht geladen werden.');
  return data.inventory ?? null;
}

export async function saveServerInventory(
  token: string,
  serverId: string,
  profile: ServerInventoryProfile,
  keepalive = false,
): Promise<void> {
  const response = await fetch(`/api/accounts/inventory/${encodeURIComponent(serverId)}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(profile),
    keepalive,
  });
  if (!response.ok) {
    const data = await response.json() as { error?: string };
    throw new Error(data.error ?? 'Das Multiplayer-Inventar konnte nicht gespeichert werden.');
  }
}
