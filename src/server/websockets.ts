import * as crypto from "node:crypto";
import { prisma } from './Prisma';


type WS = import('ws').WebSocket

// Singleton sur globalThis : la route UPGRADE (next-ws) et les route handlers HTTP (webhook)
// peuvent être bundlés séparément et sinon chacun aurait sa propre Map.
// Un Set par utilisateur : plusieurs onglets ne doivent pas s'éjecter mutuellement.
const g = globalThis as typeof globalThis & { __heatboardWs?: Map<string, Set<WS>> }
export const websockets: Map<string, Set<WS>> = (g.__heatboardWs ??= new Map())

/** Code de fermeture applicatif : le client ne doit PAS tenter de se reconnecter. */
export const WS_CLOSE_UNAUTHORIZED = 4001

const KEY = crypto.createHash("sha256")
  .update(process.env.SESSION_PASSWORD!)
  .digest(); // 32 bytes

export function encrypt(data: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const enc = Buffer.concat([cipher.update(data, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64url");
}

export function decrypt(token: string) {
  const raw = Buffer.from(token, "base64url");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const enc = raw.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
  decipher.setAuthTag(tag);
  const out = Buffer.concat([decipher.update(enc), decipher.final()]);
  return out.toString("utf8");
}

export async function resolveUser(id: string | number) {
    return await prisma.user.findUnique({where: {id: id.toString()}})
}