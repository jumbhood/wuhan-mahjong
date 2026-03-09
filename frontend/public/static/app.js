const state = {
  roomId: null,
  playerId: null,
  ws: null,
  room: null,
  hand: [],
  melds: [],
  lastTurn: null,
  lastDraw: null,
  handOrder: [],
  dragIndex: null,
  lastPhase: null,
  dealing: false,
  hasDealt: false,
  dragOverIndex: null,
  selectedIndex: null,
  selectedTile: null,
  selfFan: 0,
  lastAutoPassSeq: null,
  huChecks: null,
  claimLocked: false,
  fanDetail: null,
  lobbyWs: null,
};

const API_BASE = (window.__API_BASE || "").replace(/\/$/, "");
const WS_BASE = (window.__WS_BASE || `ws://${location.host}`).replace(/\/$/, "");

function apiUrl(url) {
  if (!url) return API_BASE;
  if (/^https?:\/\//.test(url)) return url;
  return `${API_BASE}${url}`;
}

function wsUrl(url) {
  return `${WS_BASE}${url}`;
}

const I18N = {
  zh: {
    "app.title": "武汉麻将",
    "lobby.title": "大厅",
    "lobby.tab": "大厅房间",
    "create.tab": "创建房间",
    "lobby.rooms": "大厅房间",
    "lobby.loading": "加载中…",
    "lobby.tips": "快速提示",
    "lobby.tips_text": "点击房间即可加入。手机端可以用右上角放大镜搜索房间号。",
    "create.title": "创建房间",
    "create.name": "你的昵称",
    "create.enter": "创建并进入",
    "room.label": "房间",
    "room.leave": "退出房间",
    "room.turn": "轮到：",
    "room.phase": "阶段",
    "room.wall": "牌墙",
    "room.tip": "提示",
    "hand.title": "你的手牌",
    "room.pizi": "皮子",
    "room.laizi": "赖子",
    "room.ready": "准备",
  },
  en: {
    "app.title": "Wuhan Mahjong",
    "lobby.title": "Lobby",
    "lobby.tab": "Rooms",
    "create.tab": "Create",
    "lobby.rooms": "Lobby Rooms",
    "lobby.loading": "Loading…",
    "lobby.tips": "Quick Tips",
    "lobby.tips_text": "Tap a room to join. Use the top-right search icon on mobile.",
    "create.title": "Create Room",
    "create.name": "Your name",
    "create.enter": "Create & Join",
    "room.label": "Room",
    "room.leave": "Leave",
    "room.turn": "Turn:",
    "room.phase": "Phase",
    "room.wall": "Wall",
    "room.tip": "Tip",
    "hand.title": "Your Hand",
    "room.pizi": "Pizi",
    "room.laizi": "Laizi",
    "room.ready": "Ready",
  },
};

const LOBBY_NOTICE = {
  zh: {
    title: "快速提示",
    text: "点击房间即可加入。手机端可以用右上角放大镜搜索房间号。",
  },
  en: {
    title: "Quick Tips",
    text: "Tap a room to join. Use the top-right search icon on mobile.",
  },
};

function applyLanguage(lang) {
  const dict = I18N[lang] || I18N.zh;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) el.textContent = dict[key];
  });
  const sel = el("lang-select");
  if (sel) sel.value = lang;
  const notice = LOBBY_NOTICE[lang] || LOBBY_NOTICE.zh;
  const tipsTitle = el("tips-title");
  const tipsText = el("tips-text");
  if (tipsTitle) tipsTitle.textContent = notice.title;
  if (tipsText) tipsText.textContent = notice.text;
  localStorage.setItem("lang", lang);
}

function applyTheme(mode) {
  const body = document.body;
  const effective = mode;
  if (effective === "light") {
    body.classList.add("light");
  } else {
    body.classList.remove("light");
  }
  localStorage.setItem("theme", mode);
  const switchEl = el("theme-switch");
  if (switchEl) {
    switchEl.checked = effective === "dark";
  }
}

function updateSelectedGangButton() {
  const btn = document.getElementById("selected-gang-btn");
  if (!btn) return;
  if (!state.room || !state.selectedTile) {
    btn.classList.add("hidden");
    return;
  }
  if (state.room.phase !== "playing" || state.room.turn !== state.playerId) {
    btn.classList.add("hidden");
    return;
  }
  const counts = {};
  state.handOrder.forEach((t) => {
    counts[t] = (counts[t] || 0) + 1;
  });
  const isLaizi = state.selectedTile === state.room.laizi_tile;
  const isPizi = state.selectedTile === state.room.pizi_tile || state.selectedTile === "zhong" || state.selectedTile === "fa";
  const canAnGang = counts[state.selectedTile] === 4;
  const canBuGang = state.melds.some(
    (m) => m.type === "peng" && m.tiles && m.tiles[0] === state.selectedTile && counts[state.selectedTile] >= 1
  );
  if (isLaizi || isPizi || canAnGang || canBuGang) {
    btn.classList.remove("hidden");
    if (isLaizi) {
      btn.textContent = `赖子杠 ${prettyTile(state.selectedTile)}`;
    } else if (isPizi) {
      btn.textContent = `皮子杠 ${prettyTile(state.selectedTile)}`;
    } else {
      btn.textContent = canBuGang ? `补杠 ${prettyTile(state.selectedTile)}` : `暗杠 ${prettyTile(state.selectedTile)}`;
    }
  } else {
    btn.classList.add("hidden");
  }
}

