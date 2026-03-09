from __future__ import annotations

import random
import string
import time
from typing import Dict, List

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

from .config import BASE_FAN, MIN_FAN
from .models import Player, Room
from .state import rooms, connections, lobby_connections
from .tiles import tile_key
from .win import counts_from_hand, suit_of, score_hand, current_fan_from_melds
from .game import (
    broadcast_state,
    do_draw,
    next_player_id,
    open_claim_window,
    player_actions_for_discard,
    reset_claims,
    resolve_claims,
    start_room,
    serialize_room,
    hu_checks_for_player,
    update_dealer_after_win,
    fan_pairs_status,
    meets_fan_threshold,
)

router = APIRouter()
STALE_SECONDS = 120


def new_room_id() -> str:
    while True:
        rid = "".join(random.choices(string.digits, k=6))
        if rid not in rooms:
            return rid


def new_player_id() -> str:
    return "".join(random.choices(string.ascii_lowercase + string.digits, k=10))


def touch_player(player: Player) -> None:
    player.last_seen = time.time()


def cleanup_stale_players(room: Room) -> None:
    now = time.time()
    stale = [pid for pid, p in room.players.items() if not p.connected and now - p.last_seen > STALE_SECONDS]
    for pid in stale:
        room.players.pop(pid, None)


async def broadcast_lobby() -> None:
    payload = {"rooms": get_rooms_data()}
    for ws in list(lobby_connections):
        try:
            await ws.send_json(payload)
        except Exception:
            try:
                lobby_connections.remove(ws)
            except ValueError:
                pass


def can_hu(
    room: Room,
    player_id: str,
    hand: List[str],
    melds: List[Dict],
    context: Dict,
    wild_tile: str | None,
    pizi_set: set[str],
) -> tuple[bool, int, int, int, List[str], str]:
    ok, base, total_fan, total, reasons = score_hand(hand, melds, context, wild_tile, pizi_set)
    if not ok:
        return (False, base, total_fan, total, reasons, "Rule violation")
    self_fan, _ = current_fan_from_melds(melds, player_id == room.dealer_id)
    if not meets_fan_threshold(room, player_id, self_fan):
        return (False, base, total_fan, total, ["番数不足"], f"番数不足(需≥{MIN_FAN}番)")
    return (True, base, total_fan, total, reasons, "")


def _any_other_can_hu(room: Room, tile: str, exclude_id: str) -> bool:
    context = {
        "self_draw": False,
        "gangshanghua": False,
        "haidilao": False,
        "qiangganghu": False,
    }
    pizi_set = {room.pizi_tile, "zhong"} if room.pizi_tile else {"zhong"}
    for pid in room.claim_eligible:
        if pid == exclude_id:
            continue
        p = room.players.get(pid)
        if not p:
            continue
        ok, _, _, _, _, _ = can_hu(room, pid, p.hand + [tile], p.melds, context, room.laizi_tile, pizi_set)
        if ok:
            return True
    return False


def _current_fan(room: Room, player: Player) -> Dict[str, int]:
    context = {
        "self_draw": True,
        "gangshanghua": bool(room.last_draw and room.last_draw.get("after_gang")),
        "haidilao": bool(room.last_draw and room.last_draw.get("is_last")),
        "qiangganghu": False,
        "dealer_win": player.player_id == room.dealer_id,
    }
    pizi_set = {room.pizi_tile, "zhong"} if room.pizi_tile else {"zhong"}
    ok, base, total_fan, total, _, _ = can_hu(room, player.player_id, player.hand, player.melds, context, room.laizi_tile, pizi_set)
    if not ok:
        return {"base": 0, "pow": 0, "total": 0}
    return {"base": base, "pow": total_fan, "total": total}


def _fan_detail(room: Room, player: Player) -> Dict[str, Any]:
    context = {
        "self_draw": True,
        "gangshanghua": bool(room.last_draw and room.last_draw.get("after_gang")),
        "haidilao": bool(room.last_draw and room.last_draw.get("is_last")),
        "qiangganghu": False,
        "dealer_win": player.player_id == room.dealer_id,
    }
    pizi_set = {room.pizi_tile, "zhong"} if room.pizi_tile else {"zhong"}
    ok, base, total_fan, total, reasons = score_hand(player.hand, player.melds, context, room.laizi_tile, pizi_set)
    self_fan, self_reasons = current_fan_from_melds(player.melds, player.player_id == room.dealer_id)
    pair_status = fan_pairs_status(room, player.player_id, self_fan)
    return {
        "ok": ok,
        "fan": self_fan,
        "reasons": self_reasons,
        "pairs": pair_status,
    }


