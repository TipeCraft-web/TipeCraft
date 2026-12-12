export interface AuthAccount {
  id: string;
  username: string;
  isAdmin: boolean;
}

export const ACCOUNT_TOKEN_STORAGE_KEY = 'tipecraft-account-token';