function sessionKey() {
  return "mahjong_session";
}

function saveSession() {
  if (!state.roomId || !state.playerId) return;
  const payload = { roomId: state.roomId, playerId: state.playerId };
  localStorage.setItem(sessionKey(), JSON.stringify(payload));
}

function clearSession() {
  localStorage.removeItem(sessionKey());
}

async function restoreSession() {
  try {
    const raw = localStorage.getItem(sessionKey());
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved.roomId || !saved.playerId) return;
    const info = await get(`/api/rooms/${saved.roomId}`);
    const exists = (info.player_ids || []).includes(saved.playerId);
    if (!exists) {
      clearSession();
      return;
    }
    state.roomId = saved.roomId;
    state.playerId = saved.playerId;
    state.handOrder = [];
    state.hasDealt = true;
    connectWS();
    showGameView();
  } catch (err) {
    // ignore restore failure
  }
}

const el = (id) => document.getElementById(id);

async function post(url, body) {
  const res = await fetch(apiUrl(url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail || "请求失败");
  }
  return res.json();
}

async function get(url) {
  const res = await fetch(apiUrl(url));
  if (!res.ok) {
    throw new Error("请求失败");
  }
  return res.json();
}

function connectWS() {
  if (!state.roomId || !state.playerId) return;
  if (state.ws) {
    state.ws.onclose = null;  // prevent reconnect for deliberate close
    state.ws.close();
  }
  state.ws = new WebSocket(wsUrl(`/ws/${state.roomId}/${state.playerId}`));
  state.ws.onclose = (ev) => {
    // Auto-reconnect on unexpected disconnect (code 1000 = normal/deliberate close)
    if (state.roomId && state.playerId && ev.code !== 1000) {
      setTimeout(connectWS, 2000);
    }
  };
  state.ws.onerror = () => {
    // onerror is always followed by onclose, let onclose handle reconnect
  };
  state.ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === "state") {
      state.room = msg.room;
      if (!state.hasDealt && state.room.started) {
        state.dealing = true;
        state.hasDealt = true;
      }
      renderRoom();
    }
  if (msg.type === "hand") {
    state.lastDraw = msg.last_draw || null;
    mergeHandOrder(msg.hand || []);
    state.selfFan = msg.fan || { base: 0, pow: 0, total: 0 };
    state.huChecks = msg.hu_checks || null;
    state.fanDetail = msg.fan_detail || null;
    if (state.dealing) {
      animateDeal(state.handOrder);
    } else {
      renderHand(state.handOrder);
    }
    renderMelds(msg.melds || []);
    renderHuChecks(state.huChecks);
    renderFanDetail(state.fanDetail);
    renderSeats();
  }
  };
  state.ws.onopen = () => requestHand();
}

function requestHand() {
  if (!state.ws) return;
  state.ws.send(JSON.stringify({ type: "hand" }));
}

function renderRoom() {
  el("room-panel").classList.remove("hidden");
  if (state.lastPhase !== state.room.phase) {
    state.lastPhase = state.room.phase;
  }
  const winners = (state.room.winners || []).map(displayName).join("、");
  const winInfo = (state.room.win_info || [])
    .map((w) => `${displayName(w.winner)} ${w.base}×2^${w.pow}=${w.total} ${w.reasons.join("+")}`)
    .join(" | ");
  el("room-meta").textContent = `房间号 ${state.room.room_id}${winners ? " | 胜利者: " + winners : ""}${winInfo ? " | " + winInfo : ""}`;
  const phasePill = el("phase-pill");
  const wallPill = el("wall-pill");
  if (phasePill) phasePill.textContent = `阶段：${state.room.phase}`;
  if (wallPill) wallPill.textContent = `牌墙：${state.room.wall_count}`;
  const turnName = displayName(state.room.turn);
  const turnPill = el("turn-pill");
  if (turnPill) {
    if (state.room.turn) {
      turnPill.textContent = `轮到：${turnName}`;
    } else {
      turnPill.textContent = "等待操作";
    }
  }
  const lastAction = el("last-action");
  if (state.room.phase === "claim" && state.room.last_discard) {
    const [pid, tile] = state.room.last_discard;
    lastAction.textContent = `${displayName(pid)} 打出 ${prettyTile(tile)}`;
    if (state.room.claim_eligible && state.room.claim_eligible.includes(state.playerId)) {
      showToast("你有操作：胡/碰/杠/吃/过");
    }
  } else if (state.room.phase === "playing") {
    if (state.room.turn === state.playerId && state.lastDraw) {
      lastAction.textContent = `刚摸：${prettyTile(state.lastDraw)}`;
    } else {
      lastAction.textContent = state.room.turn === state.playerId ? "你的回合" : "等待他人操作";
    }
  } else {
    lastAction.textContent = "游戏结束";
  }

  if (state.lastTurn !== state.room.turn) {
    if (state.room.turn) {
      if (state.room.turn === state.playerId) {
        showToast("轮到你了");
      } else {
        showToast(`轮到 ${turnName}`);
      }
    }
    state.lastTurn = state.room.turn;
  }

  renderSeats();

  const discards = (state.room.discards || [])
    .map(([pid, tile]) => discardTileHtml(tile, pid))
    .join(" ");
  el("discards").innerHTML = discards || "<span class=\"text-xs text-slate-500\">暂无弃牌</span>";
  setupDiscardDrop();

  requestHand();
  fetchActions();
  renderWinModal();

  const me = state.room.players.find((p) => p.player_id === state.playerId);
  const handWrap = el("hand-wrap");
  const handPanel = el("hand-panel");
  const readyOverlay = el("ready-overlay");
  const readyBtn = el("ready-btn");
  if (handWrap) {
    handWrap.classList.remove("hand-blur");
  }
  if (handPanel) {
    handPanel.classList.remove("hand-blur");
  }
  if (readyOverlay) {
    const shouldShowReady = !!me && state.room.phase === "waiting" && !me.ready;
    readyOverlay.classList.toggle("hidden", !shouldShowReady);
    readyOverlay.classList.toggle("flex", shouldShowReady);
  }
  if (readyBtn && me) {
    readyBtn.textContent = me.ready ? "已准备" : "准备";
    readyBtn.disabled = !!me.ready;
    readyBtn.classList.toggle("opacity-50", !!me.ready);
  }

  const piziEl = el("pizi-pill");
  const laiziEl = el("laizi-pill");
  if (piziEl) {
    piziEl.innerHTML = state.room.pizi_tile
      ? `<img class="tile-mini-img tile-pizi" src="${tileImage(state.room.pizi_tile)}" alt="${prettyTile(state.room.pizi_tile)}" />`
      : "-";
  }
  if (laiziEl) {
    laiziEl.innerHTML = state.room.laizi_tile
      ? `<img class="tile-mini-img tile-laizi" src="${tileImage(state.room.laizi_tile)}" alt="${prettyTile(state.room.laizi_tile)}" />`
      : "-";
  }
}

