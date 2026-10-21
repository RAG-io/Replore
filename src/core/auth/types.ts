export interface AuthUser {
  id: string;
  login: string;
  name: string | null;
  email: string | null;
  avatarUrl: string;
  htmlUrl: string;
}

export interface SessionData {
  user: AuthUser;
  accessToken: string;
  createdAt: number;
  expiresAt: number;
}

export interface SessionVerificationResult {
  valid: boolean;
  session: SessionData | null;
  error?: string;
}
