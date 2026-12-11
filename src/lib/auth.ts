import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { readSession, signSession, can, SESSION_COOKIE, IDLE_MINUTES, type Session, ACCESS } from "./session";

export async function getSession() {
  const jar = await cookies();
  return readSession(jar.get(SESSION_COOKIE)?.value);
}

export async function setSession(s: Session) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, await signSession(s), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: IDLE_MINUTES * 60,
  });
}

export async function clearSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Use at the top of every page and server action. */
export async function requireArea(area: keyof typeof ACCESS): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (!can(s.role, area)) redirect("/?denied=" + area);
  return s;
}
