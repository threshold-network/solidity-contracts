import { HardhatRuntimeEnvironment } from "hardhat/types"
import { DeployFunction } from "hardhat-deploy/types"
import { reuseSepoliaDeployment } from "../scripts/sepolia-deployments"

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  if (await reuseSepoliaDeployment(hre, "T")) return
  const { getNamedAccounts, deployments } = hre
  const { deployer } = await getNamedAccounts()

  const T = await deployments.deploy("T", {
    from: deployer,
    log: true,
  })

  if (hre.network.tags.tenderly) {
    await hre.tenderly.verify({
      name: "T",
      address: T.address,
    })
  }
}

export default func

func.tags = ["T"]
