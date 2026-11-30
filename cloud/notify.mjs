// Web push with Node's own crypto, no packages: message encryption per
// RFC 8291 (aes128gcm) and sender keys per RFC 8292 (VAPID).
//
//   node notify.mjs --keys        prints a new VAPID key pair for the environment
//   node notify.mjs < job.json    sends {"subscription", "payload"} (keys from the environment)
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto'

const b64u = (buf) => Buffer.from(buf).toString('base64url')
const unb64u = (s) => Buffer.from(s, 'base64url')

export function generateKeys() {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) }
}

/** Encrypts a message for one browser (RFC 8291). */
export function encrypt(subscription, plaintext, salt = randomBytes(16), local = null) {
  const uaPublic = unb64u(subscription.keys.p256dh)
  const authSecret = unb64u(subscription.keys.auth)
  const ecdh = local ?? createECDH('prime256v1')
  if (!local) ecdh.generateKeys()
  const asPublic = ecdh.getPublicKey()
  const shared = ecdh.computeSecret(uaPublic)
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic])
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32))
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
  const cipher = createCipheriv('aes-128-gcm', cek, nonce)
  // One record: the message, then 0x02 to mark the last record.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])
  const header = Buffer.alloc(21)
  salt.copy(header, 0)
  header.writeUInt32BE(4096, 16)
  header.writeUInt8(asPublic.length, 20)
  return Buffer.concat([header, asPublic, body])
}

/** The Authorization header that proves the notice comes from us (RFC 8292). */
export function vapidHeader(endpoint, publicKey, privateKey, subject) {
  const pub = unb64u(publicKey)
  const key = createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
    format: 'jwk',
  })
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
  const claims = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }))
  const sig = sign('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' })
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${publicKey}`
}

export async function send(subscription, payload, env = process.env) {
  const res = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: vapidHeader(subscription.endpoint, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.VAPID_SUBJECT || 'mailto:hello@example.com'),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(24 * 3600),
      Urgency: 'normal',
    },
    body: encrypt(subscription, JSON.stringify(payload)),
  })
  if (!res.ok) throw new Error(`push service said ${res.status}: ${(await res.text()).slice(0, 200)}`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv[2] === '--keys') {
    const k = generateKeys()
    console.log(`VAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}`)
  } else {
    let input = ''
    for await (const chunk of process.stdin) input += chunk
    const { subscription, payload } = JSON.parse(input)
    await send(subscription, payload)
  }
}
