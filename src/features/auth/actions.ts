"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/password";

import { createSession, destroySession, getAdminUser } from "./session";

export type LoginState = { error?: string; email?: string };

const loginSchema = z.object({
  email: z.email("Informe um e-mail válido").transform((v) => v.trim().toLowerCase()),
  password: z.string().min(1, "Informe a senha").max(200),
  proximo: z.string().optional(),
});

// Limite de tentativas, em duas camadas:
//  1) memória, por e-mail + IP: 5 erros em 15 minutos (rápido, barra robôs na hora);
//  2) banco, por e-mail (qualquer IP): 10 erros em 15 minutos. Vale mesmo se o
//     servidor reiniciar, em vários servidores e se a pessoa trocar de internet.
const attempts = new Map<string, { count: number; until: number }>();
const MAX_ATTEMPTS = 5;
const MAX_ATTEMPTS_PER_EMAIL = 10;
const WINDOW_MS = 15 * 60 * 1000;
const FAILED_LOGIN = "painel.login-falhou";

/** Erros de login deste e-mail na janela, contando só depois do último login certo. */
async function recentFailures(email: string, since: Date) {
  const lastSuccess = await db.activityLog.findFirst({
    where: { action: "painel.login", user: { email } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  const from = lastSuccess && lastSuccess.createdAt > since ? lastSuccess.createdAt : since;
  return db.activityLog.count({ where: { action: FAILED_LOGIN, entityType: "login", entityId: email, createdAt: { gt: from } } });
}

/** Evita que o mapa em memória cresça sem limite. */
function pruneAttempts(now: number) {
  if (attempts.size < 1000) return;
  for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
}

function safeNext(next: string | undefined) {
  return next && next.startsWith("/admin") && !next.startsWith("//") ? next : "/admin";
}

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const { email, password, proximo } = parsed.data;

  const h = await headers();
  const ip = (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0])?.trim().slice(0, 64) || "local";
  const key = `${email}|${ip}`;
  const now = Date.now();
  pruneAttempts(now);
  const entry = attempts.get(key);
  if (entry && entry.count >= MAX_ATTEMPTS && entry.until > now) {
    const minutes = Math.ceil((entry.until - now) / 60000);
    return { error: `Muitas tentativas. Tente de novo em ${minutes} min.`, email };
  }
  if ((await recentFailures(email, new Date(now - WINDOW_MS))) >= MAX_ATTEMPTS_PER_EMAIL) {
    return { error: "Muitas tentativas para este e-mail. Tente de novo em 15 min.", email };
  }

  const user = await db.user.findUnique({ where: { email } });
  const valid = user?.passwordHash ? await verifyPassword(password, user.passwordHash) : false;

  if (!user || !valid || !user.active || user.role === "CLIENTE") {
    const current = entry && entry.until > now ? entry.count : 0;
    attempts.set(key, { count: current + 1, until: now + WINDOW_MS });
    await db.activityLog
      .create({ data: { action: FAILED_LOGIN, entityType: "login", entityId: email, ip } })
      .catch((error) => console.error("[login] falha ao registrar tentativa", error));
    return { error: "E-mail ou senha incorretos.", email };
  }

  attempts.delete(key);
  await createSession(user.id);
  await logActivity(user.id, "painel.login");
  redirect(safeNext(proximo));
}

export async function logoutAction() {
  const user = await getAdminUser();
  await destroySession();
  if (user) await logActivity(user.id, "painel.logout");
  redirect("/admin/login");
}
