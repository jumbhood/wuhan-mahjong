export type RoomListItem = {
  room_id: string;
  players: number;
  started: boolean;
  phase: string;
  owner_id: string;
};

export type RoomPlayer = {
  player_id: string;
  name: string;
  seat: number;
  ready: boolean;
};

export type RoomState = {
  room_id: string;
  phase: string;
  wall_count?: number;
  turn?: string | null;
  owner_id: string;
  dealer_id: string;
  players: RoomPlayer[];
};

export type RoomInfo = {
  room_id: string;
  player_ids: string[];
  owner_id: string;
  started: boolean;
  phase: string;
};

export type LobbyWsPayload = {
  rooms?: RoomListItem[];
};

export type RoomWsStatePayload = {
  type: "state";
  room: RoomState;
};

export type RoomWsHandPayload = {
  type: "hand";
  hand: string[];
};

export type RoomWsPayload = RoomWsStatePayload | RoomWsHandPayload;

export type CreateOrJoinResponse = {
  room_id: string;
  player_id: string;
  seat: number;
};

export type ReadyResponse = {
  status: string;
  ready?: boolean;
};
