import type { HardhatRuntimeEnvironment } from "hardhat/types"

// Public Sepolia records identify shared deployments. A different local
// compiler build or deployer must not cause hardhat-deploy to replace them.
export async function reuseSepoliaDeployment(
  hre: HardhatRuntimeEnvironment,
  name: string,
  dependencies: Record<string, string> = {}
): Promise<boolean> {
  if (hre.network.name !== "sepolia") return false

  const { deployments, ethers } = hre
  const recorded = await deployments.getOrNull(name)
  if (!recorded) return false
  if ((await ethers.provider.getCode(recorded.address)) === "0x") {
    throw new Error(
      `Recorded ${name} has no code; reconcile the deployment before continuing`
    )
  }
  for (const getter of Object.keys(dependencies)) {
    const actual = await deployments.read(name, getter)
    if (actual.toLowerCase() !== dependencies[getter].toLowerCase()) {
      throw new Error(
        `Recorded ${name}.${getter} does not match ${dependencies[getter]}; reconcile the deployment before continuing`
      )
    }
  }

  deployments.log(`Reusing ${name} at ${recorded.address}`)
  return true
}
