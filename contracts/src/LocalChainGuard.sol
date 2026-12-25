// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title LocalChainGuard - pins a contract to the local development chain (id 31337)
/// @notice This system is a simulated-value demo. A live version would need a gambling licence, so it
///         is unusable on any public network: deployment reverts, and so does every value-moving call
///         if existing state is ever replayed (forked) under another chain id.
abstract contract LocalChainGuard {
    uint256 public constant DEMO_CHAIN_ID = 31337;

    error LocalChainOnly();

    constructor() {
        _requireLocalChain();
    }

    modifier onlyLocalChain() {
        _requireLocalChain();
        _;
    }

    /// @dev Reads block.chainid on every call; never cache it.
    function _requireLocalChain() internal view {
        if (block.chainid != DEMO_CHAIN_ID) revert LocalChainOnly();
    }
}