function renderWinModal() {
  const modal = el("win-modal");
  const summary = el("win-summary");
  if (!modal || !summary || !state.room) return;
  if (state.room.phase !== "over") {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    return;
  }
  const winners = (state.room.winners || []).map(displayName).join("、");
  const info = (state.room.win_info || [])
    .map((w) => `${displayName(w.winner)} ${w.base}×2^${w.pow}=${w.total} ${w.reasons.join("+")}`)
    .join(" | ");
  summary.textContent = winners ? `胜利者：${winners}。${info}` : "本局结束。";
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function renderHuChecks(data) {
  const box = el("hu-checks");
  if (!box) return;
  if (!data || !data.checks) {
    box.innerHTML = "";
    return;
  }
  let thresholdOverride = null;
  if (state.fanDetail && Array.isArray(state.fanDetail.pairs) && state.fanDetail.pairs.length) {
    thresholdOverride = state.fanDetail.pairs.every((p) => p.ok);
  }
  const rows = data.checks
    .map((c) => {
      const isThreshold = c.label.startsWith("对手番阈值");
      const ok = isThreshold && thresholdOverride !== null ? thresholdOverride : c.ok;
      const okClass = ok ? "text-emerald-400" : "text-rose-400";
      const note = c.note ? `<span class="ml-2 text-[10px] text-slate-500">${c.note}</span>` : "";
      const val = typeof c.value === "number" ? `<span class="ml-2 text-[10px] text-slate-500">(${c.value})</span>` : "";
      return `<div class="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
        <div class="text-xs">${c.label}${note}${val}</div>
        <div class="text-xs font-semibold ${okClass}">${ok ? "满足" : "未满足"}</div>
      </div>`;
    })
    .join("");
  box.innerHTML = `
    <div class="text-xs text-slate-400 mb-2">胡牌条件检查</div>
    <div class="grid gap-2">${rows}</div>
  `;
}

function renderFanDetail(detail) {
  const box = el("fan-detail");
  if (!box) return;
  if (!detail) {
    box.innerHTML = "";
    return;
  }
  const reasons = (detail.reasons || [])
    .map((r) => `<span class="px-2 py-1 rounded-lg bg-slate-950/60 border border-slate-800 text-[10px]">${r}</span>`)
    .join(" ");
  const pairs = (detail.pairs || [])
    .map((p) => {
      const name = displayName(p.player_id);
      return `<span class="px-2 py-1 rounded-lg border ${p.ok ? "border-emerald-500 text-emerald-300" : "border-rose-500 text-rose-300"} text-[10px]">
        ${name} ${p.ok ? "✔" : "✖"}
      </span>`;
    })
    .join(" ");
  box.innerHTML = `
    <div class="text-xs text-slate-400 mb-2">番数细节</div>
    <div class="text-xs text-slate-300">自身番：${detail.fan || 0}</div>
    <div class="mt-2 flex flex-wrap gap-2">${reasons || "<span class=\"text-[10px] text-slate-500\">暂无番数明细</span>"}</div>
    <div class="mt-2 flex flex-wrap gap-2">${pairs || "<span class=\"text-[10px] text-slate-500\">暂无对手番判定</span>"}</div>
  `;
}

function renderSeats() {
  const me = state.room.players.find((p) => p.player_id === state.playerId);
  if (!me) return;
  const nextAfterDiscard = () => {
    if (!state.room.last_discard) return null;
    const discarder = state.room.last_discard[0];
    const disc = state.room.players.find((p) => p.player_id === discarder);
    if (!disc) return null;
    const nextSeat = (disc.seat + 1) % 4;
    const nextP = state.room.players.find((p) => p.seat === nextSeat);
    return nextP ? nextP.player_id : null;
  };
  const claimThinkingId = state.room.phase === "claim" ? state.room.claim_focus || null : null;
  const map = { 0: "south", 1: "west", 2: "north", 3: "east" };
  const labels = {
    south: "你",
    west: "下家",
    north: "对家",
    east: "上家",
  };
  const slots = { south: null, west: null, north: null, east: null };
  state.room.players.forEach((p) => {
    const diff = (p.seat - me.seat + 4) % 4;
    const key = map[diff];
    slots[key] = p;
  });
  Object.keys(slots).forEach((k) => {
    const slot = slots[k];
    const elId = `seat-${k}`;
    if (!slot) {
      el(elId).innerHTML = `<div class="text-xs text-slate-500">${labels[k]}：空位</div>`;
      return;
    }
    const thinking =
      (state.room.phase === "playing" && state.room.turn === slot.player_id) ||
      (state.room.phase === "claim" && claimThinkingId && slot.player_id === claimThinkingId);
    const status = thinking ? "思考中" : state.room.phase === "claim" ? "有人考虑中" : "等待";
    if (thinking) {
      el(elId).classList.add("seat-thinking");
    } else {
      el(elId).classList.remove("seat-thinking");
    }
    const melds = (slot.melds || []).map((m) => {
      const tiles = (m.tiles || []).map((t) => {
        const extra = m.special === "laizi" ? "tile-laizi" : m.special === "pizi" ? "tile-pizi" : "";
        return `<img class="tile-mini-img ${extra}" src="${tileImage(t)}" alt="${prettyTile(t)}" />`;
      });
      return `<div class="flex items-center gap-1 rounded-lg bg-slate-950/50 border border-slate-800/60 px-1 py-0.5">${tiles.join(
        ""
      )}</div>`;
    });
    const meldText = melds.length ? melds.join("") : "<span class=\"text-[10px] text-slate-500\">无副露</span>";
    const score = slot.score || { fan: 0 };
    const fanText = `番 ${score.fan || 0}`;
    const pairStatus = (state.fanDetail && state.fanDetail.pairs || []).find((p) => p.player_id === slot.player_id);
    const pairBadge =
      slot.player_id !== state.playerId && pairStatus
        ? `<span class="ml-2 inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border ${
            pairStatus.ok ? "border-emerald-500/60 text-emerald-300 bg-emerald-500/10" : "border-rose-500/60 text-rose-300 bg-rose-500/10"
          }"><span class="inline-block h-1.5 w-1.5 rounded-full ${pairStatus.ok ? "bg-emerald-400" : "bg-rose-400"}"></span>${
            pairStatus.ok ? "可胡" : "未够"
          }</span>`
        : "";
    el(elId).innerHTML = `
      <div class="flex items-center justify-between">
        <div class="text-xs text-slate-400">${labels[k]}</div>
        <div class="text-[10px] ${thinking ? "text-orange-400 font-semibold" : "text-slate-500"}">${status}</div>
      </div>
      <div class="mt-1 font-semibold ${slot.player_id === state.playerId ? "text-orange-300" : "text-slate-200"}">
        ${slot.name}${slot.player_id === state.playerId ? "（你）" : ""}${pairBadge} ${
      slot.player_id === state.room.owner_id
        ? "<span class=\"ml-1 text-[10px] bg-orange-500 text-slate-900 px-1.5 py-0.5 rounded\">房主</span>"
        : ""
    } ${
      slot.player_id === state.room.dealer_id
        ? "<span class=\"ml-1 text-[10px] bg-emerald-500 text-slate-900 px-1.5 py-0.5 rounded\">庄家</span>"
        : ""
    }
      </div>
      <div class="text-xs text-slate-500">座位 ${slot.seat + 1} · ${slot.ready ? "已准备" : "未准备"} · ${fanText}</div>
      <div class="mt-1 flex flex-wrap gap-2">${meldText}</div>
    `;
  });
}

function discardTileHtml(tile, pid) {
  const label = `${displayName(pid)} ${prettyTile(tile)}`;
  return `<div class="flex flex-col items-center gap-1">
    <img class="tile-mini-img" src="${tileImage(tile)}" alt="${label}" />
    <span class="text-[10px] text-slate-500">${displayName(pid)}</span>
  </div>`;
}

function tileClass(tile) {
  if (!tile) return "tile-honor";
  if (tile.startsWith("wan")) return "tile-wan";
  if (tile.startsWith("tiao")) return "tile-tiao";
  if (tile.startsWith("tong")) return "tile-tong";
  return "tile-honor";
}

function renderHand(hand) {
  state.hand = hand;
  const handEl = el("hand");
  handEl.innerHTML = "";
  handEl.ondragover = (ev) => {
    if (ev.target === handEl) {
      ev.preventDefault();
      state.dragOverIndex = hand.length;
      renderHand(state.handOrder);
    }
  };
  handEl.ondrop = (ev) => {
    if (ev.target === handEl) {
      ev.preventDefault();
      const from = Number(ev.dataTransfer.getData("text/plain"));
      const to = hand.length;
      if (!Number.isNaN(from) && from !== to) {
        const item = state.handOrder.splice(from, 1)[0];
        state.handOrder.splice(to, 0, item);
        state.dragIndex = null;
        state.dragOverIndex = null;
        renderHand(state.handOrder);
        saveHandOrder();
      }
    }
  };
  let drawnMarked = false;
  let drawnIndex = -1;
  if (state.selectedIndex != null) {
    drawnIndex = state.selectedIndex;
  } else if (state.lastDraw) {
    for (let i = hand.length - 1; i >= 0; i -= 1) {
      if (hand[i] === state.lastDraw) {
        drawnIndex = i;
        break;
      }
    }
  }
  hand.forEach((tile, idx) => {
    if (state.dragOverIndex === idx && state.dragIndex !== null && state.dragIndex !== idx) {
      const ph = document.createElement("div");
      ph.className = "tile-placeholder";
      ph.dataset.index = String(idx);
      ph.ondragover = onDragOver;
      ph.ondrop = onDrop;
      handEl.appendChild(ph);
    }
    const card = document.createElement("img");
    card.className = "tile-img";
    card.src = tileImage(tile);
    card.alt = prettyTile(tile);
    card.onerror = () => {
      const fallback = tileFallback(tile, idx, !drawnMarked && idx === drawnIndex);
      card.replaceWith(fallback);
    };
    if (!drawnMarked && idx === drawnIndex) {
      if (state.selectedIndex != null) {
        card.classList.add("selected");
      } else {
        card.classList.add("drawn");
      }
      drawnMarked = true;
    }
    card.draggable = true;
    card.dataset.index = String(idx);
    card.ondragstart = onDragStart;
    card.ondragover = onDragOver;
    card.ondrop = onDrop;
    card.ondragend = onDragEnd;
    card.onclick = () => {
      state.selectedIndex = idx;
      state.selectedTile = tile;
      renderHand(state.handOrder);
      updateSelectedGangButton();
    };
    handEl.appendChild(card);
  });
  if (state.dragOverIndex === hand.length && state.dragIndex !== null) {
    const ph = document.createElement("div");
    ph.className = "tile-placeholder";
    ph.dataset.index = String(hand.length);
    ph.ondragover = onDragOver;
    ph.ondrop = onDrop;
    handEl.appendChild(ph);
  }

  updateSelectedGangButton();
  if (state.selectedTile && !hand.includes(state.selectedTile)) {
    state.selectedTile = null;
    state.selectedIndex = null;
    updateSelectedGangButton();
  }
}

function renderMelds(melds) {
  state.melds = melds || [];
  if (!state.melds.length) {
    el("melds").textContent = "";
    return;
  }
  el("melds").textContent = "";
}

function animateDeal(finalHand) {
  if (!finalHand || !finalHand.length) {
    state.dealing = false;
    renderHand(finalHand || []);
    return;
  }
  let i = 0;
  const timer = setInterval(() => {
    i += 4;
    if (i > finalHand.length) i = finalHand.length;
    renderHand(finalHand.slice(0, i));
    if (i >= finalHand.length) {
      clearInterval(timer);
      state.dealing = false;
      renderHand(finalHand);
    }
  }, 160);
}

function displayName(playerId) {
  if (!state.room) return "";
  if (playerId === "draw") return "流局";
  const p = state.room.players.find((x) => x.player_id === playerId);
  return p ? p.name : "未知";
}

function prettyTile(tile) {
  if (tile.startsWith("wan")) return tile.replace("wan", "") + "万";
  if (tile.startsWith("tiao")) return tile.replace("tiao", "") + "条";
  if (tile.startsWith("tong")) return tile.replace("tong", "") + "筒";
  const map = {
    dong: "东",
    nan: "南",
    xi: "西",
    bei: "北",
    zhong: "中",
    fa: "發",
    bai: "白",
  };
  return map[tile] || tile;
}

function tileImage(tile) {
  if (!tile) return "";
  if (tile.startsWith("tong")) return `/static/images/bing${tile.replace("tong", "")}.svg`;
  return `/static/images/${tile}.svg`;
}

function tileFallback(tile, idx, drawn) {
  const card = document.createElement("div");
  card.className = `tile-card text-sm ${tileClass(tile)}`;
  if (drawn) card.classList.add("drawn");
  card.textContent = prettyTile(tile);
  card.draggable = true;
  card.dataset.index = String(idx);
  card.ondragstart = onDragStart;
  card.ondragover = onDragOver;
  card.ondrop = onDrop;
  card.ondragend = onDragEnd;
  return card;
}

function showToast(text) {
  const toast = el("toast");
  toast.textContent = text;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    toast.classList.remove("show");
  }, 1400);
}