@router.post("/api/rooms")
async def create_room(payload: Dict):
    name = (payload or {}).get("name") or "Player"
    room_id = new_room_id()
    player_id = new_player_id()
    owner = Player(player_id=player_id, name=name, seat=0)
    room = Room(room_id=room_id, owner_id=player_id, dealer_id=player_id, players={player_id: owner})
    rooms[room_id] = room
    await broadcast_lobby()
    return {"room_id": room_id, "player_id": player_id, "seat": 0}


def get_rooms_data():
    data = []
    for room in rooms.values():
        data.append(
            {
                "room_id": room.room_id,
                "players": len(room.players),
                "started": room.started,
                "phase": room.phase,
                "owner_id": room.owner_id,
            }
        )
    return data


@router.get("/api/rooms")
async def list_rooms():
    return {"rooms": get_rooms_data()}


@router.get("/api/rooms/{room_id}")
async def room_info(room_id: str):
    if room_id not in rooms:
        raise HTTPException(status_code=404, detail="Room not found")
    room = rooms[room_id]
    return {
        "room_id": room.room_id,
        "player_ids": list(room.players.keys()),
        "owner_id": room.owner_id,
        "started": room.started,
        "phase": room.phase,
    }


@router.post("/api/rooms/{room_id}/join")
async def join_room(room_id: str, payload: Dict):
    name = (payload or {}).get("name") or "Player"
    if room_id not in rooms:
        raise HTTPException(status_code=404, detail="Room not found")
    room = rooms[room_id]
    cleanup_stale_players(room)
    seat = room.next_seat()
    if seat is None:
        raise HTTPException(status_code=400, detail="Room is full")
    player_id = new_player_id()
    player = Player(player_id=player_id, name=name, seat=seat)
    room.players[player_id] = player
    await broadcast_state(room)
    await broadcast_lobby()
    return {"room_id": room_id, "player_id": player_id, "seat": seat}


@router.post("/api/rooms/{room_id}/leave")
async def leave_room(room_id: str, payload: Dict):
    player_id = (payload or {}).get("player_id")
    if room_id not in rooms:
        raise HTTPException(status_code=404, detail="Room not found")
    room = rooms[room_id]
    if player_id not in room.players:
        return {"status": "not-in-room"}

    if room.phase == "claim":
        if player_id in room.claim_eligible:
            room.claim_eligible = [pid for pid in room.claim_eligible if pid != player_id]
        if player_id in room.claims:
            room.claims.pop(player_id, None)

    room.players.pop(player_id, None)

    if room.owner_id == player_id and room.players:
        new_owner = sorted(room.players.values(), key=lambda p: p.seat)[0]
        room.owner_id = new_owner.player_id

    if not room.players:
        rooms.pop(room_id, None)
        connections.pop(room_id, None)
        await broadcast_lobby()
        return {"status": "room-closed"}

    if room.phase == "playing" and room.turn == player_id:
        room.turn = next_player_id(room, player_id)
        if room.turn:
            do_draw(room, room.turn, after_gang=False)

    if room.phase == "claim":
        resolve_claims(room)

    await broadcast_state(room)
    await broadcast_lobby()
    return {"status": "left"}


