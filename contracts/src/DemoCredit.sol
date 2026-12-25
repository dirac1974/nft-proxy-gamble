// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "./LocalChainGuard.sol";

/// @title Demo Credit - worthless play token paid out by DemoPlayVoucher.redeem
/// @notice Has no monetary value and exists only on local chain 31337.
contract DemoCredit is LocalChainGuard, ERC20, Ownable {
    constructor(address initialOwner) ERC20("Demo Credit (no value)", "DEMO") Ownable(initialOwner) {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external onlyLocalChain onlyOwner {
        _mint(to, amount);
    }

    /// @dev Single choke point for mint, transfer and transferFrom.
    function _update(address from, address to, uint256 value) internal override onlyLocalChain {
        super._update(from, to, value);
    }
}