function mergeHandOrder(newHand) {
  if (!state.handOrder.length) {
    const saved = loadHandOrder();
    state.handOrder = saved && saved.length ? saved : [...newHand];
  }
  const counts = {};
  newHand.forEach((t) => {
    counts[t] = (counts[t] || 0) + 1;
  });
  const merged = [];
  state.handOrder.forEach((t) => {
    if (counts[t] > 0) {
      merged.push(t);
      counts[t] -= 1;
    }
  });
  newHand.forEach((t) => {
    if (counts[t] > 0) {
      merged.push(t);
      counts[t] -= 1;
    }
  });
  state.handOrder = merged;
  saveHandOrder();
}

function onDragStart(ev) {
  ev.dataTransfer.setData("text/plain", ev.target.dataset.index);
  state.dragIndex = Number(ev.target.dataset.index);
  state.dragOverIndex = state.dragIndex;
  state.selectedIndex = state.dragIndex;
  state.selectedTile = state.handOrder[state.dragIndex];
  ev.target.classList.add("dragging");
}

function onDragOver(ev) {
  ev.preventDefault();
  if (ev.target && ev.target.dataset && ev.target.dataset.index != null) {
    const idx = Number(ev.target.dataset.index);
    if (!Number.isNaN(idx) && idx !== state.dragOverIndex) {
      state.dragOverIndex = idx;
      renderHand(state.handOrder);
    }
  }
}

