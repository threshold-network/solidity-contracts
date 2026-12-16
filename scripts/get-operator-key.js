#!/usr/bin/env node
const fs = require("fs")
const path = require("path")
const { ethers } = require("ethers")

const { readPassword } = require("./lib/keystore")

if (process.argv.length !== 3) {
  console.error(
    "Usage: KEYSTORE_PASSWORD_FILE=/path/to/file node scripts/get-operator-key.js <keystore-path>"
  )
  console.error("       node scripts/get-operator-key.js --list")
  process.exit(1)
}

const keystorePath = process.argv[2]

async function main() {
  try {
    if (keystorePath === "--list") {
      const dir = path.join(__dirname, "../operator-1-keystore")
      const files = (await fs.promises.readdir(dir)).filter(
        (f) => !f.startsWith(".") && f.length > 10
      )
      for (const file of files) {
        try {
          const content = await fs.promises.readFile(
            path.join(dir, file),
            "utf8"
          )
          // Keystore JSON has an unencrypted "address" field -- no decryption needed.
          const parsed = JSON.parse(content)
          const addr = parsed.address
            ? `0x${parsed.address.replace(/^0x/, "")}`
            : "(no address field)"
          console.log(file, "->", addr)
        } catch (e) {
          console.log(file, "-> unreadable keystore")
        }
      }
      return
    }

    const password = readPassword()
    const json = await fs.promises.readFile(keystorePath, "utf8")
    const wallet = await ethers.Wallet.fromEncryptedJson(json, password)
    console.log("Address:", wallet.address)
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
}

main()
