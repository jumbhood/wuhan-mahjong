from __future__ import annotations

import asyncio
from typing import Any, Dict, Optional

from .config import BASE_FAN, MIN_FAN
from .models import Room
from .state import rooms, connections
from .tiles import generate_tiles, next_tile, tile_key
from .win import counts_from_hand, current_fan_from_melds, is_seven_pairs, is_standard_win, score_hand, suit_of


def _score_for(room: Room, player: Any) -> Dict[str, int]:
    fan, reasons = current_fan_from_melds(player.melds, player.player_id == room.dealer_id)
    return {"fan": fan, "reasons": reasons}


def hu_checks_for_player(room: Room, player: Any) -> Dict[str, Any]:
    hand = player.hand
    melds = player.melds
    pizi_set = {room.pizi_tile, "zhong"} if room.pizi_tile else {"zhong"}
    opened = any(m.get("type") in {"chi", "peng", "gang"} for m in melds)
    pizi_ok = all(t not in pizi_set for t in hand)
    meld_count = len(melds)
    formed = is_standard_win(hand, room.laizi_tile) or is_seven_pairs(hand, room.laizi_tile, meld_count)[0]

    ok, base, total_fan, total, _ = score_hand(
        hand,
        melds,
        {
            "self_draw": True,
            "gangshanghua": bool(room.last_draw and room.last_draw.get("after_gang")),
            "haidilao": bool(room.last_draw and room.last_draw.get("is_last")),
            "qiangganghu": False,
            "dealer_win": player.player_id == room.dealer_id,
        },
        room.laizi_tile,
        pizi_set,
    )
    self_fan, _ = current_fan_from_melds(melds, player.player_id == room.dealer_id)
    threshold_ok = meets_fan_threshold(room, player.player_id, self_fan)
    fan_ok = ok and threshold_ok

    return {
        "checks": [
            {"label": "开口", "ok": opened},
            {"label": "皮子已杠出", "ok": pizi_ok},
            {"label": "成牌", "ok": formed},
            {"label": f"对手番阈值≥{MIN_FAN}", "ok": threshold_ok},
        ],
        "ok": ok and fan_ok,
    }


def serialize_room(room: Room) -> Dict[str, Any]:
    return {
        "room_id": room.room_id,
        "owner_id": room.owner_id,
        "dealer_id": room.dealer_id,
        "started": room.started,
        "phase": room.phase,
        "turn": room.turn,
        "winners": room.winners,
        "win_info": room.win_info,
        "last_discard": room.last_discard,
        "claim_eligible": room.claim_eligible,
        "claims_count": len(room.claims),
        "claim_seq": room.claim_seq,
        "claim_focus": room.claim_focus,
        "players": [
            {
                "player_id": p.player_id,
                "name": p.name,
                "seat": p.seat,
                "hand_count": len(p.hand),
                "connected": p.connected,
                "ready": p.ready,
                "melds": p.melds,
                "score": _score_for(room, p),
            }
            for p in room.ordered_players()
        ],
        "discards": room.discards,
        "wall_count": len(room.wall),
        "laizi_tile": room.laizi_tile,
        "pizi_tile": room.pizi_tile,
    }


async def broadcast_state(room: Room) -> None:
    payload = serialize_room(room)
    for ws in list(connections.get(room.room_id, [])):
        try:
            await ws.send_json({"type": "state", "room": payload})
        except Exception:
            pass


def next_player_id(room: Room, from_player_id: str) -> Optional[str]:
    if from_player_id not in room.players:
        return None
    seat = room.players[from_player_id].seat
    next_seat = (seat + 1) % 4
    for p in room.players.values():
        if p.seat == next_seat:
            return p.player_id
    return None