function onDrop(ev) {
  ev.preventDefault();
  const from = Number(ev.dataTransfer.getData("text/plain"));
  const to = state.dragOverIndex != null ? state.dragOverIndex : Number(ev.target.dataset.index);
  if (Number.isNaN(from) || Number.isNaN(to) || from === to) return;
  const item = state.handOrder.splice(from, 1)[0];
  state.handOrder.splice(to, 0, item);
  state.dragIndex = null;
  state.dragOverIndex = null;
  renderHand(state.handOrder);
  saveHandOrder();
}

function onDragEnd(ev) {
  ev.target.classList.remove("dragging");
  state.dragIndex = null;
  state.dragOverIndex = null;
  renderHand(state.handOrder);
  clearDiscardDrop();
  updateSelectedGangButton();
}

function clearDropTargets() {
  document.querySelectorAll(".drop-target").forEach((el) => el.classList.remove("drop-target"));
}

function setupDiscardDrop() {
  const discardEl = el("discards");
  discardEl.ondragover = (ev) => {
    ev.preventDefault();
    discardEl.classList.add("active");
  };
  discardEl.ondragleave = () => {
    discardEl.classList.remove("active");
  };
  discardEl.ondrop = async (ev) => {
    ev.preventDefault();
    discardEl.classList.remove("active");
    const from = Number(ev.dataTransfer.getData("text/plain"));
    if (Number.isNaN(from)) return;
    const tile = state.handOrder[from];
    await discard(tile);
  };
}

