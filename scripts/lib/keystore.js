const fs = require("fs")
const path = require("path")
const { ethers } = require("ethers")

function readPassword() {
  const file = process.env.KEYSTORE_PASSWORD_FILE
  if (!file) throw new Error("Set KEYSTORE_PASSWORD_FILE to a private file")
  const stat = fs.statSync(file)
  if (!stat.isFile() || (stat.mode & 0o077) !== 0) {
    throw new Error("KEYSTORE_PASSWORD_FILE must be a private file (mode 600)")
  }
  // Accept a final line ending from a secret manager. Preserve spaces.
  const password = fs.readFileSync(file, "utf8").replace(/\r?\n$/, "")
  if (!password.trim() || /[\r\n]/.test(password)) {
    throw new Error("KEYSTORE_PASSWORD_FILE must contain one non-empty line")
  }
  return password
}

// The staking-provider flow reserves its .env file after encryption and
// directory creation, but before writing the keystore. Keep that order so a
// retry can neither strand an empty .env file nor overwrite an existing wallet.
async function prepareKeystore({ maintainer = false, index } = {}) {
  const password = readPassword()
  const wallet = ethers.Wallet.createRandom()
  const encrypted = await wallet.encrypt(password)
  const dir = path.resolve(
    __dirname,
    "../..",
    maintainer ? "spv-maintainer-keystore" : "operator-1-keystore"
  )
  const id = wallet.address.toLowerCase().slice(2, 10)
  let filename = `${id}-new-operator`
  if (maintainer) filename = `spv-${id}-maintainer`
  else if (index) filename = `op${index}-${id}`
  const filepath = path.join(dir, filename)
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 })
  return {
    wallet,
    filepath,
    save: () =>
      fs.promises.writeFile(filepath, encrypted, { flag: "wx", mode: 0o600 }),
  }
}

module.exports = { readPassword, prepareKeystore }

// Batch setup checks the password before it can mint or transfer funds.
if (require.main === module) {
  try {
    readPassword()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