def open_claim_window(room: Room, discarder_id: str, tile: str) -> None:
    room.phase = "claim"
    room.last_discard = (discarder_id, tile)
    room.claims = {}
    room.claim_eligible = [p.player_id for p in room.players.values() if p.player_id != discarder_id]
    room.turn = None
    room.pending_action = None
    # claim order by seat distance (next player first)
    def seat_distance(pid: str) -> int:
        s0 = room.players[discarder_id].seat
        s1 = room.players[pid].seat
        return (s1 - s0) % 4

    room.claim_order = sorted(room.claim_eligible, key=seat_distance)
    room.claim_focus = room.claim_order[0] if room.claim_order else None
    # auto-pass for players with no actions (to avoid deadlock)
    for pid in list(room.claim_eligible):
        actions, _, _ = player_actions_for_discard(room, pid)
        player = room.players.get(pid)
        if player and not player.connected:
            room.claims[pid] = {"type": "pass"}
        elif actions == ["pass"]:
            room.claims[pid] = {"type": "pass"}
    if room.claim_order:
        while room.claim_focus and room.claim_focus in room.claims:
            room.claim_order.pop(0)
            room.claim_focus = room.claim_order[0] if room.claim_order else None
    if room.claim_eligible and all(pid in room.claims for pid in room.claim_eligible):
        resolve_claims(room)
    room.claim_seq += 1


def player_actions_for_discard(room: Room, player_id: str):
    actions: list[str] = []
    chi_options: list[list[str]] = []
    gang_options: list[dict[str, str]] = []

    if room.phase != "claim" or player_id not in room.claim_eligible or not room.last_discard:
        return actions, chi_options, gang_options

    actions.append("pass")
    discarder_id, tile = room.last_discard
    player = room.players.get(player_id)
    if not player:
        return actions, chi_options, gang_options
    hand = player.hand[:]
    context = {
        "self_draw": False,
        "gangshanghua": False,
        "haidilao": False,
        "qiangganghu": bool(room.pending_action and room.pending_action.get("type") == "bu_gang"),
        "dealer_win": player_id == room.dealer_id,
    }
    pizi_set = {room.pizi_tile, "zhong"} if room.pizi_tile else {"zhong"}
    ok, _, _, _, _ = score_hand(hand + [tile], player.melds, context, room.laizi_tile, pizi_set)
    self_fan, _ = current_fan_from_melds(player.melds, player_id == room.dealer_id)
    if ok and meets_fan_threshold(room, player_id, self_fan):
        actions.append("hu")
    if not context["qiangganghu"]:
        counts = counts_from_hand(hand)
        if counts.get(tile, 0) >= 2:
            actions.append("peng")
        if counts.get(tile, 0) >= 3:
            actions.append("gang")
        next_id = next_player_id(room, discarder_id)
        if next_id == player_id and suit_of(tile):
            suit = suit_of(tile)
            num = int(tile[len(suit) :])
            candidates = [(num - 2, num - 1), (num - 1, num + 1), (num + 1, num + 2)]
            for a, b in candidates:
                if 1 <= a <= 9 and 1 <= b <= 9:
                    t1 = f"{suit}{a}"
                    t2 = f"{suit}{b}"
                    if counts.get(t1, 0) >= 1 and counts.get(t2, 0) >= 1:
                        actions.append("chi")
                        chi_options.append([t1, t2])

    return actions, chi_options, gang_options


def reset_claims(room: Room) -> None:
    room.claims = {}
    room.claim_eligible = []
    room.last_discard = None
    room.claim_focus = None
    room.claim_order = []


def do_draw(room: Room, player_id: str, after_gang: bool = False) -> None:
    if not room.wall:
        room.winners = ["draw"]
        room.win_info = [{"winner": "draw", "fan": 0, "reasons": []}]
        room.phase = "over"
        return
    tile = room.wall.pop()
    player = room.players[player_id]
    player.hand.append(tile)
    player.hand.sort(key=tile_key)
    player.last_draw = tile
    room.last_draw = {
        "player_id": player_id,
        "after_gang": after_gang,
        "is_last": len(room.wall) == 0,
        "tile": tile,
    }


