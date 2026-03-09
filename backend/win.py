from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from .config import BASE_FAN, BASE_SCORE, FAN_RULES, MIN_FAN
from .tiles import HONGZHONG_AS_WILD, SUITS, is_suited, suit_of, TILE_ORDER


def counts_from_hand(hand: List[str]) -> Dict[str, int]:
    counts: Dict[str, int] = {}
    for t in hand:
        counts[t] = counts.get(t, 0) + 1
    return counts


def counts_tuple_from_counts(counts: Dict[str, int]) -> Tuple[int, ...]:
    return tuple(counts.get(t, 0) for t in TILE_ORDER)


def _meld_min_seq(counts_tup: Tuple[int, ...], wild_left: int, memo: Dict) -> Optional[int]:
    key = (counts_tup, wild_left)
    if key in memo:
        return memo[key]

    if all(v == 0 for v in counts_tup):
        if wild_left % 3 == 0:
            memo[key] = 0
            return 0
        memo[key] = None
        return None

    idx = next(i for i, v in enumerate(counts_tup) if v > 0)
    tile = TILE_ORDER[idx]
    count = counts_tup[idx]
    best: Optional[int] = None

    def try_update(val: Optional[int]) -> None:
        nonlocal best
        if val is None:
            return
        if best is None or val < best:
            best = val

    if count >= 3:
        new = list(counts_tup)
        new[idx] -= 3
        try_update(_meld_min_seq(tuple(new), wild_left, memo))

    if count == 2 and wild_left >= 1:
        new = list(counts_tup)
        new[idx] -= 2
        try_update(_meld_min_seq(tuple(new), wild_left - 1, memo))
    if count == 1 and wild_left >= 2:
        new = list(counts_tup)
        new[idx] -= 1
        try_update(_meld_min_seq(tuple(new), wild_left - 2, memo))

    suit = suit_of(tile)
    if suit:
        num = int(tile[len(suit) :])
        if num <= 7:
            base_idx = SUITS.index(suit) * 9 + (num - 1)
            idx2 = base_idx + 1
            idx3 = base_idx + 2
            needed = [idx, idx2, idx3]
            missing = sum(1 for i in needed if counts_tup[i] == 0)
            if missing <= wild_left:
                new = list(counts_tup)
                for i in needed:
                    if new[i] > 0:
                        new[i] -= 1
                res = _meld_min_seq(tuple(new), wild_left - missing, memo)
                if res is not None:
                    try_update(res + 1)

    memo[key] = best
    return best


def min_sequences_in_win(hand: List[str], wild_tile: Optional[str]) -> Optional[int]:
    if len(hand) % 3 != 2:
        return None

    counts = counts_from_hand(hand)
    wild = 0
    if wild_tile:
        wild = counts.pop("zhong", 0) if wild_tile == "zhong" else counts.pop(wild_tile, 0)
    elif HONGZHONG_AS_WILD:
        wild = counts.pop("zhong", 0)

    base = counts_tuple_from_counts(counts)
    memo: Dict[Tuple[Tuple[int, ...], int], Optional[int]] = {}

    tiles = [i for i, v in enumerate(base) if v > 0]
    for idx in tiles:
        if base[idx] >= 2:
            new = list(base)
            new[idx] -= 2
            res = _meld_min_seq(tuple(new), wild, memo)
            if res is not None:
                return res

    if wild >= 2:
        res = _meld_min_seq(base, wild - 2, memo)
        if res is not None:
            return res

    if wild >= 1:
        for idx in tiles:
            if base[idx] >= 1:
                new = list(base)
                new[idx] -= 1
                res = _meld_min_seq(tuple(new), wild - 1, memo)
                if res is not None:
                    return res

    return None


def is_standard_win(hand: List[str], wild_tile: Optional[str]) -> bool:
    return min_sequences_in_win(hand, wild_tile) is not None


def is_seven_pairs(hand: List[str], wild_tile: Optional[str], meld_count: int = 0) -> Tuple[bool, bool]:
    if meld_count != 0:
        return (False, False)
    if len(hand) != 14:
        return (False, False)
    counts = counts_from_hand(hand)
    wild = 0
    if wild_tile:
        wild = counts.pop("zhong", 0) if wild_tile == "zhong" else counts.pop(wild_tile, 0)
    elif HONGZHONG_AS_WILD:
        wild = counts.pop("zhong", 0)
    pairs = 0
    haohua = False
    for c in counts.values():
        if c >= 4:
            haohua = True
            pairs += 2
        elif c >= 2:
            pairs += 1
    needed = 7 - pairs
    if needed <= 0:
        return (True, haohua)
    if wild >= needed * 2:
        return (True, haohua)
    if wild >= needed:
        return (True, haohua)
    return (False, False)


def suit_info(tiles: List[str]) -> Tuple[Optional[str], bool, bool]:
    suits = {suit_of(t) for t in tiles if is_suited(t)}
    suits.discard(None)
    has_honor = any(not is_suited(t) for t in tiles)
    if len(suits) == 1:
        suit = next(iter(suits))
        return (suit, has_honor, True)
    if len(suits) == 0:
        return (None, has_honor, False)
    return (None, has_honor, False)


