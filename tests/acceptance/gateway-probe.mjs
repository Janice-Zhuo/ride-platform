import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

export async function startGatewayProbe() {
  const seen = new Map()
  const upstream = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks).toString()
    seen.set(req.headers['x-request-id'], { method: req.method, path: req.url, headers: req.headers, body: body && JSON.parse(body) })
    const status = req.url.endsWith('/unbind') ? 204 : 200
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(status === 204 ? undefined : body || '{}')
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  const upstreamUrl = 'http://127.0.0.1:' + upstream.address().port
  const jar = process.env.CONTRACT_GATEWAY_JAR || fileURLToPath(new URL(
    '../../backend/gateway/target/gateway-service-0.1.0-SNAPSHOT.jar', import.meta.url))
  const proc = spawn('java', ['-Xmx256m', '-jar', jar, '--server.port=0', '--server.address=127.0.0.1',
    '--spring.cloud.nacos.discovery.enabled=false'], {
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, FLEET_SERVICE_URI: upstreamUrl, RIDE_SERVICE_URI: upstreamUrl, NACOS_ENABLED: 'false' },
  })
  const ended = new Promise(resolve => proc.once('close', resolve))
  const close = async () => {
    proc.kill()
    await ended
    upstream.closeAllConnections()
    await new Promise(resolve => upstream.close(resolve))
  }
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('测试网关启动超时')), 45000)
      let log = ''
      const onData = chunk => {
        log = (log + chunk).slice(-5000)
        const match = /Netty started on port (\d+)/i.exec(log)
        if (match) { clearTimeout(timer); resolve(Number(match[1])) }
      }
      proc.stdout.on('data', onData)
      proc.stderr.on('data', onData)
      proc.once('error', err => { clearTimeout(timer); reject(err) })
      proc.once('close', () => { clearTimeout(timer); reject(new Error('网关启动失败，请检查 gateway JAR 和 JDK')) })
    })
    return { url: 'http://127.0.0.1:' + port, seen, close }
  } catch (err) { await close(); throw err }
}
