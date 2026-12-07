import { createHmac } from "node:crypto";

const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");

/** Signs a LiveKit access token (HS256 JWT) without needing the server SDK. */
export function signLiveKitToken({ apiKey, apiSecret, room, identity, name, canPublish, ttlSeconds = 6 * 3600, now = Date.now() }) {
  const iat = Math.floor(now / 1000);
  const payload = {
    iss: apiKey,
    sub: identity,
    name,
    nbf: iat,
    exp: iat + ttlSeconds,
    video: { room, roomJoin: true, canPublish, canSubscribe: true, canPublishData: false },
  };
  const unsigned = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}`;
  const sig = createHmac("sha256", apiSecret).update(unsigned).digest("base64url");
  return `${unsigned}.${sig}`;
}
