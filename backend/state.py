from __future__ import annotations

from typing import Dict, List
from fastapi import WebSocket

from .models import Room

rooms: Dict[str, Room] = {}
connections: Dict[str, List[WebSocket]] = {}
lobby_connections: List[WebSocket] = []
