// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/Base64.sol";
import "@openzeppelin/contracts/utils/Strings.sol";

/// @title VoucherRenderer - fully on-chain metadata (JSON + SVG) for DemoPlayVoucher
/// @dev Deployed by the DemoPlayVoucher constructor and held as an immutable, so nobody can swap it. It is
///      a separate contract only to keep the voucher under the 24,576 byte code size limit.
///      Output is pure ASCII so any base64 decoder handles it. The only caller-controlled text is
///      gameType, which is reduced to a character set with no meaning in JSON or XML.
contract VoucherRenderer {
    using Strings for uint256;

    struct Voucher {
        uint256 tokenId;
        uint256 coins; // amount at mint; stays readable after the voucher is closed
        uint256 creditCents; // demo credit value at mint, in 1/100 DEMO
        uint256 mintedAt;
        bytes32 gameType;
        bytes32 recordHash;
        bytes32 play; // see unpackPlay
        uint8 status; // 1 live, 2 redeemed, 3 voided, 4 frozen
    }

    /// @dev Pre-rendered fragments shared by the JSON and the SVG.
    struct Text {
        string id;
        string coins;
        string value;
        string game;
        string status;
        string minted;
        string hash;
        string games;
        string rounds;
        string staked;
        string won;
    }

    function _text(Voucher calldata v) private pure returns (Text memory) {
        (uint256 rounds, uint256 staked, uint256 won, uint256 games) = unpackPlay(v.play);
        return Text({
            id: v.tokenId.toString(),
            coins: v.coins.toString(),
            value: string.concat((v.creditCents / 100).toString(), ".", _pad2(v.creditCents % 100), " DEMO"),
            game: sanitize(v.gameType),
            status: _status(v.status),
            minted: isoDate(v.mintedAt),
            hash: uint256(v.recordHash).toHexString(32),
            games: gameNames(games),
            rounds: rounds.toString(),
            staked: staked.toString(),
            won: won.toString()
        });
    }

    function tokenURI(Voucher calldata v) external pure returns (string memory) {
        Text memory t = _text(v);
        bytes memory head = abi.encodePacked(
            '{"name":"Demo Play Voucher #',
            t.id,
            '","description":"Demo voucher. No monetary value. Cash-out voucher from a simulated casino; '
            'a live version would need a gambling licence.","image":"data:image/svg+xml;base64,',
            Base64.encode(_svg(t, v.recordHash, v.status)),
            '","attributes":[{"trait_type":"Coins","value":',
            t.coins
        );
        bytes memory tail = bytes.concat(
            _attr("Demo credit value", t.value),
            _attr("Game", t.game),
            _playAttrs(t),
            _attr("Status", t.status),
            _attr("Minted", t.minted),
            _attr("Record hash", t.hash),
            "]}"
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes.concat(head, "}", tail)));
    }

    /// @notice Play totals since the holder's previous voucher, packed into one word, high bits first:
    ///         rounds (32 bits), coins staked (96), coins won (96), games played (32, one bit per game).
    function unpackPlay(bytes32 play)
        public
        pure
        returns (uint256 rounds, uint256 staked, uint256 won, uint256 games)
    {
        uint256 p = uint256(play);
        return (p >> 224, uint96(p >> 128), uint96(p >> 32), uint32(p));
    }

    /// @notice Names for the games bits, for example "Blackjack, Baccarat". Unknown bits read "Other".
    function gameNames(uint256 games) public pure returns (string memory list) {
        if (games == 0) return "None";
        string[7] memory names =
            ["Video poker", "Blackjack", "Roulette", "Keno", "Slot", "Baccarat", "Horse racing"];
        for (uint256 i; i < names.length; ++i) {
            if (games & (1 << i) != 0) list = _append(list, names[i]);
        }
        if (games >> names.length != 0) list = _append(list, "Other");
    }

    function _append(string memory list, string memory name) private pure returns (string memory) {
        return bytes(list).length == 0 ? name : string.concat(list, ", ", name);
    }

    /// @notice Printable form of a bytes32 label: [A-Za-z0-9 ._-] is kept, every other byte (quotes,
    ///         angle brackets, ampersands, backslashes, control and non-ASCII bytes) becomes "?".
    ///         Trailing zero padding is dropped.
    function sanitize(bytes32 raw) public pure returns (string memory) {
        uint256 len = 32;
        while (len > 0 && raw[len - 1] == 0) --len;
        bytes memory out = new bytes(len);
        for (uint256 i; i < len; ++i) {
            bytes1 c = raw[i];
            bool ok = (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c == " "
                || c == "." || c == "_" || c == "-";
            out[i] = ok ? c : bytes1("?");
        }
        return string(out);
    }

    /// @notice Unix seconds -> "YYYY-MM-DDTHH:MM:SSZ" (proleptic Gregorian, days-to-civil algorithm).
    function isoDate(uint256 ts) public pure returns (string memory) {
        uint256 z = ts / 86400 + 719468;
        uint256 era = z / 146097;
        uint256 doe = z % 146097;
        uint256 yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        uint256 doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        uint256 mp = (5 * doy + 2) / 153;
        uint256 day = doy - (153 * mp + 2) / 5 + 1;
        uint256 month = mp < 10 ? mp + 3 : mp - 9;
        uint256 year = yoe + era * 400 + (month <= 2 ? 1 : 0);
        uint256 s = ts % 86400;
        return string(
            abi.encodePacked(
                year.toString(), "-", _pad2(month), "-", _pad2(day),
                "T", _pad2(s / 3600), ":", _pad2((s / 60) % 60), ":", _pad2(s % 60), "Z"
            )
        );
    }

    function _svg(Text memory t, bytes32 recordHash, uint8 status) private pure returns (bytes memory) {
        string memory tint = _tint(status);
        bytes memory top = abi.encodePacked(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" font-family="Helvetica,Arial,sans-serif" '
            'fill="#f5f0e1" text-anchor="middle"><title>Demo voucher ',
            t.id,
            '. No monetary value.</title><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#1b2340"/>'
            '<stop offset="1" stop-color="#080a14"/></linearGradient></defs>'
            '<rect width="600" height="800" rx="36" fill="url(#a)"/>'
            '<rect x="16" y="16" width="568" height="768" rx="26" fill="none" stroke="',
            tint,
            '" stroke-width="2"/><text x="300" y="70" font-size="20" letter-spacing="4" fill="#ffd36b">'
            'DEMO &#183; NO REAL MONEY</text><text x="300" y="118" font-size="22">Play voucher #'
        );
        bytes memory middle = abi.encodePacked(
            t.id,
            '</text><text x="300" y="250" font-size="104" font-weight="700">',
            t.coins,
            '</text><text x="300" y="292" font-size="22" letter-spacing="8">COINS</text>'
            '<text x="300" y="340" font-size="26" fill="#ffd36b">',
            t.value,
            '</text><rect x="200" y="374" width="200" height="46" rx="23" fill="',
            tint,
            '"/><text x="300" y="405" font-size="22" font-weight="700" fill="#080a14">',
            t.status,
            "</text>"
        );
        return bytes.concat(top, middle, _playLines(t), _fingerprintBlock(t, recordHash, tint));
    }

    /// @dev What was played: origin, games, figures and mint time.
    function _playLines(Text memory t) private pure returns (bytes memory) {
        return abi.encodePacked(
            '<text x="300" y="456" font-size="',
            bytes(t.game).length > 20 ? "16" : "20", // 32 of the widest glyphs still fit at 16
            '">',
            t.game,
            '</text><text x="300" y="484" font-size="',
            bytes(t.games).length > 40 ? "15" : "20",
            '" fill="#ffd36b">',
            t.games,
            '</text><text x="300" y="510" font-size="16">Rounds ',
            _figures(t),
            '</text><text x="300" y="534" font-size="15" opacity=".7">',
            t.minted,
            "</text>"
        );
    }

    function _fingerprintBlock(Text memory t, bytes32 recordHash, string memory tint) private pure returns (bytes memory) {
        return abi.encodePacked(
            '<path stroke="',
            tint,
            '" stroke-width="8" d="',
            _fingerprint(recordHash),
            '"/><text x="300" y="672" font-size="18" opacity=".7">Play record hash</text>'
            '<text x="300" y="700" font-size="12" font-family="monospace">',
            t.hash,
            '</text><text x="300" y="752" font-size="16" opacity=".7">'
            "A live version would need a gambling licence.</text></svg>"
        );
    }

    function _playAttrs(Text memory t) private pure returns (bytes memory) {
        return bytes.concat(
            _attr("Games played", t.games),
            _numberAttr("Rounds played", t.rounds),
            _numberAttr("Coins staked", t.staked),
            _numberAttr("Coins won", t.won)
        );
    }

    function _figures(Text memory t) private pure returns (bytes memory) {
        return bytes.concat(bytes(t.rounds), " &#183; staked ", bytes(t.staked), " &#183; won ", bytes(t.won));
    }

    /// @dev One bar per record-hash byte: two vouchers with different records look different.
    function _fingerprint(bytes32 h) private pure returns (bytes memory d) {
        for (uint256 i; i < 32; ++i) {
            d = abi.encodePacked(d, "M", (68 + i * 15).toString(), " 640v-", (8 + uint256(uint8(h[i])) / 3).toString());
        }
    }

    function _status(uint8 s) private pure returns (string memory) {
        if (s == 1) return "Live";
        if (s == 2) return "Redeemed";
        return s == 3 ? "Voided" : "Frozen";
    }

    function _tint(uint8 s) private pure returns (string memory) {
        if (s == 1) return "#4fd1a1";
        if (s == 2) return "#a9b0c3";
        return s == 3 ? "#ff7b72" : "#79b8ff";
    }

    /// @dev String attribute, preceded by the list separator (the numeric Coins attribute comes first).
    function _attr(string memory name, string memory value) private pure returns (bytes memory) {
        return abi.encodePacked(',{"trait_type":"', name, '","value":"', value, '"}');
    }

    function _numberAttr(string memory name, string memory value) private pure returns (bytes memory) {
        return abi.encodePacked(',{"trait_type":"', name, '","value":', value, "}");
    }

    function _pad2(uint256 n) private pure returns (string memory) {
        return n < 10 ? string.concat("0", n.toString()) : n.toString();
    }
}