def start_room(room: Room) -> None:
    room.wall = generate_tiles()
    import random

    random.shuffle(room.wall)
    # 翻皮子，确定赖子
    room.pizi_tile = room.wall.pop() if room.wall else None
    room.laizi_tile = next_tile(room.pizi_tile) if room.pizi_tile else None
    for p in room.players.values():
        p.hand = [room.wall.pop() for _ in range(13)]
        p.melds = []
        p.last_draw = None
        p.ready = False
    if not room.dealer_id:
        room.dealer_id = room.owner_id
    do_draw(room, room.dealer_id, after_gang=False)
    room.started = True
    room.turn = room.dealer_id
    room.winners = []
    room.win_info = []
    room.phase = "playing"
    room.last_discard = None
    room.last_draw = None
    room.pending_action = None
    room.claims = {}
    room.claim_eligible = []


def update_dealer_after_win(room: Room, winners: list[str]) -> None:
    if not winners:
        return
    if room.dealer_id in winners:
        return
    room.dealer_id = winners[0]


def fan_pairs_status(room: Room, player_id: str, self_fan: int):
    statuses = []
    for pid, p in room.players.items():
        if pid == player_id:
            continue
        opp_fan, _ = current_fan_from_melds(p.melds, pid == room.dealer_id)
        ok = (self_fan + opp_fan) >= MIN_FAN
        statuses.append({"player_id": pid, "opp_fan": opp_fan, "ok": ok})
    return statuses


def meets_fan_threshold(room: Room, player_id: str, self_fan: int) -> bool:
    statuses = fan_pairs_status(room, player_id, self_fan)
    return all(s["ok"] for s in statuses) if statuses else False


async def auto_pass_claim(room_id: str, claim_id: int, timeout: float = 8.0) -> None:
    await asyncio.sleep(timeout)
    room = rooms.get(room_id)
    if not room:
        return
    async with room.lock:
        if room.phase != "claim" or room.claim_seq != claim_id:
            return
        for pid in room.claim_eligible:
            if pid not in room.claims:
                room.claims[pid] = {"type": "pass"}
        resolve_claims(room)
    await broadcast_state(room)


