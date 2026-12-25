// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface IVoucherForReentrancyTest {
    function redeem(uint256 tokenId) external;
}

/// @notice Malicious ERC20 used to verify DemoPlayVoucher.redeem is protected by nonReentrant.
///         On any transfer originating from `victim`, attempts to reenter victim.redeem(reentrantTokenId).
contract ReentrantERC20 is ERC20 {
    address public victim;
    uint256 public reentrantTokenId;
    bool public attackEnabled;

    constructor() ERC20("Reentrant credit", "rDEMO") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setAttack(address _victim, uint256 _tokenId) external {
        victim = _victim;
        reentrantTokenId = _tokenId;
        attackEnabled = true;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (attackEnabled && from == victim && victim != address(0)) {
            // Trigger reentrancy. Voucher's nonReentrant should revert.
            IVoucherForReentrancyTest(victim).redeem(reentrantTokenId);
        }
    }
}
