import { SignJWT, jwtVerify } from "jose";

export type Role = "admin" | "manager" | "verifier" | "picker" | "packer" | "dispatch" | "viewer";
export type Session = { uid: number; name: string; role: Role; station?: string };

export const SESSION_COOKIE = "kun_session";
export const IDLE_MINUTES = 10;

function key() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return new TextEncoder().encode(s);
}

export async function signSession(s: Session) {
  return new SignJWT({ ...s })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${IDLE_MINUTES}m`)
    .sign(key());
}

export async function readSession(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    return { uid: Number(payload.uid), name: String(payload.name), role: payload.role as Role, station: payload.station as string | undefined };
  } catch {
    return null;
  }
}

/** Which roles may open which area. Admin may open everything. */
export const ACCESS: Record<string, Role[]> = {
  dashboard: ["admin", "manager", "verifier", "packer", "dispatch", "viewer"],
  verify: ["admin", "manager", "verifier"],
  pack: ["admin", "manager", "packer"],
  dispatch: ["admin", "manager", "dispatch"],
  cn: ["admin", "manager"],
  users: ["admin"],
  audit: ["admin", "manager"],
};

export function can(role: Role, area: keyof typeof ACCESS) {
  return role === "admin" || ACCESS[area].includes(role);
}
