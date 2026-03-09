from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple


@dataclass
class Player:
    player_id: str
    name: str
    seat: int
    hand: List[str] = field(default_factory=list)
    melds: List[Dict[str, Any]] = field(default_factory=list)
    last_draw: Optional[str] = None
    ready: bool = False
    connected: bool = True
    last_seen: float = field(default_factory=time.time)


@dataclass
class Room:
    room_id: str
    owner_id: str
    dealer_id: Optional[str] = None
    players: Dict[str, Player] = field(default_factory=dict)
    started: bool = False
    wall: List[str] = field(default_factory=list)
    discards: List[Tuple[str, str]] = field(default_factory=list)  # (player_id, tile)
    turn: Optional[str] = None
    winners: List[str] = field(default_factory=list)
    win_info: List[Dict[str, Any]] = field(default_factory=list)
    phase: str = "waiting"  # waiting | playing | claim | over
    last_discard: Optional[Tuple[str, str]] = None
    claim_eligible: List[str] = field(default_factory=list)
    claims: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    last_draw: Optional[Dict[str, Any]] = None
    pending_action: Optional[Dict[str, Any]] = None
    claim_seq: int = 0
    dealing: bool = False
    laizi_tile: Optional[str] = None
    pizi_tile: Optional[str] = None
    claim_focus: Optional[str] = None
    claim_order: List[str] = field(default_factory=list)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def seats_taken(self) -> List[int]:
        return sorted({p.seat for p in self.players.values()})

    def next_seat(self) -> Optional[int]:
        for seat in range(4):
            if seat not in self.seats_taken():
                return seat
        return None

    def ordered_players(self) -> List[Player]:
        return sorted(self.players.values(), key=lambda p: p.seat)
