from __future__ import annotations

from typing import Dict, List, Optional, Tuple

SUITS = ["wan", "tiao", "tong"]
HONORS = ["dong", "nan", "xi", "bei", "zhong", "fa", "bai"]

# Wuhan Mahjong: 赖子通常由皮子翻出
HONGZHONG_AS_WILD = False


def generate_tiles() -> List[str]:
    tiles: List[str] = []
    for suit in SUITS:
        for num in range(1, 10):
            tiles.extend([f"{suit}{num}"] * 4)
    for honor in HONORS:
        tiles.extend([honor] * 4)
    return tiles


def is_suited(tile: str) -> bool:
    return any(tile.startswith(s) for s in SUITS)


def suit_of(tile: str) -> Optional[str]:
    for suit in SUITS:
        if tile.startswith(suit):
            return suit
    return None


def tile_key(tile: str) -> Tuple[int, int, str]:
    for idx, suit in enumerate(SUITS):
        if tile.startswith(suit):
            return (idx, int(tile[len(suit) :]), tile)
    return (len(SUITS), 0, tile)


TILE_ORDER: List[str] = [f"{s}{n}" for s in SUITS for n in range(1, 10)] + HONORS
TILE_INDEX: Dict[str, int] = {t: i for i, t in enumerate(TILE_ORDER)}


def next_tile(tile: str) -> str:
    suit = suit_of(tile)
    if suit:
        num = int(tile[len(suit) :])
        nxt = 1 if num == 9 else num + 1
        return f"{suit}{nxt}"
    # honors order
    idx = HONORS.index(tile)
    return HONORS[(idx + 1) % len(HONORS)]
