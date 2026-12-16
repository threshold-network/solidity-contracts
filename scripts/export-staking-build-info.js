const { artifacts } = require("hardhat")
const fs = require("fs")
const path = require("path")

// OpenZeppelin resolves declarations across source units by their original AST
// IDs. Keep each staking contract's imports from the same compiler run.
function includeSource(bundle, build, source) {
  const { input, output } = bundle
  if (output.sources[source]) return
  input.sources[source] = build.input.sources[source]
  output.sources[source] = build.output.sources[source]

  const contracts = build.output.contracts[source]
  if (contracts) {
    output.contracts[source] = {}
    for (const [name, { abi, evm, storageLayout }] of Object.entries(
      contracts
    )) {
      const { object, linkReferences } = evm.bytecode
      const { immutableReferences } = evm.deployedBytecode
      output.contracts[source][name] = {
        abi,
        storageLayout,
        evm: {
          bytecode: { object, linkReferences },
          deployedBytecode: { immutableReferences },
        },
      }
    }
  }

  for (const node of output.sources[source].ast.nodes) {
    if (node.nodeType === "ImportDirective") {
      includeSource(bundle, build, node.absolutePath)
    }
  }
}

async function main() {
  const builds = new Map()
  for (const name of ["TokenStaking", "SepoliaTokenStaking"]) {
    const artifact = await artifacts.readArtifact(name)
    const build = await artifacts.getBuildInfo(
      `${artifact.sourceName}:${artifact.contractName}`
    )
    if (!build) throw new Error(`Missing compiler build info for ${name}`)
    if (!builds.has(build.id)) {
      builds.set(build.id, {
        solcVersion: build.solcVersion,
        input: { sources: {} },
        output: { sources: {}, contracts: {} },
      })
    }
    includeSource(builds.get(build.id), build, artifact.sourceName)
  }
  const destination = path.resolve(__dirname, "../export/staking-build-info")
  fs.rmSync(destination, { recursive: true, force: true })
  fs.mkdirSync(destination, { recursive: true })
  for (const [id, build] of builds) {
    fs.writeFileSync(
      path.join(destination, `${id}.json`),
      JSON.stringify(build)
    )
  }
  console.log(`Exported ${builds.size} staking validation bundle(s)`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