def can_win_with_pair(hand: List[str], wild_tile: Optional[str], pair_tile: str, meld_count: int = 0) -> bool:
    if len(hand) % 3 != 2:
        return False
    counts = counts_from_hand(hand)
    wild = 0
    if wild_tile:
        wild = counts.pop("zhong", 0) if wild_tile == "zhong" else counts.pop(wild_tile, 0)
    elif HONGZHONG_AS_WILD:
        wild = counts.pop("zhong", 0)

    need = 2 - counts.get(pair_tile, 0)
    if need < 0:
        need = 0
    if need > wild:
        return False

    if counts.get(pair_tile, 0) >= 2:
        counts[pair_tile] -= 2
    elif counts.get(pair_tile, 0) == 1 and wild >= 1:
        counts[pair_tile] -= 1
        wild -= 1
    elif counts.get(pair_tile, 0) == 0 and wild >= 2:
        wild -= 2
    else:
        return False

    base = counts_tuple_from_counts(counts)
    memo: Dict[Tuple[Tuple[int, ...], int], Optional[int]] = {}
    res = _meld_min_seq(base, wild, memo)
    return res is not None


def score_hand(
    hand: List[str],
    melds: List[Dict[str, Any]],
    context: Dict[str, Any],
    wild_tile: Optional[str],
    pizi_set: set[str],
) -> Tuple[bool, int, int, int, List[str]]:
    reasons: List[str] = []

    for t in hand:
        if t in pizi_set:
            return (False, 0, 0, 0, ["皮子未杠出"])

    opened = any(m.get("type") in {"chi", "peng", "gang"} for m in melds)
    if not opened:
        return (False, 0, 0, 0, ["未开口"])

    meld_count = len(melds)
    if not is_standard_win(hand, wild_tile) and not is_seven_pairs(hand, wild_tile, meld_count)[0]:
        return (False, 0, 0, 0, ["未成牌"])

    candidates: List[str] = []
    for suit in SUITS:
        candidates.extend([f"{suit}2", f"{suit}5", f"{suit}8"])
    if not any(can_win_with_pair(hand, wild_tile, c, meld_count) for c in candidates):
        return (False, 0, 0, 0, ["二五八将不符"])

    seqs = min_sequences_in_win(hand, wild_tile)
    pengpenghu = seqs == 0 if seqs is not None else False

    total_fan = BASE_FAN
    reasons.append(f"基础{BASE_FAN}番")

    has_open = any(m.get("type") in {"chi", "peng"} for m in melds)
    if has_open:
        total_fan += FAN_RULES["chi_peng"]
        reasons.append("吃碰")
    if any(m.get("type") == "gang" for m in melds):
        total_fan += FAN_RULES["has_gang"]
        reasons.append("有杠")

    if pengpenghu:
        total_fan += FAN_RULES["pengpenghu"]
        reasons.append("碰碰胡")

    hard = False
    if wild_tile:
        if wild_tile not in hand:
            hard = True
        else:
            hard = is_standard_win(hand, None)
    if hard and wild_tile:
        total_fan += FAN_RULES["hard_with_laizi"]
        reasons.append("有赖子不用赖子")

    for m in melds:
        if m.get("type") != "gang":
            continue
        if m.get("special") == "laizi":
            total_fan += FAN_RULES["laizi_gang"]
            reasons.append("赖子杠")
        elif m.get("special") == "pizi":
            total_fan += FAN_RULES["pizi_gang"]
            reasons.append("皮子杠")

    if context.get("dealer_win"):
        total_fan += FAN_RULES["dealer_win"]
        reasons.append("庄家胡牌")

    total = BASE_SCORE * (2 ** total_fan)
    return (True, BASE_SCORE, total_fan, total, reasons)


def current_fan_from_melds(melds: List[Dict[str, Any]], is_dealer: bool = False) -> Tuple[int, List[str]]:
    fan = 0
    reasons: List[str] = []
    if is_dealer:
        fan += FAN_RULES["dealer_win"]
        reasons.append("庄家")
    has_open = any(m.get("type") in {"chi", "peng"} for m in melds)
    if has_open:
        fan += FAN_RULES["chi_peng"]
        reasons.append("吃碰")
    gang_count = sum(1 for m in melds if m.get("type") == "gang")
    if gang_count:
        fan += FAN_RULES["has_gang"] * gang_count
        reasons.append(f"有杠x{gang_count}" if gang_count > 1 else "有杠")
    for m in melds:
        if m.get("type") != "gang":
            continue
        if m.get("special") == "laizi":
            fan += FAN_RULES["laizi_gang"]
            reasons.append("赖子杠")
        elif m.get("special") == "pizi":
            fan += FAN_RULES["pizi_gang"]
            reasons.append("皮子杠")
    return fan, reasons
