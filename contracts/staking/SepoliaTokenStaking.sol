// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity 0.8.9;

import "./TokenStaking.sol";

/// @notice Native T staking for Sepolia operator setup.
/// @dev Keeps authorization backing for every approved testnet application.
///      Mainnet's retired staking and migration behavior remains in TokenStaking.
///      Application approval and authorization increases, which mainnet no
///      longer offers, are defined here rather than in TokenStaking.
contract SepoliaTokenStaking is TokenStaking {
    using SafeTUpgradeable for T;

    // Reserve the slot used by the previously selected test fixture. Its values
    // are intentionally unused; test-only setters must not affect eligibility.
    // slither-disable-next-line unused-state
    mapping(address => bool) private skipList;

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor(T _token) TokenStaking(_token) {}

    /// @notice Stakes the caller's T for a new provider, beneficiary and authorizer.
    function stake(
        address stakingProvider,
        address payable beneficiary,
        address authorizer,
        uint96 amount
    ) external {
        require(
            stakingProvider != address(0) &&
                beneficiary != address(0) &&
                authorizer != address(0),
            "Parameters must be specified"
        );
        StakingProviderInfo storage provider = stakingProviders[
            stakingProvider
        ];
        require(provider.owner == address(0), "Provider is already in use");
        require(
            amount > 0 && amount >= minTStakeAmount,
            "Amount is less than minimum"
        );
        provider.owner = msg.sender;
        provider.authorizer = authorizer;
        provider.beneficiary = beneficiary;
        provider.tStake = amount;
        /* solhint-disable-next-line not-rely-on-time */
        provider.startStakingTimestamp = block.timestamp;
        newStakeCheckpoint(stakingProvider, amount, true);
        emit Staked(
            StakeType.T,
            msg.sender,
            stakingProvider,
            beneficiary,
            authorizer,
            amount
        );
        token.safeTransferFrom(msg.sender, address(this), amount);
    }

    /// @notice Allows the Governance to approve the particular application
    ///         before individual stake authorizers are able to authorize it.
    function approveApplication(address application) external onlyGovernance {
        require(application != address(0), "Parameters must be specified");
        ApplicationInfo storage info = applicationInfo[application];
        require(
            info.status == ApplicationStatus.NOT_APPROVED ||
                info.status == ApplicationStatus.PAUSED,
            "Can't approve application"
        );

        if (info.status == ApplicationStatus.NOT_APPROVED) {
            applications.push(application);
        }
        info.status = ApplicationStatus.APPROVED;
        emit ApplicationStatusChanged(application, ApplicationStatus.APPROVED);
    }

    /// @notice Increases the authorization of the given staking provider for
    ///         the given application by the given amount. Can only be called by
    ///         the given staking provider's authorizer.
    /// @dev Calls `authorizationIncreased` callback on the given application to
    ///      notify the application about authorization change.
    ///      See `IApplication`.
    function increaseAuthorization(
        address stakingProvider,
        address application,
        uint96 amount
    ) external onlyAuthorizerOf(stakingProvider) {
        require(application != address(0), "Parameters must be specified");
        require(amount > 0, "Parameters must be specified");
        require(!skipApplication(application), "Application is deprecated");
        ApplicationInfo storage applicationStruct = applicationInfo[
            application
        ];
        require(
            applicationStruct.status == ApplicationStatus.APPROVED,
            "Application is not approved"
        );

        StakingProviderInfo storage stakingProviderStruct = stakingProviders[
            stakingProvider
        ];
        AppAuthorization storage authorization = stakingProviderStruct
            .authorizations[application];
        uint96 fromAmount = authorization.authorized;
        if (fromAmount == 0) {
            require(
                authorizationCeiling == 0 ||
                    stakingProviderStruct.authorizedApplications.length <
                    authorizationCeiling,
                "Too many applications"
            );
            stakingProviderStruct.authorizedApplications.push(application);
        }

        uint96 availableTValue = getAvailableToAuthorize(
            stakingProvider,
            application
        );
        require(availableTValue >= amount, "Not enough stake to authorize");
        authorization.authorized += amount;
        emit AuthorizationIncreased(
            stakingProvider,
            application,
            fromAmount,
            authorization.authorized
        );
        IApplication(application).authorizationIncreased(
            stakingProvider,
            fromAmount,
            authorization.authorized
        );
    }

    /// @notice Approves the caller application's pending authorization decrease.
    /// @dev Tokens stay staked until unstakeT checks every application's backing.
    function approveAuthorizationDecrease(address stakingProvider)
        external
        override
        returns (uint96)
    {
        require(
            applicationInfo[msg.sender].status == ApplicationStatus.APPROVED,
            "Application is not approved"
        );
        StakingProviderInfo storage provider = stakingProviders[
            stakingProvider
        ];
        AppAuthorization storage authorization = provider.authorizations[
            msg.sender
        ];
        require(authorization.deauthorizing > 0, "No deauthorizing in process");
        uint96 fromAmount = authorization.authorized;
        authorization.authorized -= authorization.deauthorizing;
        authorization.deauthorizing = 0;
        if (authorization.authorized == 0) {
            cleanAuthorizedApplications(provider, 1);
        }
        emit AuthorizationDecreaseApproved(
            stakingProvider,
            msg.sender,
            fromAmount,
            authorization.authorized
        );
        return authorization.authorized;
    }

    /// @notice The legacy TACo migration is not available to testnet applications.
    function migrateAndRelease(address, uint96)
        external
        pure
        override
        returns (bool)
    {
        revert("Migration is not supported on Sepolia");
    }

    // Governance approval, status and authorizer checks still apply to writes.
    // Used by inherited staking methods; the test fixture overrides it again.
    // slither-disable-next-line dead-code
    function skipApplication(address)
        internal
        pure
        virtual
        override
        returns (bool)
    {
        return false;
    }
}
