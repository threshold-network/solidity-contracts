import { HardhatRuntimeEnvironment } from "hardhat/types"
import { DeployFunction } from "hardhat-deploy/types"
import { isDeepStrictEqual } from "util"
import {
  stakingBuildInfo,
  stakingContractFactory,
} from "../scripts/staking-artifacts"

// The historical fixture has no token getter. Its entire runtime, including
// all immutable token references, was reproduced in the recorded snapshot.
// See docs/sepolia-staking-upgrades.adoc for the build and provenance.
const fixtureHash =
  "0x37b8f5214d51f35672a234ba885986a4ef0be6cd93fa97e71593dbc868a015ba"
const fixtureToken = "0x4f261630173D2FA1e2b081c460636DE9672B7149"

async function checkStakingToken(
  hre: HardhatRuntimeEnvironment,
  implementation: string,
  token: string
) {
  const { utils, provider } = hre.ethers
  const runtime = await provider.getCode(implementation)
  if (utils.keccak256(runtime) === fixtureHash) {
    if (utils.getAddress(token) !== fixtureToken) {
      throw new Error("Recorded T does not match the Sepolia fixture token")
    }
    return "ExtendedTokenStaking"
  }

  // On fresh proxies, T is the sole immutable. Reconstruct the entire
  // deployed runtime from the compiler's offsets, never from the proxy ABI.
  const word = utils.zeroPad(utils.arrayify(utils.getAddress(token)), 32)
  for (const name of ["TokenStaking", "SepoliaTokenStaking"]) {
    // Older hardhat-deploy versions only resolve external artifacts reliably
    // through getArtifact. Read offsets from the same build used for validation.
    const artifact = await hre.deployments.getArtifact(name)
    const { output } = await stakingBuildInfo(hre, artifact)
    const { deployedBytecode } = output.contracts[artifact.sourceName][name].evm
    const refs = Object.values(deployedBytecode.immutableReferences ?? {})
    if (!artifact.deployedBytecode || refs.length !== 1) continue
    const [locations] = refs
    if (!locations.length || locations.some(({ length }) => length !== 32)) {
      continue
    }
    const expected = utils.arrayify(artifact.deployedBytecode)
    for (const { start } of locations) expected.set(word, start)
    if (utils.hexlify(expected) === runtime.toLowerCase()) return name
  }
  throw new Error(
    "Cannot verify recorded T against the current staking implementation"
  )
}

/**
 * Upgrade the existing Sepolia proxy to the dedicated operator staking contract.
 * Run: yarn deploy --network sepolia --tags UpgradeTokenStaking
 */
const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  if (hre.network.name !== "sepolia") {
    throw new Error(
      "TokenStaking operator upgrade is only supported on Sepolia"
    )
  }

  const { deployments, upgrades, getNamedAccounts } = hre
  const existing = await deployments.getOrNull("TokenStaking")
  if (!existing) {
    throw new Error("Deploy TokenStaking before upgrading it")
  }

  const T = await deployments.get("T")
  const implementation = await upgrades.erc1967.getImplementationAddress(
    existing.address
  )
  const current = await checkStakingToken(hre, implementation, T.address)
  const { deployer } = await getNamedAccounts()
  const { factory, artifact } = await stakingContractFactory(
    hre,
    "SepoliaTokenStaking",
    deployer
  )
  if (
    current === "SepoliaTokenStaking" &&
    existing.implementation === implementation &&
    isDeepStrictEqual(existing.abi, artifact.abi)
  ) {
    deployments.log(`Reusing SepoliaTokenStaking at ${existing.address}`)
    return
  }
  if (current !== "SepoliaTokenStaking") {
    const upgraded = await upgrades.upgradeProxy(existing.address, factory, {
      constructorArgs: [T.address],
      kind: "transparent",
    })
    await upgraded.deployed()
  }

  // Save through the registry so later scripts and --export see the same ABI.
  await deployments.save("TokenStaking", {
    ...existing,
    abi: artifact.abi,
    implementation: await upgrades.erc1967.getImplementationAddress(
      existing.address
    ),
  })
  deployments.log(
    current === "SepoliaTokenStaking"
      ? `Reusing SepoliaTokenStaking at ${existing.address}`
      : `Upgraded TokenStaking at ${existing.address} to SepoliaTokenStaking`
  )
}

export default func

// A tagged upgrade must read the existing T record, never redeploy T.
func.tags = ["TokenStakingUpgrade", "UpgradeTokenStaking"]
func.skip = async (hre: HardhatRuntimeEnvironment) =>
  hre.network.name !== "sepolia"
