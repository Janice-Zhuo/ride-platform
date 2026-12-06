import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

export function envelope(eventType, data, eventId = randomUUID()) {
  return { eventId, eventType, occurredAt: new Date().toISOString(), version: 1, data }
}

export async function publish(topic, key, messages) {
  assert.ok(key && !/[\r\n\t]/.test(key))
  const compose = fileURLToPath(new URL('../../deploy/compose.dev.yml', import.meta.url))
  const args = ['compose', '-f', compose, 'exec', '-T', 'kafka', '/opt/kafka/bin/kafka-console-producer.sh',
    '--bootstrap-server', process.env.CONTRACT_KAFKA_BROKER || 'localhost:9092', '--topic', topic,
    '--property', 'parse.key=true', '--property', 'key.separator=\t', '--producer-property', 'acks=all']
  const child = spawn('docker', args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true,
    signal: AbortSignal.timeout(30000) })
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', part => { stderr = (stderr + part).slice(-1500) })
  await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.stdin.on('error', reject)
    child.once('close', status => status === 0 ? resolve() : reject(new Error('Kafka 投递失败 ' + stderr)))
    child.stdin.end(messages.map(m => key + '\t' + JSON.stringify(m) + '\n').join(''))
  })
}

export async function observe(check) {
  const duration = Number(process.env.CONTRACT_EVENT_QUIET_MS || 2000)
  assert.ok(Number.isFinite(duration) && duration > 0, '观察窗口必须为正数毫秒')
  const end = Date.now() + duration
  do {
    await check()
    await delay(100)
  } while (Date.now() < end)
  await check()
}