function clearDiscardDrop() {
  const discardEl = el("discards");
  discardEl.classList.remove("active");
}

function handOrderKey() {
  return `mahjong_hand_order_${state.roomId}_${state.playerId}`;
}

function saveHandOrder() {
  if (!state.roomId || !state.playerId) return;
  try {
    localStorage.setItem(handOrderKey(), JSON.stringify(state.handOrder));
  } catch (err) {
    // ignore storage errors
  }
}

function loadHandOrder() {
  if (!state.roomId || !state.playerId) return null;
  try {
    const raw = localStorage.getItem(handOrderKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch (err) {
    return null;
  }
  return null;
}

el("create-btn").onclick = async () => {
  const name = el("create-name").value.trim() || randomName();
  const res = await post("/api/rooms", { name });
  state.roomId = res.room_id;
  state.playerId = res.player_id;
  state.handOrder = [];
  state.hasDealt = false;
  el("create-result").textContent = `房间号：${res.room_id}，复制给朋友吧。`;
  const createModal = el("create-modal");
  if (createModal) {
    createModal.classList.add("hidden");
    createModal.classList.remove("flex");
  }
  connectWS();
  refreshLobby();
  saveSession();
  showGameView();
};

el("join-btn").onclick = async () => {
  const roomId = el("join-room").value.trim();
  const name = el("join-name").value.trim() || randomName();
  const res = await post(`/api/rooms/${roomId}/join`, { name });
  state.roomId = res.room_id;
  state.playerId = res.player_id;
  state.handOrder = [];
  state.hasDealt = false;
  const searchModal = el("search-modal");
  if (searchModal) {
    searchModal.classList.add("hidden");
    searchModal.classList.remove("flex");
  }
  connectWS();
  saveSession();
  showGameView();
};

el("ready-btn").onclick = async () => {
  if (!state.roomId) return;
  try {
    const res = await post(`/api/rooms/${state.roomId}/ready`, { player_id: state.playerId });
    if (res && typeof res.ready === "boolean") {
      if (state.room) {
        const me = state.room.players.find((p) => p.player_id === state.playerId);
        if (me) me.ready = res.ready;
      }
      const btn = el("ready-btn");
      if (btn) {
        btn.textContent = res.ready ? "已准备" : "准备";
        btn.disabled = !!res.ready;
        btn.classList.toggle("opacity-50", !!res.ready);
      }
    }
    flushState();
  } catch (err) {
    alert(err.message);
  }
};

el("selected-gang-btn").onclick = async () => {
  if (!state.roomId || !state.selectedTile) return;
  try {
    await post(`/api/rooms/${state.roomId}/gang`, {
      player_id: state.playerId,
      tile: state.selectedTile,
    });
  } catch (err) {
    alert(err.message);
  }
};

// 房主开始按钮已移除，改为全员准备

// 自动摸牌：无需按钮

const winBtn = el("win-btn");
if (winBtn) {
  winBtn.onclick = async () => {
    if (!state.roomId) return;
    try {
      await post(`/api/rooms/${state.roomId}/declare_win`, { player_id: state.playerId });
    } catch (err) {
      alert(err.message);
    }
  };
}

async function discard(tile) {
  if (!state.roomId) return;
  try {
    await post(`/api/rooms/${state.roomId}/discard`, { player_id: state.playerId, tile });
  } catch (err) {
    alert(err.message);
  }
}

async function fetchActions() {
  if (!state.roomId) return;
  try {
    const res = await post(`/api/rooms/${state.roomId}/actions`, { player_id: state.playerId });
    renderClaimActions(res);
  } catch (err) {
    // ignore
  }
}

function flushState() {
  if (!state.roomId || !state.playerId) return;
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
  state.ws.send(JSON.stringify({ type: "hand" }));
}

function renderClaimActions(data) {
  const actions = data.actions || [];
  const chiOptions = data.chi_options || [];
  const gangOptions = data.gang_options || [];
  renderClaimHighlights(actions, chiOptions);
  // auto-pass if only pass is available (no modal)
  if (
    state.room &&
    state.room.phase === "claim" &&
    actions.length === 1 &&
    actions[0] === "pass" &&
    state.lastAutoPassSeq !== state.room.claim_seq
  ) {
    state.lastAutoPassSeq = state.room.claim_seq;
    claim("pass");
  }
  renderClaimModal(actions, chiOptions, gangOptions);

}

function renderClaimModal(actions, chiOptions, gangOptions) {
  const modal = el("claim-modal");
  const body = el("claim-modal-body");
  const container = el("claim-modal-actions");
  if (!modal || !body || !container) return;

  const actionable = actions.filter((a) => a !== "pass");
  const show = state.room && state.room.phase === "claim" && actionable.length > 0;
  if (!show) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    container.innerHTML = "";
    body.textContent = "";
    state.claimLocked = false;
    return;
  }

  modal.classList.remove("hidden");
  modal.classList.add("flex");
  body.innerHTML = claimModalBody(actions, chiOptions);
  container.innerHTML = "";
  state.claimLocked = false;

  const addBtn = (label, onClick, primary = false) => {
    const btn = document.createElement("button");
    btn.textContent = label;
    btn.className = primary
      ? "rounded-xl bg-orange-500 text-slate-950 px-4 py-3 text-sm font-semibold shadow-lg shadow-orange-500/20"
      : "rounded-xl border border-slate-700 px-4 py-3 text-sm hover:border-slate-500";
    btn.onclick = () => {
      if (state.claimLocked) return;
      state.claimLocked = true;
      Array.from(container.querySelectorAll("button")).forEach((b) => {
        b.disabled = true;
        b.classList.add("opacity-60");
      });
      onClick();
    };
    container.appendChild(btn);
  };

  if (actions.includes("hu")) addBtn("胡", () => claim("hu"), true);
  if (actions.includes("peng")) addBtn("碰", () => claim("peng"));
  if (actions.includes("gang")) {
    if (gangOptions.length) {
      gangOptions.forEach((opt) => addBtn(`杠(${opt.type}) ${prettyTile(opt.tile)}`, () => gang(opt.tile)));
    } else {
      addBtn("杠", () => claim("gang"));
    }
  }
  if (actions.includes("chi")) {
    chiOptions.forEach((opt) => addBtn(`吃 ${opt.map(prettyTile).join(" ")}`, () => claim("chi", opt)));
  }
  if (actions.includes("pass")) addBtn("过", () => claim("pass"));
}

function claimModalBody(actions, chiOptions) {
  if (!state.room || !state.room.last_discard) return "请选择操作";
  const [pid, tile] = state.room.last_discard;
  const need = actions.filter((a) => a !== "pass");
  const label = prettyTile(tile);
  const rows = [];
  if (need.includes("peng")) {
    rows.push({
      name: "碰",
      tiles: `<img class="tile-mini-img" src="${tileImage(tile)}" alt="${label}" /><img class="tile-mini-img" src="${tileImage(tile)}" alt="${label}" />`,
    });
  }
  if (need.includes("gang")) {
    rows.push({
      name: "杠",
      tiles: `<img class="tile-mini-img" src="${tileImage(tile)}" alt="${label}" /><img class="tile-mini-img" src="${tileImage(tile)}" alt="${label}" /><img class="tile-mini-img" src="${tileImage(tile)}" alt="${label}" />`,
    });
  }
  if (need.includes("hu")) {
    rows.push({
      name: "胡",
      tiles: `<img class="tile-mini-img" src="${tileImage(tile)}" alt="${label}" />`,
    });
  }
  if (need.includes("chi") && chiOptions.length) {
    chiOptions.forEach((opt) => {
      rows.push({
        name: "吃",
        tiles: opt.map((t) => `<img class="tile-mini-img" src="${tileImage(t)}" alt="${prettyTile(t)}" />`).join(""),
      });
    });
  }
  if (!rows.length) return "请选择操作";
  return `
    <div class="flex items-center gap-3">
      <div class="flex flex-col items-center gap-1">
        <div class="text-xs text-slate-400">来牌</div>
        <img class="tile-mini-img" src="${tileImage(tile)}" alt="${label}" />
        <div class="text-[10px] text-slate-500">${displayName(pid)}</div>
      </div>
      <div class="flex flex-col gap-2">
        ${rows
          .map(
            (r) => `
            <div class="flex items-center gap-2">
              <div class="text-xs text-slate-400 w-8">${r.name}</div>
              <div class="flex gap-1">${r.tiles}</div>
            </div>
          `
          )
          .join("")}
      </div>
    </div>
  `;
}

function renderClaimHighlights(actions, chiOptions) {
  const handEl = el("hand");
  if (!handEl) return;
  const cards = Array.from(handEl.children);
  cards.forEach((c) => c.classList.remove("dim", "hl"));
}

async function claim(action, tiles) {
  if (!state.roomId) return;
  try {
    const res = await post(`/api/rooms/${state.roomId}/claim`, {
      player_id: state.playerId,
      action,
      tiles,
    });
    if (res && res.status === "already_claimed") {
      fetchActions();
      return;
    }
  } catch (err) {
    if (err && (err.message || "").includes("Already claimed")) return;
    if (err && (err.message || "").includes("No claim available")) return;
    alert(err.message);
  }
}

async function gang(tile) {
  if (!state.roomId) return;
  try {
    await post(`/api/rooms/${state.roomId}/gang`, {
      player_id: state.playerId,
      tile,
    });
  } catch (err) {
    alert(err.message);
  }
}

async function refreshLobby() {
  try {
    const listEl = el("lobby-list");
    if (listEl) listEl.textContent = "加载中…";
    const data = await get("/api/rooms");
    const rooms = Array.isArray(data) ? data : data.rooms || [];
    renderLobby(rooms);
  } catch (err) {
    const msg = err && err.message ? err.message : "大厅加载失败";
    const listEl = el("lobby-list");
    if (listEl) listEl.textContent = msg;
  }
}

function renderLobby(rooms) {
  if (!rooms.length) {
    el("lobby-list").textContent = "暂无房间";
    return;
  }
  const items = rooms
    .sort((a, b) => a.room_id.localeCompare(b.room_id))
    .map((r) => {
      const status = r.started ? "进行中" : "等待中";
      return `<div class="flex items-center justify-between rounded-xl bg-slate-950/40 border border-slate-800 px-3 py-2 text-sm mb-2">
        <div>房间 ${r.room_id} · ${r.players}/4 · ${status}</div>
        <button class="rounded-lg bg-slate-200 text-slate-900 text-xs px-2 py-1" data-room="${r.room_id}">进入</button>
      </div>`;
    })
    .join("");
  el("lobby-list").innerHTML = items;
  Array.from(el("lobby-list").querySelectorAll("button[data-room]")).forEach((btn) => {
    btn.onclick = async () => {
      const roomId = btn.getAttribute("data-room");
      const name = el("join-name").value.trim() || randomName();
      try {
        const res = await post(`/api/rooms/${roomId}/join`, { name });
        state.roomId = res.room_id;
        state.playerId = res.player_id;
        state.handOrder = [];
        state.hasDealt = false;
        connectWS();
        saveSession();
        showGameView();
      } catch (err) {
        alert(err.message);
      }
    };
  });
}

function setupSearchModal() {
  const openBtn = el("open-search");
  const closeBtn = el("close-search");
  const modal = el("search-modal");
  if (!openBtn || !closeBtn || !modal) return;
  openBtn.onclick = () => {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  };
  closeBtn.onclick = () => {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  };
  modal.addEventListener("click", (e) => {
    if (e.target === modal) {
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    }
  });
}

function setupCreateModal() {
  const openBtn = el("open-create");
  const closeBtn = el("close-create");
  const modal = el("create-modal");
  if (!openBtn || !closeBtn || !modal) return;
  openBtn.onclick = () => {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  };
  closeBtn.onclick = () => {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  };
  modal.addEventListener("click", (e) => {
    if (e.target === modal) {
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    }
  });
}

function connectLobbyWS() {
  if (state.lobbyWs) return;
  const ws = new WebSocket(wsUrl("/ws/lobby"));
  state.lobbyWs = ws;
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.rooms) renderLobby(msg.rooms);
  };
  ws.onclose = () => {
    state.lobbyWs = null;
  };
}

