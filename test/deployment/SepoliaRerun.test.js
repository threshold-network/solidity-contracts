const { expect } = require("chai")
const { rejects } = require("assert")
const fs = require("fs")
const path = require("path")
const hre = require("hardhat")
const deployMachine =
  require("../../deploy/04_deploy_vending_machine_nu").default
const fund = require("../../deploy/05_transfer_t").default
const configure =
  require("../../deploy/32_configure_tokenholder_timelock").default

const { deployments, ethers } = hre
const machine = "VendingMachineNuCypher"
const timelock = "TokenholderTimelock"
const governor = "TokenholderGovernor"

describe("Sepolia deployment reruns", () => {
  let sepolia
  let deployer
  let vending

  // Keep the provider and the in-memory deployment registry on Hardhat.
  // Only the scripts see Sepolia, so they cannot load or overwrite live files.
  beforeEach(async () => {
    await deployments.run(["MintT", "NuCypherToken"])
    // Sepolia uses signer 0, also the owner of the shared local ProxyAdmin.
    // Hardhat's token fixtures mint to the local named deployer (signer 1).
    const [owner] = await ethers.getSigners()
    deployer = owner.address
    sepolia = Object.assign({}, hre, {
      network: Object.assign({}, hre.network, { name: "sepolia", tags: {} }),
      getNamedAccounts: async () => ({ deployer }),
    })
    await deployMachine(sepolia)
    vending = await deployments.get(machine)
  })

  async function runAll() {
    const directory = path.resolve(__dirname, "../../deploy")
    for (const file of fs.readdirSync(directory).sort()) {
      if (!file.endsWith(".ts")) continue
      const step = require(path.join(directory, file)).default
      if (!step.skip || !(await step.skip(sepolia))) await step(sepolia)
    }
  }

  it("reuses every record after wrapping, including a legacy vending record", async () => {
    const from = (await hre.getNamedAccounts()).deployer
    const allocation = ethers.utils.parseEther("4500000000")
    const amount = ethers.utils.parseEther("2")
    await deployments.execute("T", { from }, "transfer", deployer, allocation)
    await deployments.execute(
      "NuCypherToken",
      { from },
      "transfer",
      deployer,
      amount
    )
    await runAll()
    expect(await deployments.read("T", "balanceOf", vending.address)).to.equal(
      allocation
    )
    await deployments.execute(
      "NuCypherToken",
      { from: deployer },
      "approve",
      vending.address,
      amount
    )
    await deployments.execute(machine, { from: deployer }, "wrap", amount)
    const balance = await deployments.read("T", "balanceOf", vending.address)
    // Committed historical records predate the one-time funding marker.
    await deployments.save(
      machine,
      Object.assign({}, vending, { linkedData: undefined })
    )
    const nonce = await ethers.provider.getTransactionCount(deployer)
    const records = JSON.stringify(await deployments.all())
    await runAll()
    expect(await ethers.provider.getTransactionCount(deployer)).to.equal(nonce)
    expect(JSON.stringify(await deployments.all())).to.equal(records)
    expect(await deployments.read("T", "balanceOf", vending.address)).to.equal(
      balance
    )
  })

  it("requires reconciliation for a legacy record without an allocation", async () => {
    await deployments.save(
      machine,
      Object.assign({}, vending, { linkedData: undefined })
    )
    await rejects(fund(sepolia), /reconcile previous T transfers/)
    expect(await deployments.read("T", "balanceOf", vending.address)).to.equal(
      0
    )
  })

  it("never retries an ambiguous initial transfer automatically", async () => {
    const interrupted = Object.assign({}, sepolia, {
      deployments: Object.assign({}, deployments, {
        execute: async () => {
          throw new Error("receipt unavailable")
        },
      }),
    })
    await rejects(fund(interrupted), /receipt unavailable/)
    await rejects(fund(sepolia), /reconcile previous T transfers/)
  })

  it("stops before replacing missing code or a mismatched token", async () => {
    const token = await deployments.get("T")
    const nonce = await ethers.provider.getTransactionCount(deployer)
    await deployments.save("T", Object.assign({}, token, { address: deployer }))
    await rejects(
      require("../../deploy/01_deploy_t").default(sepolia),
      /has no code/
    )
    await rejects(deployMachine(sepolia), /tToken does not match/)
    expect(await ethers.provider.getTransactionCount(deployer)).to.equal(nonce)
  })

  it("finishes interrupted role setup and rejects a different governor once admin was renounced", async () => {
    await require("../../deploy/30_deploy_tokenholder_timelock").default(
      sepolia
    )
    await deployments.save(governor, { address: vending.address, abi: [] })
    const proposer = await deployments.read(timelock, "PROPOSER_ROLE")
    await deployments.execute(
      timelock,
      { from: deployer },
      "grantRole",
      proposer,
      vending.address
    )
    const nonce = await ethers.provider.getTransactionCount(deployer)
    await configure(sepolia)
    await configure(sepolia)
    expect(await ethers.provider.getTransactionCount(deployer)).to.equal(
      nonce + 1
    )
    await deployments.save(governor, { address: deployer, abi: [] })
    await rejects(configure(sepolia), /deployer is no longer admin/)
    expect(await ethers.provider.getTransactionCount(deployer)).to.equal(
      nonce + 1
    )
  })
})
