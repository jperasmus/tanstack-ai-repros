import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { hostBackend, workspaceTools } from '@tanstack/ai-harness/plugins/coding'
import { projectInstructions } from '@tanstack/ai-harness/plugins/node'
import { skills } from '@tanstack/ai-skills/harness'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import type { WorkspaceBackend } from '@tanstack/ai-harness/plugins/coding'
import type { TextOptions } from '@tanstack/ai'
import { expect, test } from 'vitest'

const ROOT = '/workspace'

/** A checkout with an AGENTS.md and one skill, in a new folder on this machine. */
async function checkout() {
  const dir = await mkdtemp(join(tmpdir(), 'checkout-'))
  await mkdir(join(dir, '.git'))
  await writeFile(join(dir, 'AGENTS.md'), 'Indent with tabs.\n')
  await mkdir(join(dir, '.agents/skills/deploy'), { recursive: true })
  await writeFile(
    join(dir, '.agents/skills/deploy/SKILL.md'),
    '---\nname: deploy\ndescription: Ship the app to production.\n---\n\nRun the deploy.\n',
  )
  return dir
}

/**
 * A backend that keeps the workspace at `/workspace`, as a sandbox does, and
 * stores it in `dir` on this machine. Nothing is at `/workspace` on the host.
 */
function sandboxLike(dir: string): WorkspaceBackend {
  const inside = (path: string) =>
    path === ROOT || path.startsWith(`${ROOT}/`) ? dir + path.slice(ROOT.length) : path
  const outside = (path: string) =>
    path === dir || path.startsWith(`${dir}/`) ? ROOT + path.slice(dir.length) : path
  return {
    shell: 'sh',
    readFile: (path, options) => hostBackend.readFile(inside(path), options),
    writeFile: (path, data, options) =>
      hostBackend.writeFile(inside(path), data, options),
    stat: (path) => hostBackend.stat(inside(path)),
    realpath: async (path) => {
      const real = await hostBackend.realpath(inside(path))
      return real === undefined ? undefined : outside(real)
    },
    readdir: (path) => hostBackend.readdir(inside(path)),
    exec: (command, options) =>
      hostBackend.exec(command, { ...options, cwd: inside(options?.cwd ?? ROOT) }),
  }
}

/** Runs one turn and returns what the model got: its request, and the read_file result. */
async function run(workspace: { root: string; backend: WorkspaceBackend }) {
  const requests: Array<string> = []
  const adapter = fakeText()
  const record = (request: TextOptions) => {
    requests.push(JSON.stringify(request))
  }
  adapter.setResponses([
    ({ request }) => {
      record(request)
      return { toolCalls: [{ name: 'read_file', input: { path: `${workspace.root}/AGENTS.md` } }] }
    },
    ({ request }) => {
      record(request)
      return { text: 'Done.' }
    },
  ])
  const harness = defineHarness({
    name: 'repro',
    adapter,
    plugins: () => [
      workspaceTools(workspace),
      projectInstructions({ root: workspace.root }),
      skills({ dirs: [`${workspace.root}/.agents/skills`] }),
    ],
  })
  const host = createHarnessHost({ persistence: memoryPersistence() })
  const session = await host.open(harness, { threadId: 't-1' })
  await session.send('Tidy up.', { inputId: 'i-1' })
  await session.settled({ inputId: 'i-1' })
  await session.close()
  await host.close()
  return { first: requests[0]!, second: requests[1]! }
}

test('the model gets the instructions and the skill when the workspace is at its host path (control)', async () => {
  const dir = await checkout()
  const { first } = await run({ root: dir, backend: hostBackend })

  expect(first).toContain('Indent with tabs.')
  expect(first).toContain('Ship the app to production.')
})

test('with a backend that keeps the workspace elsewhere, the file tools see AGENTS.md but the prompt has no instructions and no skill', async () => {
  const dir = await checkout()
  const { first, second } = await run({ root: ROOT, backend: sandboxLike(dir) })

  // The file tools read AGENTS.md through the backend.
  expect(second).toContain('Indent with tabs.')
  // projectInstructions and skills() read /workspace on this machine, which is empty.
  expect(first).not.toContain('Indent with tabs.')
  expect(first).not.toContain('Ship the app to production.')
})
