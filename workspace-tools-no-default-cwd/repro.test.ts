import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHarnessHost, defineHarness, logIdOf } from '@tanstack/ai-harness'
import { workspaceTools } from '@tanstack/ai-harness/plugins/coding'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import type { TextOptions } from '@tanstack/ai'
import type { WorkspaceToolsOptions } from '@tanstack/ai-harness/plugins/coding'
import { expect, test } from 'vitest'

/** A monorepo with one README.md at the root and one in packages/app. */
async function monorepo() {
  const dir = await mkdtemp(join(tmpdir(), 'monorepo-'))
  await mkdir(join(dir, 'packages/app'), { recursive: true })
  await writeFile(join(dir, 'README.md'), 'THE ROOT README')
  await writeFile(join(dir, 'packages/app/README.md'), 'THE APP README')
  return dir
}

/**
 * Opens a thread, runs `before` on the session, then one turn in which the
 * model reads the relative path `README.md`. Gives what the read returned.
 */
async function readReadme(
  options: WorkspaceToolsOptions,
  before?: (session: Awaited<ReturnType<ReturnType<typeof createHarnessHost>['open']>>) => Promise<unknown>,
) {
  let afterRead = ''
  const adapter = fakeText()
  adapter.setResponses([
    { toolCalls: [{ name: 'read_file', input: { path: 'README.md' } }] },
    ({ request }: { request: TextOptions }) => {
      afterRead = JSON.stringify(request.messages.at(-1))
      return { text: 'Read it.' }
    },
  ])
  const persistence = memoryPersistence()
  const host = createHarnessHost({ persistence })
  const session = await host.open(
    defineHarness({ name: 'repro', adapter, plugins: () => [workspaceTools({ ...options, web: false })] }),
    { threadId: 't-1' },
  )
  await before?.(session)
  await session.send('Read the README.', { inputId: 'read' })
  await session.settled({ inputId: 'read' })
  const records = (await persistence.stores.log.read({ logId: logIdOf({ logId: 't-1' }) })).map(
    ({ record }) => record,
  )
  await host.close()
  return { afterRead, records }
}

test('a thread with the cwd setting reads relative paths from its folder (control)', async () => {
  const dir = await monorepo()
  const { afterRead, records } = await readReadme({ root: dir }, (session) =>
    session.updateThreadSettings({ settings: { cwd: 'packages/app' }, user: { id: 'setup' } }),
  )

  expect(afterRead).toContain('THE APP README')
  // The setting is an input of the thread: the log keeps it, with its user.
  expect(JSON.stringify(records)).toContain('"cwd":"packages/app"')
  expect(JSON.stringify(records)).toContain('"id":"setup"')
})

test('workspaceTools has no default working folder: without the per-thread setting, relative paths start at the root', async () => {
  const dir = await monorepo()
  const { afterRead } = await readReadme({
    root: dir,
    // @ts-expect-error -- WorkspaceToolsOptions has no working folder.
    cwd: 'packages/app',
  })

  expect(afterRead).toContain('THE ROOT README')
})