def resolve_claims(room: Room) -> None:
    if room.phase != "claim" or not room.claim_eligible:
        return
    for pid in list(room.claim_eligible):
        player = room.players.get(pid)
        if player and not player.connected and pid not in room.claims:
            room.claims[pid] = {"type": "pass"}
    if any(pid not in room.claims for pid in room.claim_eligible):
        return

    if room.pending_action and room.pending_action.get("type") == "bu_gang":
        hu_claims = [pid for pid, c in room.claims.items() if c.get("type") == "hu"]
        if hu_claims:
            winners = []
            win_info = []
            tile = room.pending_action["tile"]
            for pid in hu_claims:
                p = room.players[pid]
                context = {
                    "self_draw": False,
                    "gangshanghua": False,
                    "haidilao": False,
                    "qiangganghu": True,
                    "dealer_win": pid == room.dealer_id,
                }
                pizi_set = {room.pizi_tile, "zhong"} if room.pizi_tile else {"zhong"}
                ok, base, total_fan, total, reasons = score_hand(
                    p.hand + [tile], p.melds, context, room.laizi_tile, pizi_set
                )
                self_fan, _ = current_fan_from_melds(p.melds)
                if ok and meets_fan_threshold(room, pid, self_fan):
                    winners.append(pid)
                    win_info.append(
                        {
                            "winner": pid,
                            "base": base,
                            "pow": total_fan,
                            "total": total,
                            "reasons": reasons,
                            "self_draw": False,
                            "from": room.pending_action["player_id"],
                            "qiangganghu": True,
                        }
                    )
            if winners:
                room.winners = winners
                room.win_info = win_info
                update_dealer_after_win(room, winners)
                room.phase = "over"
                return
        gangger_id = room.pending_action["player_id"]
        tile = room.pending_action["tile"]
        p = room.players[gangger_id]
        for m in p.melds:
            if m.get("type") == "peng" and m["tiles"][0] == tile:
                m["type"] = "gang"
                m["tiles"].append(tile)
                break
        if tile in p.hand:
            p.hand.remove(tile)
        p.last_draw = None
        room.pending_action = None
        reset_claims(room)
        room.phase = "playing"
        room.turn = gangger_id
        do_draw(room, gangger_id, after_gang=True)
        return

    discarder_id, tile = room.last_discard if room.last_discard else (None, None)

    def remove_last_discard(pid: str, t: str) -> None:
        for i in range(len(room.discards) - 1, -1, -1):
            if room.discards[i][0] == pid and room.discards[i][1] == t:
                room.discards.pop(i)
                return
    hu_claims = [pid for pid, c in room.claims.items() if c.get("type") == "hu"]
    if hu_claims and discarder_id:
        winners = []
        win_info = []
        for pid in hu_claims:
            p = room.players[pid]
            context = {
                "self_draw": False,
                "gangshanghua": False,
                "haidilao": False,
                "qiangganghu": False,
                "dealer_win": pid == room.dealer_id,
            }
            pizi_set = {room.pizi_tile, "zhong"} if room.pizi_tile else {"zhong"}
            ok, base, total_fan, total, reasons = score_hand(
                p.hand + [tile], p.melds, context, room.laizi_tile, pizi_set
            )
            self_fan, _ = current_fan_from_melds(p.melds)
            if ok and meets_fan_threshold(room, pid, self_fan):
                winners.append(pid)
                win_info.append(
                    {
                        "winner": pid,
                        "base": base,
                        "pow": total_fan,
                        "total": total,
                        "reasons": reasons,
                        "self_draw": False,
                        "from": discarder_id,
                    }
                )
        if winners:
            room.winners = winners
            room.win_info = win_info
            update_dealer_after_win(room, winners)
            room.phase = "over"
            if discarder_id and tile:
                remove_last_discard(discarder_id, tile)
        reset_claims(room)
        return

    def claim_priority(c: Dict[str, Any]) -> int:
        return {"gang": 3, "peng": 2, "chi": 1}.get(c.get("type"), 0)

    valid_claims = [(pid, c) for pid, c in room.claims.items() if c.get("type") in {"gang", "peng", "chi"}]
    if not valid_claims:
        if discarder_id:
            room.phase = "playing"
            room.turn = next_player_id(room, discarder_id)
            if room.turn:
                do_draw(room, room.turn, after_gang=False)
        reset_claims(room)
        return

    max_pri = max(claim_priority(c) for _, c in valid_claims)
    candidates = [(pid, c) for pid, c in valid_claims if claim_priority(c) == max_pri]

    def seat_distance(pid: str) -> int:
        if not discarder_id:
            return 0
        s0 = room.players[discarder_id].seat
        s1 = room.players[pid].seat
        return (s1 - s0) % 4

    pid, claim = sorted(candidates, key=lambda x: seat_distance(x[0]))[0]
    player = room.players[pid]
    if claim["type"] == "gang":
        for _ in range(3):
            player.hand.remove(tile)
        player.last_draw = None
        player.melds.append({"type": "gang", "tiles": [tile] * 4, "from": discarder_id})
        if discarder_id and tile:
            remove_last_discard(discarder_id, tile)
        reset_claims(room)
        room.phase = "playing"
        room.turn = pid
        do_draw(room, pid, after_gang=True)
        return

    if claim["type"] == "peng":
        for _ in range(2):
            player.hand.remove(tile)
        player.last_draw = None
        player.melds.append({"type": "peng", "tiles": [tile] * 3, "from": discarder_id})
        if discarder_id and tile:
            remove_last_discard(discarder_id, tile)
        reset_claims(room)
        room.phase = "playing"
        room.turn = pid
        return

    if claim["type"] == "chi":
        t1, t2 = claim["tiles"]
        player.hand.remove(t1)
        player.hand.remove(t2)
        player.last_draw = None
        meld_tiles = sorted([t1, tile, t2], key=tile_key)
        player.melds.append({"type": "chi", "tiles": meld_tiles, "from": discarder_id})
        if discarder_id and tile:
            remove_last_discard(discarder_id, tile)
        reset_claims(room)
        room.phase = "playing"
        room.turn = pid
        return
