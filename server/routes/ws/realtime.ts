import { defineWebSocketHandler } from 'h3'
import WebSocket from 'ws'

type ProxyContext = { upstream?: WebSocket }

function backendSocketUrl(): { url: string; host: string } {
  const configured = String(useRuntimeConfig().apiBase || 'http://127.0.0.1:8000')
    .replace(/\/+$/, '')
    .replace(/\/api$/, '')
  const url = new URL(`${configured}/ws/realtime/`)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return { url: url.toString(), host: url.host }
}

function closePeer(peer: any, code: number, reason = '') {
  // 1005/1006/1015 are reserved and cannot be sent on the wire. Keep the
  // backend's authentication codes, but use 1011 for an abnormal upstream.
  const valid = code === 1000 || code === 1001 || code === 1002 || code === 1003
    || (code >= 1007 && code <= 1014) || (code >= 3000 && code <= 4999)
  let text = String(reason || '').slice(0, 120)
  while (text && Buffer.byteLength(text, 'utf8') > 123) text = text.slice(0, -1)
  try { peer.close(valid ? code : 1011, text) } catch { /* the peer may already be closed */ }
}

/**
 * Same-origin WebSocket proxy for the host-only HttpOnly auth cookie.
 * The browser never needs to read or receive a token in JavaScript.
 */
export default defineWebSocketHandler({
  open(peer) {
    let target: ReturnType<typeof backendSocketUrl>
    try { target = backendSocketUrl() } catch {
      closePeer(peer, 1011, 'Realtime unavailable')
      return
    }
    const headers: Record<string, string> = { host: target.host }
    for (const name of ['cookie', 'origin', 'x-forwarded-for']) {
      const value = peer.request.headers.get(name)
      if (value) headers[name] = value
    }
    // The browser origin is retained. Django accepts it from this loopback
    // proxy only when these forwarded host/protocol headers agree with it and
    // the resulting origin is in the configured allowlist.
    headers['x-forwarded-host'] = peer.request.headers.get('host') || target.host
    // Nitro uses ws/wss here; Django's origin allowlist uses http/https.
    const forwardedProto = peer.request.headers.get('x-forwarded-proto')
    headers['x-forwarded-proto'] = forwardedProto === 'https' || forwardedProto === 'wss'
      ? 'https'
      : 'http'
    let upstream: WebSocket
    try {
      upstream = new WebSocket(target.url, { headers })
    } catch {
      closePeer(peer, 1011, 'Realtime upstream unavailable')
      return
    }
    ;(peer.context as ProxyContext).upstream = upstream
    upstream.on('message', data => peer.send(data.toString()))
    upstream.on('close', (code, reason) => {
      if ((peer.context as ProxyContext).upstream !== upstream) return
      delete (peer.context as ProxyContext).upstream
      closePeer(peer, code, reason.toString())
    })
    upstream.on('error', () => {
      if ((peer.context as ProxyContext).upstream !== upstream) return
      delete (peer.context as ProxyContext).upstream
      closePeer(peer, 1011, 'Realtime upstream unavailable')
    })
  },
  message(peer, message) {
    const upstream = (peer.context as ProxyContext).upstream
    // Forward authenticated typing as well as protocol ping/pong. Django's
    // consumer authorizes the conversation before publishing any indicator.
    if (upstream?.readyState === WebSocket.OPEN) upstream.send(message.data as any)
  },
  close(peer) {
    const upstream = (peer.context as ProxyContext).upstream
    delete (peer.context as ProxyContext).upstream
    if (upstream && upstream.readyState < WebSocket.CLOSING) upstream.close()
  },
  error(peer) {
    const upstream = (peer.context as ProxyContext).upstream
    delete (peer.context as ProxyContext).upstream
    if (upstream && upstream.readyState < WebSocket.CLOSING) upstream.close()
  },
})
