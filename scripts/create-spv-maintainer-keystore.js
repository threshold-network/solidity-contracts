#!/usr/bin/env node
// The SPV maintainer uses a separate keystore. Keep the path|address output
// for callers using IFS='|' read.
const { prepareKeystore } = require("./lib/keystore")

async function main() {
  if (process.argv.length !== 2) {
    throw new Error(
      "Usage: KEYSTORE_PASSWORD_FILE=/path/to/file node scripts/create-spv-maintainer-keystore.js"
    )
  }
  const { wallet, filepath, save } = await prepareKeystore({ maintainer: true })
  await save()
  process.stdout.write(`${filepath}|${wallet.address}\n`)
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
