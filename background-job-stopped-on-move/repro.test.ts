import { createHarnessHost, defineHarness, logIdOf } from '@tanstack/ai-harness'
import { workspaceTools } from '@tanstack/ai-harness/plugins/coding'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import type { BoundWorkspace } from '@tanstack/ai-harness/plugins/coding'
import type { HarnessPersistence } from '@tanstack/ai-harness'
import { expect, test, vi } from 'vitest'

/**
 * A sandbox that outlives the hosts, as a remote one does. Its processes run
 * until they exit (`exit`) or are killed.
 */
function sandbox() {
  const processes = new Map<
    string,
    { state: 'running' | 'exited' | 'killed'; exit: (code: number) => void }
  >()
  let count = 0
  const workspace: BoundWorkspace = {
    shell: 'sh',
    root: '/workspace',
    binding: () => ({ kind: 'sandbox', provider: 'fake', sandboxId: 'sb-1' }),
    readFile: async () => {
      throw new Error('No file')
    },
    writeFile: async () => undefined,
    stat: async (path) =>
      path === '/workspace' ? { type: 'dir', size: 0, mtimeMs: 0 } : undefined,
    realpath: async (path) => path,
    readdir: async () => [],
    exec: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
    spawn: () => {
      const id = `proc-${++count}`
      let resolveExit: (result: { exitCode: number }) => void = () => {}
      const exited = new Promise<{ exitCode: number }>((resolve) => {
        resolveExit = resolve
      })
      const process = {
        state: 'running' as 'running' | 'exited' | 'killed',
        exit: (code: number) => {
          process.state = 'exited'
          resolveExit({ exitCode: code })
        },
      }
      processes.set(id, process)
      return {
        wait: () => exited,
        kill: () => {
          process.state = 'killed'
        },
        output: () => '',
        jobId: Promise.resolve(id),
      }
    },
    killJob: async (id) => {
      const process = processes.get(id)
      const wasRunning = process?.state === 'running'
      if (process) process.state = 'killed'
      return wasRunning
    },
  }
  return {
    workspace,
    stateOf: (id: string) => processes.get(id)?.state,
    exit: (id: string, code: number) => processes.get(id)?.exit(code),
  }
}

/** Opens the thread on a new host and runs one turn with `responses`. */
async function onHost(
  persistence: HarnessPersistence,
  workspace: BoundWorkspace,
  responses: Parameters<ReturnType<typeof fakeText>['setResponses']>[0],
) {
  const adapter = fakeText()
  adapter.setResponses(responses)
  const host = createHarnessHost({ persistence })
  const session = await host.open(
    defineHarness({
      name: 'repro',
      adapter,
      plugins: () => [
        workspaceTools({
          web: false,
          workspace: {
            bind: async () => workspace,
            reattach: async () => workspace,
          },
        }),
      ],
    }),
    { threadId: 't-1' },
  )
  await session.send('Go.')
  return host
}

const startTests = [
  { toolCalls: [{ name: 'bash', input: { command: 'npm test', background: true } }] },
  { text: 'Started the tests.' },
]

async function notesOf(persistence: HarnessPersistence) {
  const entries = await persistence.stores.log.read({ logId: logIdOf({ logId: 't-1' }) })
  return entries.flatMap(({ record }) =>
    record.type === 'harness.note' ? [String(record.note)] : [],
  )
}

test('a background job that ends while its host runs is reported as ended (control)', async () => {
  const persistence = memoryPersistence()
  const box = sandbox()
  const host = await onHost(persistence, box.workspace, startTests)
  expect(box.stateOf('proc-1')).toBe('running')

  box.exit('proc-1', 0)

  await vi.waitFor(async () => {
    expect(await notesOf(persistence)).toEqual([
      'Background job bash-1 ended.\nexit code: 0\n',
    ])
  })
  expect(box.stateOf('proc-1')).toBe('exited')
  await host.close()
})

test('a background job in a sandbox is killed when its host closes, and the next host reports it stopped', async () => {
  const persistence = memoryPersistence()
  const box = sandbox()
  const first = await onHost(persistence, box.workspace, startTests)
  expect(box.stateOf('proc-1')).toBe('running')

  // A rolling deploy: this host shuts down, the next one takes the thread.
  await first.close()
  expect(box.stateOf('proc-1')).toBe('killed')

  const next = await onHost(persistence, box.workspace, [{ text: 'Checking.' }])
  expect(await notesOf(persistence)).toEqual([
    'Background job bash-1 stopped when the host restarted.',
  ])
  await next.close()
})
