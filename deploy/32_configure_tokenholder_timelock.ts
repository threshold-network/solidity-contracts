import { HardhatRuntimeEnvironment } from "hardhat/types"
import { DeployFunction } from "hardhat-deploy/types"

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { getNamedAccounts, deployments } = hre
  const { deployer } = await getNamedAccounts()
  const { execute, read, log } = deployments

  const TokenholderGovernor = await deployments.get("TokenholderGovernor")

  const PROPOSER_ROLE = await read("TokenholderTimelock", "PROPOSER_ROLE")
  const TIMELOCK_ADMIN_ROLE = await read(
    "TokenholderTimelock",
    "TIMELOCK_ADMIN_ROLE"
  )

  const isSepolia = hre.network.name === "sepolia"
  const hasRole = (role: string, account: string) =>
    read("TokenholderTimelock", "hasRole", role, account)
  const canConfigure =
    !isSepolia || (await hasRole(TIMELOCK_ADMIN_ROLE, deployer))

  if (
    !isSepolia ||
    !(await hasRole(PROPOSER_ROLE, TokenholderGovernor.address))
  ) {
    if (!canConfigure) {
      throw new Error(
        "Recorded Sepolia governor lacks PROPOSER_ROLE and deployer is no longer admin; reconcile the timelock"
      )
    }
    await execute(
      "TokenholderTimelock",
      { from: deployer },
      "grantRole",
      PROPOSER_ROLE,
      TokenholderGovernor.address
    )
    log(`Granted PROPOSER_ROLE to ${TokenholderGovernor.address}`)
  }

  if (!canConfigure) return
  await execute(
    "TokenholderTimelock",
    { from: deployer },
    "renounceRole",
    TIMELOCK_ADMIN_ROLE,
    deployer
  )
  log(`Address ${deployer} renounced to TIMELOCK_ADMIN_ROLE`)
}

export default func

func.tags = ["ConfigTokenholderTimelock"]
func.dependencies = ["TokenholderGovernor"]
