"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { getJson, postJson, wsUrl } from "@/lib/api";
import type { ReadyResponse, RoomInfo, RoomPlayer, RoomState, RoomWsPayload } from "@/lib/types";

const SESSION_KEY = "mahjong_session";

function asErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export default function RoomPage() {
  const params = useParams();
  const roomId = typeof params?.roomId === "string" ? params.roomId : "";
  const router = useRouter();
  const searchParams = useSearchParams();
  const playerId = searchParams.get("playerId") || "";

  const [room, setRoom] = useState<RoomState | null>(null);
  const [hand, setHand] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);

  const me = useMemo(() => room?.players?.find((p: RoomPlayer) => p.player_id === playerId), [room, playerId]);

  useEffect(() => {
    if (!roomId || !playerId) {
      router.replace("/");
      return;
    }

    let closed = false;
    const ws = new WebSocket(wsUrl(`/ws/${roomId}/${playerId}`));

    ws.onmessage = (ev: MessageEvent<string>) => {
      if (closed) return;
      try {
        const msg = JSON.parse(ev.data) as RoomWsPayload;
        if (msg.type === "state") {
          setRoom(msg.room);
          setError("");
        }
        if (msg.type === "hand") {
          setHand(msg.hand || []);
        }
      } catch {
        // ignore parse errors
      }
    };

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "hand" }));
    };

    ws.onerror = () => {
      setError("Room websocket disconnected");
    };

    ws.onclose = () => {
      if (!closed) {
        setError("Room websocket closed");
      }
    };

    return () => {
      closed = true;
      ws.close();
    };
  }, [roomId, playerId, router]);

  async function markReady() {
    try {
      await postJson<ReadyResponse, { player_id: string }>(`/api/rooms/${roomId}/ready`, { player_id: playerId });
    } catch (err) {
      setError(asErrorMessage(err, "Ready failed"));
    }
  }

  async function leaveRoom() {
    setLeaving(true);
    try {
      await postJson(`/api/rooms/${roomId}/leave`, { player_id: playerId });
    } catch {
      // ignore leave errors
    }
    localStorage.removeItem(SESSION_KEY);
    router.push("/");
  }

  useEffect(() => {
    if (!roomId || !playerId) return;
    localStorage.setItem(SESSION_KEY, JSON.stringify({ roomId, playerId }));
  }, [roomId, playerId]);

  useEffect(() => {
    async function verifyMembership() {
      try {
        const info = await getJson<RoomInfo>(`/api/rooms/${roomId}`);
        const exists = (info.player_ids || []).includes(playerId);
        if (!exists) {
          localStorage.removeItem(SESSION_KEY);
          router.replace("/");
        }
      } catch {
        // room gone
      }
    }
    verifyMembership();
  }, [roomId, playerId, router]);

  return (
    <main>
      <div className="container card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h1 style={{ margin: 0 }}>Room {roomId}</h1>
          <Link href="/" className="pill">Back Lobby</Link>
        </div>

        <div className="row" style={{ marginTop: 12 }}>
          <span className="pill">Phase: {room?.phase || "-"}</span>
          <span className="pill">Wall: {room?.wall_count ?? "-"}</span>
          <span className="pill">Turn: {room?.turn || "-"}</span>
          <span className="pill">You: {me?.name || playerId}</span>
        </div>

        {error ? <p style={{ color: "#ff9f9f", marginTop: 12 }}>{error}</p> : null}

        <section style={{ marginTop: 16 }}>
          <h2 style={{ marginBottom: 8 }}>Players</h2>
          <div className="room-list">
            {(room?.players || []).map((p) => (
              <div className="room-item" key={p.player_id}>
                <div>
                  <div>{p.name} {p.player_id === playerId ? "(You)" : ""}</div>
                  <div className="muted">Seat {p.seat + 1} · {p.ready ? "Ready" : "Not ready"}</div>
                </div>
                <div className="muted">{p.player_id === room?.owner_id ? "Owner" : ""} {p.player_id === room?.dealer_id ? "Dealer" : ""}</div>
              </div>
            ))}
          </div>
        </section>

        <section style={{ marginTop: 16 }}>
          <h2 style={{ marginBottom: 8 }}>Your Hand (Debug)</h2>
          <div className="card" style={{ padding: 12 }}>
            {hand.length ? hand.join(" ") : <span className="muted">Waiting for hand data...</span>}
          </div>
        </section>

        <div className="row" style={{ marginTop: 16 }}>
          <button className="primary" onClick={markReady} disabled={!me || me.ready || room?.phase !== "waiting"}>
            {me?.ready ? "Ready" : "Mark Ready"}
          </button>
          <button onClick={leaveRoom} disabled={leaving}>Leave Room</button>
        </div>
      </div>
    </main>
  );
}