@router.post("/api/rooms/{room_id}/ready")
async def ready_room(room_id: str, payload: Dict):
    player_id = (payload or {}).get("player_id")
    if room_id not in rooms:
        raise HTTPException(status_code=404, detail="Room not found")
    room = rooms[room_id]
    player = room.players.get(player_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    touch_player(player)
    if room.started and room.phase != "over":
        return {"status": "already started"}

    async with room.lock:
        if player.ready:
            return {"status": "ready", "ready": True}
        player.ready = True
        if len(room.players) == 4 and all(p.ready for p in room.players.values()):
            start_room(room)

    await broadcast_state(room)
    return {"status": "ready", "ready": player.ready}


@router.post("/api/rooms/{room_id}/start")
async def start_game(room_id: str, payload: Dict):
    player_id = (payload or {}).get("player_id")
    if room_id not in rooms:
        raise HTTPException(status_code=404, detail="Room not found")
    room = rooms[room_id]
    if room.owner_id != player_id:
        raise HTTPException(status_code=403, detail="Only owner can start")
    if len(room.players) != 4:
        raise HTTPException(status_code=400, detail="Need 4 players to start")

    async with room.lock:
        if room.started:
            return {"status": "already started"}
        start_room(room)

    await broadcast_state(room)
    return {"status": "started"}


@router.post("/api/rooms/{room_id}/draw")
async def draw_tile(room_id: str, payload: Dict):
    player_id = (payload or {}).get("player_id")
    if room_id not in rooms:
        raise HTTPException(status_code=404, detail="Room not found")
    room = rooms[room_id]
    async with room.lock:
        if not room.started or room.phase != "playing" or room.turn != player_id or room.winners:
            raise HTTPException(status_code=400, detail="Not your turn")
        if player_id not in room.players:
            raise HTTPException(status_code=404, detail="Player not found")
        touch_player(room.players[player_id])
        if len(room.players[player_id].hand) % 3 != 1:
            raise HTTPException(status_code=400, detail="You already drew")
        do_draw(room, player_id, after_gang=False)
    await broadcast_state(room)
    return {"status": "ok"}


@router.post("/api/rooms/{room_id}/discard")
async def discard_tile(room_id: str, payload: Dict):
    player_id = (payload or {}).get("player_id")
    tile = (payload or {}).get("tile")
    if room_id not in rooms:
        raise HTTPException(status_code=404, detail="Room not found")
    room = rooms[room_id]

    async with room.lock:
        if not room.started or room.phase != "playing" or room.turn != player_id or room.winners:
            raise HTTPException(status_code=400, detail="Not your turn")
        player = room.players.get(player_id)
        if not player or tile not in player.hand:
            raise HTTPException(status_code=400, detail="Invalid tile")
        touch_player(player)
        if len(player.hand) % 3 != 2:
            raise HTTPException(status_code=400, detail="Must draw before discard")
        player.hand.remove(tile)
        player.last_draw = None
        room.discards.append((player_id, tile))
        open_claim_window(room, player_id, tile)

    await broadcast_state(room)
    return {"status": "ok"}


@router.post("/api/rooms/{room_id}/declare_win")
async def declare_win(room_id: str, payload: Dict):
    player_id = (payload or {}).get("player_id")
    if room_id not in rooms:
        raise HTTPException(status_code=404, detail="Room not found")
    room = rooms[room_id]
    player = room.players.get(player_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    touch_player(player)

    async with room.lock:
        if room.winners:
            return {"status": "already finished"}
        if room.phase != "playing" or room.turn != player_id:
            raise HTTPException(status_code=400, detail="Not your turn")
        if len(player.hand) % 3 != 2:
            raise HTTPException(status_code=400, detail="Invalid hand size")

        context = {
            "self_draw": True,
            "gangshanghua": bool(room.last_draw and room.last_draw.get("after_gang")),
            "haidilao": bool(room.last_draw and room.last_draw.get("is_last")),
            "qiangganghu": False,
            "dealer_win": player.player_id == room.dealer_id,
        }
        pizi_set = {room.pizi_tile, "zhong"} if room.pizi_tile else {"zhong"}
        ok, base, total_fan, total, reasons, err = can_hu(
            room, player_id, player.hand, player.melds, context, room.laizi_tile, pizi_set
        )
        if not ok:
            raise HTTPException(status_code=400, detail=err)

        room.winners = [player_id]
        room.win_info = [
            {
                "winner": player_id,
                "base": base,
                "pow": total_fan,
                "total": total,
                "reasons": reasons,
                "self_draw": True,
            }
        ]
        update_dealer_after_win(room, [player_id])
        room.phase = "over"

    await broadcast_state(room)
    return {"status": "win"}


@router.post("/api/rooms/{room_id}/actions")
async def available_actions(room_id: str, payload: Dict):
    player_id = (payload or {}).get("player_id")
    if room_id not in rooms:
        raise HTTPException(status_code=404, detail="Room not found")
    room = rooms[room_id]
    player = room.players.get(player_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")

    actions: List[str] = []
    chi_options: List[List[str]] = []
    gang_options: List[Dict[str, str]] = []

    if room.phase == "playing" and room.turn == player_id and not room.winners:
        if len(player.hand) % 3 == 1:
            actions.append("draw")
        if len(player.hand) % 3 == 2:
            actions.append("discard")
            context = {
                "self_draw": True,
                "gangshanghua": bool(room.last_draw and room.last_draw.get("after_gang")),
                "haidilao": bool(room.last_draw and room.last_draw.get("is_last")),
                "qiangganghu": False,
                "dealer_win": player_id == room.dealer_id,
            }
            pizi_set = {room.pizi_tile, "zhong"} if room.pizi_tile else {"zhong"}
            ok, _, _, _, _, _ = can_hu(
                room, player_id, player.hand, player.melds, context, room.laizi_tile, pizi_set
            )
            if ok:
                actions.append("hu")
        counts = counts_from_hand(player.hand)
        for tile, c in counts.items():
            if c == 4:
                gang_options.append({"type": "an", "tile": tile})
        for m in player.melds:
            if m.get("type") == "peng":
                tile = m["tiles"][0]
                if counts.get(tile, 0) >= 1:
                    gang_options.append({"type": "bu", "tile": tile})
        if gang_options:
            actions.append("gang")

    if room.phase == "claim" and player_id in room.claim_eligible and room.last_discard:
        if room.claim_focus and player_id != room.claim_focus:
            return {"actions": [], "chi_options": [], "gang_options": []}
        actions, chi_options, gang_options = player_actions_for_discard(room, player_id)
        if "hu" in actions:
            return {"actions": ["hu"], "chi_options": [], "gang_options": []}

    return {"actions": sorted(set(actions)), "chi_options": chi_options, "gang_options": gang_options}


@router.post("/api/rooms/{room_id}/claim")
async def claim_action(room_id: str, payload: Dict):
    player_id = (payload or {}).get("player_id")
    action = (payload or {}).get("action")
    tiles = (payload or {}).get("tiles") or []
    if room_id not in rooms:
        raise HTTPException(status_code=404, detail="Room not found")
    room = rooms[room_id]
    player = room.players.get(player_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    if room.phase != "claim" or player_id not in room.claim_eligible or not room.last_discard:
        raise HTTPException(status_code=400, detail="No claim available")
    if player_id in room.claims:
        return {"status": "already_claimed"}
    if room.claim_focus and player_id != room.claim_focus:
        raise HTTPException(status_code=400, detail="Not your claim turn")

    discarder_id, tile = room.last_discard
    if action == "pass":
        actions, _, _ = player_actions_for_discard(room, player_id)
        if "hu" in actions:
            raise HTTPException(status_code=400, detail="Must hu")
        room.claims[player_id] = {"type": "pass"}
        # advance focus if current focus passed
        if room.claim_focus == player_id:
            while room.claim_order:
                room.claim_order.pop(0)
                room.claim_focus = room.claim_order[0] if room.claim_order else None
                if room.claim_focus and room.claim_focus not in room.claims:
                    break
        resolve_claims(room)
        await broadcast_state(room)
        return {"status": "pass"}

    if room.pending_action and room.pending_action.get("type") == "bu_gang" and action != "hu":
        raise HTTPException(status_code=400, detail="Only hu allowed")

    if action == "hu":
        context = {
            "self_draw": False,
            "gangshanghua": False,
            "haidilao": False,
            "qiangganghu": bool(room.pending_action and room.pending_action.get("type") == "bu_gang"),
            "dealer_win": player_id == room.dealer_id,
        }
        pizi_set = {room.pizi_tile, "zhong"} if room.pizi_tile else {"zhong"}
        ok, base, total_fan, total, reasons, err = can_hu(
            room, player_id, player.hand + [tile], player.melds, context, room.laizi_tile, pizi_set
        )
        if not ok:
            raise HTTPException(status_code=400, detail=err)
        room.claims[player_id] = {"type": "hu"}
        resolve_claims(room)
        await broadcast_state(room)
        return {"status": "hu"}

    counts = counts_from_hand(player.hand)
    if action == "peng":
        if counts.get(tile, 0) < 2:
            raise HTTPException(status_code=400, detail="Cannot peng")
        room.claims[player_id] = {"type": "peng"}
    elif action == "gang":
        if counts.get(tile, 0) < 3:
            raise HTTPException(status_code=400, detail="Cannot gang")
        room.claims[player_id] = {"type": "gang"}
    elif action == "chi":
        if player_id != next_player_id(room, discarder_id):
            raise HTTPException(status_code=400, detail="Cannot chi")
        if len(tiles) != 2:
            raise HTTPException(status_code=400, detail="Need two tiles")
        t1, t2 = tiles
        if counts.get(t1, 0) < 1 or counts.get(t2, 0) < 1:
            raise HTTPException(status_code=400, detail="Invalid chi tiles")
        if not suit_of(tile):
            raise HTTPException(status_code=400, detail="Cannot chi honor")
        suit = suit_of(tile)
        nums = sorted([int(t1[len(suit) :]), int(tile[len(suit) :]), int(t2[len(suit) :])])
        if any(not t.startswith(suit) for t in [t1, t2]):
            raise HTTPException(status_code=400, detail="Chi must be same suit")
        if nums[0] + 1 != nums[1] or nums[1] + 1 != nums[2]:
            raise HTTPException(status_code=400, detail="Not a sequence")
        room.claims[player_id] = {"type": "chi", "tiles": [t1, t2]}
    else:
        raise HTTPException(status_code=400, detail="Unknown action")

    # If no other player can hu, resolve immediately
    if not _any_other_can_hu(room, tile, player_id):
        for pid in room.claim_eligible:
            if pid not in room.claims:
                room.claims[pid] = {"type": "pass"}

    resolve_claims(room)
    await broadcast_state(room)
    return {"status": "ok"}


@router.post("/api/rooms/{room_id}/gang")
async def gang_action(room_id: str, payload: Dict):
    player_id = (payload or {}).get("player_id")
    tile = (payload or {}).get("tile")
    if room_id not in rooms:
        raise HTTPException(status_code=404, detail="Room not found")
    room = rooms[room_id]
    player = room.players.get(player_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")

    async with room.lock:
        if room.phase != "playing" or room.turn != player_id or room.winners:
            raise HTTPException(status_code=400, detail="Not your turn")
        counts = counts_from_hand(player.hand)
        if tile == room.laizi_tile and counts.get(tile, 0) >= 1:
            player.hand.remove(tile)
            player.melds.append({"type": "gang", "tiles": [tile], "from": player_id, "special": "laizi"})
            do_draw(room, player_id, after_gang=True)
            await broadcast_state(room)
            return {"status": "gang"}

        if (tile == "zhong" or (tile == room.pizi_tile and tile != "fa")) and counts.get(tile, 0) >= 1:
            player.hand.remove(tile)
            player.melds.append({"type": "gang", "tiles": [tile], "from": player_id, "special": "pizi"})
            do_draw(room, player_id, after_gang=True)
            await broadcast_state(room)
            return {"status": "gang"}

        if counts.get(tile, 0) == 4:
            for _ in range(4):
                player.hand.remove(tile)
            player.melds.append({"type": "gang", "tiles": [tile] * 4, "from": player_id})
            do_draw(room, player_id, after_gang=True)
            await broadcast_state(room)
            return {"status": "gang"}

        if counts.get(tile, 0) >= 1 and any(m.get("type") == "peng" and m["tiles"][0] == tile for m in player.melds):
            room.pending_action = {"type": "bu_gang", "player_id": player_id, "tile": tile}
            room.phase = "claim"
            room.claim_eligible = [p.player_id for p in room.players.values() if p.player_id != player_id]
            room.claims = {}
            room.last_discard = (player_id, tile)
            room.turn = None
            await broadcast_state(room)
            return {"status": "waiting"}

        raise HTTPException(status_code=400, detail="Cannot gang")


@router.websocket("/ws/lobby")
async def lobby_ws(websocket: WebSocket):
    await websocket.accept()
    lobby_connections.append(websocket)
    await websocket.send_json({"rooms": get_rooms_data()})
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        if websocket in lobby_connections:
            lobby_connections.remove(websocket)


@router.websocket("/ws/{room_id}/{player_id}")
async def room_ws(websocket: WebSocket, room_id: str, player_id: str):
    await websocket.accept()
    if room_id not in rooms:
        await websocket.close(code=1008)
        return
    room = rooms[room_id]
    player = room.players.get(player_id)
    if player:
        player.connected = True
        touch_player(player)

    connections.setdefault(room_id, []).append(websocket)
    await websocket.send_json({"type": "state", "room": serialize_room(room)})

    try:
        while True:
            data = await websocket.receive_json()
            if data.get("type") == "hand":
                p = room.players.get(player_id)
                if p:
                    touch_player(p)
                    await websocket.send_json(
                        {
                            "type": "hand",
                            "hand": sorted(p.hand, key=tile_key),
                            "melds": p.melds,
                            "last_draw": p.last_draw,
                            "fan": _current_fan(room, p),
                            "fan_detail": _fan_detail(room, p),
                            "hu_checks": hu_checks_for_player(room, p),
                        }
                    )
    except WebSocketDisconnect:
        pass
    finally:
        connections.get(room_id, []).remove(websocket)
        if player:
            player.connected = False
            touch_player(player)
        await broadcast_state(room)
