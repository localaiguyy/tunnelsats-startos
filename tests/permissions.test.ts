import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileHelper } from '@start9labs/start-sdk'
import { secureSecretFile } from '../startos/actions/configure'

// Regression test for the secret-file permission requirement:
// tunnelsatsv3.conf contains the WireGuard PrivateKey/PresharedKey, so it must
// not be broadly readable. The StartOS SDK's FileHelper.string writes with the
// ambient umask (typically 0644, world-readable) and performs no chmod of its
// own, so the live configuration action applies an explicit 0600 via
// secureSecretFile(). This test exercises that live write + enforcement path.

const SAMPLE = `[Interface]
PrivateKey = secret
Address = 10.0.0.1/32
# VPNPort: 24556

[Peer]
PublicKey = pubkey
Endpoint = 1.2.3.4:51820
`

test('secret file written via FileHelper then secured is exactly 0600', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tunnelsats-perm-'))
  const confPath = join(dir, 'tunnelsatsv3.conf')

  // Write using the SAME FileHelper.string mechanism as the live
  // tunnelsatsConf model. A minimal effects object is fine: FileHelper.write
  // only consults effects.constRetry (absent here), then does a plain
  // fs.writeFile with the ambient umask.
  const file = FileHelper.string(confPath)
  await file.write({} as never, SAMPLE)

  // Before enforcement the file inherits the process umask default (typically
  // 0644, world-readable). The guarantee we enforce is that it ends up 0600.
  await secureSecretFile(confPath)
  const mode = (await stat(confPath)).mode & 0o777
  assert.equal(mode, 0o600)
})

test('secureSecretFile is idempotent and does not widen permissions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tunnelsats-perm-'))
  const confPath = join(dir, 'tunnelsatsv3.conf')
  const file = FileHelper.string(confPath)
  await file.write({} as never, SAMPLE)
  await secureSecretFile(confPath)
  await secureSecretFile(confPath)
  const mode = (await stat(confPath)).mode & 0o777
  assert.equal(mode, 0o600)
})
