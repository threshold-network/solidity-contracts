import { HardhatRuntimeEnvironment } from "hardhat/types"
import { DeployFunction } from "hardhat-deploy/types"

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { getNamedAccounts, deployments, helpers } = hre
  const { deployer } = await getNamedAccounts()
  const { execute, read, save } = deployments
  const { to1e18, from1e18 } = helpers.number

  const VendingMachineNuCypher = await deployments.get("VendingMachineNuCypher")

  const vendingMachines = [
    {
      tokenSymbol: "NU",
      vendingMachineAddress: VendingMachineNuCypher.address,
    },
  ]

  // There will be 10B T minted on the production environment. The 45% of this
  // amount will go to the KEEP holders, 45% will go to NU holders and 10% will
  // be sent to the DAO treasury.
  const T_TO_TRANSFER = to1e18("4500000000") // 4.5B T

  if (hre.network.name === "sepolia") {
    const { address, linkedData } = VendingMachineNuCypher
    const balance = await read("T", "balanceOf", address)
    // Each wrap exchanges T for NU. A lower T balance is expected after use.
    const wrapped = await read("NuCypherToken", "balanceOf", address)
    const [converted] = await read(
      "VendingMachineNuCypher",
      "conversionToT",
      wrapped
    )
    if (balance.add(converted).gte(T_TO_TRANSFER)) return

    // Only a fresh deployment opts into automatic funding. Legacy records
    // and interrupted broadcasts require reconciliation, never a top-up.
    if (
      linkedData?.needsInitialFunding !== true ||
      !balance.isZero() ||
      !wrapped.isZero()
    ) {
      throw new Error(
        "Incomplete Sepolia vending allocation; reconcile previous T transfers before funding manually"
      )
    }
    // Consume the marker before submitting, even if the receipt is lost.
    await save("VendingMachineNuCypher", {
      ...VendingMachineNuCypher,
      linkedData: { ...linkedData, needsInitialFunding: false },
    })
  }

  for (const { tokenSymbol, vendingMachineAddress } of vendingMachines) {
    await execute(
      "T",
      { from: deployer },
      "transfer",
      vendingMachineAddress,
      T_TO_TRANSFER
    )

    console.log(
      `transferred ${from1e18(
        T_TO_TRANSFER
      )} T to the VendingMachine for ${tokenSymbol}`
    )
  }
}

export default func

func.tags = ["TransferT"]
func.dependencies = ["MintT", "VendingMachineNuCypher"]
