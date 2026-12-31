import { invoke } from '@tauri-apps/api/core'
import { check } from '@tauri-apps/plugin-updater'
import { expect, it, vi } from 'vite-plus/test'
import { toast } from 'vue-sonner'

import { checkForUpdate } from './updater'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/plugin-updater', () => ({ check: vi.fn() }))
vi.mock('vue-sonner', () => ({
  toast: Object.assign(vi.fn(), { loading: vi.fn(), dismiss: vi.fn(), error: vi.fn() }),
}))

it('stays quiet when the app is up to date', async () => {
  vi.mocked(check).mockResolvedValue(null)
  expect(await checkForUpdate()).toBe(false)
  expect(toast).not.toHaveBeenCalled()
})

it('deletes private files after the download and before the install', async () => {
  const steps: string[] = []
  const step = (name: string) => () => {
    steps.push(name)
    return Promise.resolve()
  }
  vi.mocked(invoke).mockImplementation((command) => step(command)())
  vi.mocked(check).mockResolvedValue({
    version: '1.0.0',
    download: step('download'),
    install: step('install'),
  } as never)

  expect(await checkForUpdate()).toBe(true)
  expect(steps).toEqual([])
  const action = vi.mocked(toast).mock.lastCall?.[1]?.action as { onClick: () => void }
  action.onClick()
  await vi.waitFor(() =>
    expect(steps).toEqual(['download', 'temp_delete_private', 'install', 'restart']),
  )
})
