import { HardhatRuntimeEnvironment } from "hardhat/types"
import { DeployFunction } from "hardhat-deploy/types"

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { getNamedAccounts, deployments, helpers } = hre
  const { deployer } = await getNamedAccounts()
  const { execute, read, log, save } = deployments
  const { from1e18 } = helpers.number

  const T = await deployments.get("T")

  const vendingMachines = [
    {
      tokenSymbol: "NU",
      wrappedTokenName: "NuCypherToken",
      vendingMachineName: "VendingMachineNuCypher",
    },
  ]

  // The vending machine's T balance drops as holders wrap, so it cannot tell
  // whether the initial funding happened. The funding transaction recorded in
  // the vending machine's deployment artifact can, provided its receipt on the
  // connected chain shows T being sent to that very machine.
  const isFundingReceipt = async (
    transactionHash: string,
    vendingMachineAddress: string
  ): Promise<boolean> => {
    const receipt = await hre.network.provider.send(
      "eth_getTransactionReceipt",
      [transactionHash]
    )
    const transferTopic =
      "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
    const recipientTopic = `0x${vendingMachineAddress
      .slice(2)
      .toLowerCase()
      .padStart(64, "0")}`

    return !!receipt?.logs.some(
      (entry: { address: string; topics: string[] }) =>
        entry.address.toLowerCase() === T.address.toLowerCase() &&
        entry.topics[0] === transferTopic &&
        entry.topics[2] === recipientTopic
    )
  }

  // There will be 10B T minted on the production environment. The 45% of this
  // amount will go to the KEEP holders, 45% will go to NU holders and 10% will
  // be sent to the DAO treasury.
  const T_TO_TRANSFER = BigInt("4500000000000000000000000000") // 4.5B T

  for (const {
    tokenSymbol,
    wrappedTokenName,
    vendingMachineName,
  } of vendingMachines) {
    const vendingMachine = await deployments.get(vendingMachineName)
    const vendingMachineAddress = vendingMachine.address
    const fundingHash = vendingMachine.linkedData?.tFunding?.transactionHash

    if (
      fundingHash &&
      (await isFundingReceipt(fundingHash, vendingMachineAddress))
    ) {
      log(
        `Vending machine for ${tokenSymbol} is already funded; skipping transfer`
      )
      continue
    }

    const balance = BigInt(
      (await read("T", "balanceOf", vendingMachineAddress)).toString()
    )
    if (balance >= T_TO_TRANSFER) {
      log(
        `Vending machine for ${tokenSymbol} is already funded; skipping transfer`
      )
      continue
    }

    // Wrapped tokens held by the machine mean it has been in use, so the
    // shortfall may come from wrapping rather than from missing funding. Without
    // a verified funding receipt, leave the balance alone for a human to check.
    const wrappedHeld = BigInt(
      (
        await read(wrappedTokenName, "balanceOf", vendingMachineAddress)
      ).toString()
    )
    if (wrappedHeld > BigInt(0)) {
      console.warn(
        `WARNING: Vending machine for ${tokenSymbol} holds wrapped tokens but has no record of its initial funding; skipping T transfer`
      )
      continue
    }

    const needed = T_TO_TRANSFER - balance
    const deployerBalance = BigInt(
      (await read("T", "balanceOf", deployer)).toString()
    )
    if (deployerBalance < needed) {
      throw new Error(
        `Vending machine for ${tokenSymbol} needs ${needed.toString()} T units, but deployer only has ${deployerBalance.toString()}`
      )
    }

    const { transactionHash } = await execute(
      "T",
      { from: deployer },
      "transfer",
      vendingMachineAddress,
      needed.toString()
    )
    await save(vendingMachineName, {
      ...vendingMachine,
      linkedData: {
        ...vendingMachine.linkedData,
        tFunding: { transactionHash },
      },
    })

    console.log(
      `transferred ${from1e18(
        needed.toString()
      )} T to the VendingMachine for ${tokenSymbol}`
    )
  }
}

export default func

func.tags = ["TransferT"]
func.dependencies = ["MintT", "VendingMachineNuCypher"]
