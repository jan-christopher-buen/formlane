import { describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import type { Prisma } from '@prisma/client'
import { recordActivity } from '../src/admin/activity.js'

const event = {
  actor: { kind: 'LOCAL_PROVISIONER' as const },
  action: 'ADMIN_ROLE_GRANTED' as const,
  resourceType: 'CUSTOMER' as const,
  resourceId: 'clh8q5v1e0000a1b2c3d4e5f6',
  summary: { previousRole: 'CUSTOMER' as const, newRole: 'ADMIN' as const },
}
describe('activity sanitization', () => {
  it('records only approved structured fields', async () => {
    const create = vi.fn().mockResolvedValue({})
    await recordActivity(
      { adminActivity: { create } } as unknown as Prisma.TransactionClient,
      event,
    )
    expect(create).toHaveBeenCalledWith({
      data: {
        actorKind: 'LOCAL_PROVISIONER',
        actorId: null,
        action: event.action,
        resourceType: 'CUSTOMER',
        resourceId: event.resourceId,
        summary: event.summary,
      },
    })
  })
  it('rejects extra sensitive fields and untrusted identifiers', async () => {
    const create = vi.fn()
    const tx = {
      adminActivity: { create },
    } as unknown as Prisma.TransactionClient
    await expect(
      recordActivity(tx, {
        ...event,
        summary: { ...event.summary, token: 'secret' },
      } as never),
    ).rejects.toThrow()
    await expect(
      recordActivity(tx, { ...event, resourceId: 'customer@example.test' }),
    ).rejects.toThrow()
    expect(create).not.toHaveBeenCalled()
  })
})

it('refuses noninteractive provisioning and command-line account details', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      'scripts/admin-role.ts',
      'grant',
      'person@example.test',
    ],
    { encoding: 'utf8', input: '' },
  )
  expect(result.status).not.toBe(0)
  expect(result.stderr).toContain('Run interactively')
})
