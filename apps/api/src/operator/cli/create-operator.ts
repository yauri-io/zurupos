// Creates an operator account, or resets one's password and TOTP (SPEC §19.8).
// Runs as the migration role (operators are owner-managed; the console's role
// can't add operators):
//   OWNER_DATABASE_URL=… OPERATOR_TOTP_KEY=… node dist/operator/cli/create-operator.js you@example.com
// The password comes from OPERATOR_NEW_PASSWORD or is asked for. OPERATOR_NEW_NAME,
// if set, is the name shop owners see on Zuru support's changes (SPEC §20.3,
// D-106); without one they see the part of the email before the @. Prints the
// otpauth link and the setup key for the authenticator app, once.
import { createInterface } from 'node:readline'
import { hashSecret } from '../../auth/secrets.js'
import { required } from '../../config/env.js'
import { createDb } from '../../db/kysely.js'
import { loadTotpKey } from '../config.js'
import { seal } from '../secret-box.js'
import { base32Encode, newTotpSecret, otpauthUri } from '../totp.js'

const ask = async (question: string): Promise<string> => {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  const write = (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput.bind(rl)
  let asking = true
  // Don't echo the password (readline has no option for it).
  ;(rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s) => {
    if (!asking || s.includes(question)) write(s)
  }
  const answer = await new Promise<string>((resolve) => {
    rl.question(question, resolve)
  })
  asking = false
  rl.close()
  process.stdout.write('\n')
  return answer
}

const email = (process.argv[2] ?? '').trim().toLowerCase()
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error('Usage: create-operator.js <email>')
  process.exit(2)
}
const password = process.env['OPERATOR_NEW_PASSWORD'] ?? (await ask('Password (12+ characters): '))
if (password.length < 12) {
  console.error('The password must be at least 12 characters.')
  process.exit(2)
}
const name = process.env['OPERATOR_NEW_NAME']?.trim() || null
if (name !== null && name.length > 80) {
  console.error('OPERATOR_NEW_NAME must be at most 80 characters.')
  process.exit(2)
}
const key = loadTotpKey(process.env)
const db = createDb(required(process.env, 'OWNER_DATABASE_URL'), 1, () => {})
try {
  const secret = newTotpSecret()
  await db
    .insertInto('operators')
    .values({ email, name, password_hash: await hashSecret(password), totp_secret_enc: seal(key, secret) })
    .onConflict((oc) =>
      oc.column('email').doUpdateSet((eb) => ({
        name: eb.fn.coalesce('excluded.name', 'operators.name'),
        password_hash: eb.ref('excluded.password_hash'),
        totp_secret_enc: eb.ref('excluded.totp_secret_enc'),
        totp_last_step: null,
        is_active: true,
      })),
    )
    .execute()
  console.log(`Operator ${email} is ready. Add this to your authenticator app:`)
  console.log(`  setup key: ${base32Encode(secret)}`)
  console.log(`  link:      ${otpauthUri(secret, email)}`)
} finally {
  await db.destroy()
}