function disconnectLobbyWS() {
  if (state.lobbyWs) {
    state.lobbyWs.close();
    state.lobbyWs = null;
  }
}

function randomName() {
  const pool = ["小武", "阿泽", "阿玲", "阿强", "小北", "小南", "小东", "小西"];
  return pool[Math.floor(Math.random() * pool.length)];
}

el("refresh-btn").onclick = refreshLobby;

function onReady(fn) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", fn);
  } else {
    fn();
  }
}

onReady(() => {
  setupSearchModal();
  setupCreateModal();
  const langSelect = el("lang-select");
  if (langSelect) {
    langSelect.onchange = () => applyLanguage(langSelect.value);
  }
  const themeSwitch = el("theme-switch");
  if (themeSwitch) {
    themeSwitch.onchange = () => {
      applyTheme(themeSwitch.checked ? "dark" : "light");
    };
  }
  const initLang = localStorage.getItem("lang") || "zh";
  applyLanguage(initLang);
  const initTheme = localStorage.getItem("theme") || "dark";
  applyTheme(initTheme);
  const nextBtn = el("next-round-btn");
  if (nextBtn) {
    nextBtn.onclick = async () => {
      if (!state.roomId) return;
      try {
        await post(`/api/rooms/${state.roomId}/ready`, { player_id: state.playerId });
      } catch (err) {
        alert(err.message);
      }
    };
  }
  const leaveAfterWin = el("leave-after-win");
  if (leaveAfterWin) {
    leaveAfterWin.onclick = () => {
      el("leave-btn").click();
    };
  }
  refreshLobby();
  connectLobbyWS();
  restoreSession();
});

function showGameView() {
  el("lobby-view").classList.add("hidden");
  el("room-panel").classList.remove("hidden");
  disconnectLobbyWS();
}

function showLobbyView() {
  el("lobby-view").classList.remove("hidden");
  el("room-panel").classList.add("hidden");
  const winModal = el("win-modal");
  if (winModal) {
    winModal.classList.add("hidden");
    winModal.classList.remove("flex");
  }
  refreshLobby();
  connectLobbyWS();
}

el("leave-btn").onclick = () => {
  if (state.roomId && state.playerId) {
    post(`/api/rooms/${state.roomId}/leave`, { player_id: state.playerId }).catch(() => {});
  }
  if (state.ws) state.ws.close();
  state.roomId = null;
  state.playerId = null;
  state.room = null;
  state.hand = [];
  state.melds = [];
  state.handOrder = [];
  state.hasDealt = false;
  clearSession();
  showLobbyView();
};
