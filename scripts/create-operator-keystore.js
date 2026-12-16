#!/usr/bin/env node
const { prepareKeystore } = require("./lib/keystore")

async function main() {
  if (process.argv.length !== 2) {
    throw new Error(
      "Usage: KEYSTORE_PASSWORD_FILE=/path/to/file node scripts/create-operator-keystore.js"
    )
  }
  const { wallet, filepath, save } = await prepareKeystore()
  await save()
  console.log("Address:", wallet.address)
  console.log("Keystore saved to:", filepath)
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
