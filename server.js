'use strict';
// =====================================================================
//  BALL SUMO — เซิร์ฟเวอร์เกมออนไลน์ (Node.js + Socket.IO)
//  - ห้องรอเดียวสำหรับทุกคนที่เปิดลิงก์
//  - เริ่มรอบใหม่: ทุกคนในห้องรอได้เล่นพร้อมกัน + เติมบอทตามจำนวนที่เลือก
//  - คนที่เข้ามาตอนกำลังแข่ง จะดูคนอื่นแข่งก่อน แล้วได้เล่นรอบถัดไป
//  - เซิร์ฟเวอร์คำนวณฟิสิกส์ทั้งหมด (กันโกง) แล้วส่งตำแหน่งให้หน้าเว็บ
// =====================================================================
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (req, res) => res.send('ok'));
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Ball Sumo running on port ' + PORT));

// ---------------- ตั้งค่าเกม ----------------
const TICK_RATE = 30;          // คำนวณฟิสิกส์ 30 ครั้ง/วินาที
const DT = 1 / TICK_RATE;
const SEND_EVERY = 2;          // ส่งสถานะให้หน้าเว็บ 15 ครั้ง/วินาที
const BASE_RING = 40;          // รัศมีเส้นแดงปกติ
const BALL_R = 3;              // รัศมีบอล
const LOBBY_TIME = 10;         // เวลารอในห้องก่อนเริ่มรอบ
const INTRO_TIME = 2.5;        // โชว์ชื่อสนาม/โหมด
const COUNTDOWN = 3;
const END_TIME = 5;
const SHRINK_AFTER = 45;       // วินาทีก่อนเส้นแดงเริ่มหด
const MIN_RING = 12;
const MAX_BOTS = 7;
const MAX_ROUND_BALLS = 16;    // จำนวนบอลสูงสุดในสนาม (คน + บอท)
const DASH_POWER = 55;
const DASH_CD = 4;             // คูลดาวน์แดช 4 วินาที
const ITEM_INTERVAL = 5;
const MAX_ITEMS = 3;
const TILE = 6;                // ขนาดแผ่นกระจก (สนามแก้ว)

// พลังของบอลแต่ละแบบ
const BALLS = {
  Fire:      { speed: 1,   power: 1.5, grip: 1 },   // ผลักแรงขึ้น
  Ice:       { speed: 1,   power: 1,   grip: 1 },   // ทำให้คนใกล้ๆ ช้าลง
  Lightning: { speed: 1.4, power: 0.9, grip: 1 },   // เร็วมาก
  Slime:     { speed: 1,   power: 1,   grip: 1.7 }, // เกาะพื้นแน่น
  Robot:     { speed: 1,   power: 1.1, grip: 1.1 }, // สนามเล็กลง
  Galaxy:    { speed: 1,   power: 1,   grip: 1 },   // สนามใหญ่ขึ้น
  Dice:      { speed: 1,   power: 1,   grip: 1 },   // สุ่มก๊อปบอลอื่น
  Whirl:     { speed: 1,   power: 1,   grip: 1 },   // ดูดทุกคนเข้ากลาง
};
const BALL_TYPES = Object.keys(BALLS);
const DICE_POOL = BALL_TYPES.filter(t => t !== 'Dice');

const ARENAS = ['Ocean', 'Ice', 'Candy', 'Space', 'Sky', 'Glass'];
const ARENA_NAME = {
  Ocean: 'Ocean Arena', Ice: 'Ice Arena (Slippery!)', Candy: 'Candy Arena',
  Space: 'Space Arena (Floaty!)', Sky: 'Sky Arena', Glass: 'Glass Arena (Breakable!)',
};
const MODES = ['Normal', 'Normal', 'NoItem', 'Juggernaut', 'Bomb', 'Team', 'Team', 'Spin'];
const MODE_NAME = { Normal: 'Normal', NoItem: 'No Item', Juggernaut: 'Juggernaut', Bomb: 'Bomb Drop', Team: 'Team Battle', Spin: 'Spin' };
const TEAMS = ['Red', 'Blue'];
const SPIN_SPEED = 0.55;       // ความเร็วสนามหมุน (เรเดียน/วินาที)
const SPIN_FLIP = 10;          // สลับทิศทุก 10 วินาที

const ITEMS = ['Energy', 'Spike', 'Invisible', 'Shield', 'Lightning', 'Mega', 'Star', 'Magnet', 'Freeze'];
const ITEM_TIME = { Energy: 15, Spike: 4, Invisible: 4, Shield: 3, Lightning: 4, Mega: 6, Star: 4, Magnet: 4, Freeze: 6 };
const ITEM_NAME = {
  Energy: '🥤 Energy Drink', Spike: '🌵 Spike Ball', Invisible: '👻 Invisible', Shield: '🛡️ Shield',
  Lightning: '⚡ Lightning', Mega: '🥊 Mega Punch', Star: '⭐ Super Star', Magnet: '🧲 Magnet', Freeze: '❄️ Freeze',
};

// ---------------- ตัวช่วย ----------------
const now = () => Date.now() / 1000;
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;
function cleanName(s) {
  s = String(s || '').replace(/[<>&"']/g, '').trim().slice(0, 14);
  return s || 'Player';
}

// ---------------- สถานะเซิร์ฟเวอร์ ----------------
const players = new Map();     // socket.id -> ข้อมูลผู้เล่น
let botCount = 3;
let phase = 'lobby';           // lobby | countdown | fight | end
let phaseEnd = now() + LOBBY_TIME;
let game = null;               // ข้อมูลรอบที่กำลังเล่น
let tickNo = 0;
let ballSeq = 0;

function joinedPlayers() { return [...players.values()].filter(p => p.joined); }
function lobbyInfo() {
  return {
    players: joinedPlayers().map(p => ({ name: p.name, ball: p.ball, team: p.team, wins: p.wins })),
    bots: botCount,
  };
}
function sendLobby() { io.emit('lobby', lobbyInfo()); }
function msg(text, dur) { io.emit('msg', { text, dur: dur || 2 }); }
function setItem(p, item) {
  p.item = item;
  const s = io.sockets.sockets.get(p.id);
  if (s) s.emit('myitem', item);
}
function roundInfo() {
  if (!game) return null;
  return {
    arena: game.arena, mode: game.mode, platR: game.platR, seed: game.seed,
    tiles: game.tiles ? [...game.tiles.keys()] : null,
    balls: game.balls.map(b => ({ id: b.id, name: b.name, btype: b.btype, etype: b.etype, owner: b.owner, team: b.team })),
  };
}

// ---------------- การเชื่อมต่อ ----------------
io.on('connection', socket => {
  const p = {
    id: socket.id, name: 'Player', ball: 'Fire', joined: false,
    input: { x: 0, y: 0 }, dash: false, useItem: false, item: null, wins: 0, team: pick(TEAMS),
  };
  players.set(socket.id, p);
  socket.emit('lobby', lobbyInfo());
  socket.emit('round', roundInfo());   // ถ้ากำลังแข่งอยู่ จะได้ดูได้ทันที

  socket.on('join', d => {
    if (!d || typeof d !== 'object') return;
    p.name = cleanName(d.name);
    if (BALLS[d.ball]) p.ball = d.ball;
    if (TEAMS.includes(d.team)) p.team = d.team;
    p.joined = true;
    sendLobby();
  });
  socket.on('ball', t => { if (BALLS[t]) { p.ball = t; sendLobby(); } });
  socket.on('team', t => { if (TEAMS.includes(t)) { p.team = t; sendLobby(); } });
  socket.on('bots', n => {
    n = Number(n);
    if (!Number.isFinite(n)) return;
    botCount = clamp(Math.round(n), 0, MAX_BOTS);
    sendLobby();
  });
  socket.on('in', d => {
    if (!d || typeof d !== 'object') return;
    let x = Number(d.x) || 0, y = Number(d.y) || 0;
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    p.input = { x, y };
  });
  socket.on('dash', () => { p.dash = true; });
  socket.on('item', () => { p.useItem = true; });
  socket.on('disconnect', () => { players.delete(socket.id); sendLobby(); });
});

// ---------------- เอฟเฟกต์ / ค่าพลัง ----------------
function hasFx(b, k, t) { return (b.effects[k] || 0) > t; }
// โหมดทีม: เป็นศัตรูกันไหม (โหมดอื่นทุกคนเป็นศัตรู)
function enemy(a, b) { return !game || game.mode !== 'Team' || a.team !== b.team; }

function stats(b, t) {
  const def = BALLS[b.etype];
  let speed = def.speed, power = def.power, grip = def.grip;
  if (b.jugg) { speed *= 0.85; power *= 2; grip *= 1.8; }
  if (hasFx(b, 'Energy', t)) speed *= 2;
  if (hasFx(b, 'Mega', t)) power *= 2;
  if (hasFx(b, 'Spike', t)) power *= 2;
  if (hasFx(b, 'Small', t)) { power *= 0.5; grip *= 0.7; }
  for (const o of game.balls) {   // ออร่าน้ำแข็งของ Ice Ball
    if (o !== b && o.alive && o.etype === 'Ice' && enemy(o, b) && Math.hypot(o.x - b.x, o.y - b.y) < 16) { speed *= 0.65; break; }
  }
  return { speed, power, grip };
}

function ballRadius(b, t) {
  return BALL_R * (b.jugg ? 1.6 : 1) * (hasFx(b, 'Small', t) ? 0.6 : 1);
}

// ---------------- เริ่มรอบ ----------------
function startRound() {
  const humans = joinedPlayers();
  const entries = humans.slice(0, MAX_ROUND_BALLS).map(p => ({ name: p.name, owner: p.id, btype: p.ball, team: p.team }));
  for (let i = 1; i <= botCount && entries.length < MAX_ROUND_BALLS; i++) {
    // บอทเข้าทีมที่คนน้อยกว่า
    const red = entries.filter(e => e.team === 'Red').length, blue = entries.filter(e => e.team === 'Blue').length;
    const team = red === blue ? pick(TEAMS) : (red < blue ? 'Red' : 'Blue');
    entries.push({ name: 'Bot ' + i, owner: null, btype: pick(BALL_TYPES), team });
  }
  let mode = pick(MODES);
  if (MODE_NAME[process.env.FORCE_MODE]) mode = process.env.FORCE_MODE; // ใช้ทดสอบโหมดเดียว
  // ถ้ามีทีมเดียว เล่นโหมดทีมไม่ได้ → เปลี่ยนเป็น Normal
  if (mode === 'Team' && new Set(entries.map(e => e.team)).size < 2) mode = 'Normal';
  let ring = BASE_RING;
  for (const e of entries) {
    e.etype = e.btype === 'Dice' ? pick(DICE_POOL) : e.btype;
    if (e.etype === 'Robot') ring *= 0.85;
    else if (e.etype === 'Galaxy') ring *= 1.2;
  }
  ring = clamp(ring, 26, 60);

  const t = now();
  game = {
    arena: pick(ARENAS), mode, ring, spinAngle: 0, spinDir: 1, nextFlip: 0, platR: ring + 6, seed: Math.floor(Math.random() * 1e9),
    balls: [], items: [], bombs: [], tiles: null, t0: t, introEnd: t + INTRO_TIME,
    nextItem: 0, nextBomb: 0, pairCd: new Map(), itemSeq: 0, shrinkMsg: false, lastCount: 0,
  };

  if (game.arena === 'Glass') {
    game.tiles = new Map();
    const n = Math.ceil(game.platR / TILE);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      if (Math.hypot(i * TILE, j * TILE) <= game.platR) game.tiles.set(i + ',' + j, { crack: 0, broken: false });
    }
  }

  if (mode === 'Team') entries.sort((a, b) => (a.team === b.team ? 0 : a.team === 'Red' ? -1 : 1));
  entries.forEach((e, i) => {
    const a = (i / entries.length) * Math.PI * 2 + (mode === 'Team' ? Math.PI / 2 : 0);
    game.balls.push({
      id: ++ballSeq, name: e.name, owner: e.owner, btype: e.btype, etype: e.etype, team: mode === 'Team' ? e.team : null,
      x: Math.cos(a) * ring * 0.6, y: Math.sin(a) * ring * 0.6, vx: 0, vy: 0, r: BALL_R,
      face: a + Math.PI, alive: true, effects: {}, jugg: false, hit: 0,
      nextDash: 0, target: null, retarget: 0, skill: 0.6 + Math.random() * 0.4,
      nextWhirl: 0, whirlUntil: 0, starCd: 0,
    });
  });
  for (const p of players.values()) setItem(p, null);

  if (game.mode === 'Juggernaut') {
    const j = pick(game.balls);
    j.jugg = true;
    j.r = ballRadius(j, t);
  }

  phase = 'countdown';
  phaseEnd = game.introEnd + COUNTDOWN;
  io.emit('round', roundInfo());
  let intro = ARENA_NAME[game.arena] + '\nMode: ' + MODE_NAME[game.mode];
  if (game.mode === 'Juggernaut') intro += '\n👑 ' + game.balls.find(b => b.jugg).name + ' is the JUGGERNAUT!';
  msg(intro, INTRO_TIME);
}

function endRound() {
  game = null;
  phase = 'lobby';
  phaseEnd = now() + LOBBY_TIME;
  for (const p of players.values()) setItem(p, null);
  io.emit('round', null);
  sendLobby();
}

// ---------------- ระหว่างแข่ง ----------------
function eliminate(b, t) {
  if (!b.alive) return;
  b.alive = false;
  b.vx = b.vy = 0;
  msg('💥 ' + b.name + ' is OUT!', 1.5);
  if (b.owner) {
    const p = players.get(b.owner);
    if (p) setItem(p, null);
  }
}

function useItem(b, item, t) {
  if (item === 'Lightning') {
    for (const o of game.balls) {
      if (o !== b && o.alive && enemy(o, b) && !hasFx(o, 'Shield', t) && !hasFx(o, 'Star', t)) o.effects.Small = t + ITEM_TIME.Lightning;
    }
  } else if (item === 'Freeze') {
    let best = null, bd = Infinity;
    for (const o of game.balls) {
      if (o !== b && o.alive && enemy(o, b) && !hasFx(o, 'Shield', t)) {
        const d = Math.hypot(o.x - b.x, o.y - b.y);
        if (d < bd) { bd = d; best = o; }
      }
    }
    if (best) best.effects.Frozen = t + ITEM_TIME.Freeze;
  } else {
    b.effects[item] = t + ITEM_TIME[item];
  }
  msg(b.name + ' used ' + ITEM_NAME[item], 1.5);
}

function crackAt(x, y, t) {
  if (!game.tiles) return;
  for (const [key, tile] of game.tiles) {
    if (tile.crack || tile.broken) continue;
    const [i, j] = key.split(',').map(Number);
    if (Math.hypot(i * TILE - x, j * TILE - y) < 5) tile.crack = t + 0.8;
  }
}

function tileUnder(x, y) {
  if (!game.tiles) return null;
  return game.tiles.get(Math.round(x / TILE) + ',' + Math.round(y / TILE)) || null;
}

function moveBall(b, dir, s) {
  const slip = game.arena === 'Ice', floaty = game.arena === 'Space';
  const maxS = 30 * s.speed;
  const accel = 80 * s.speed * (slip ? 0.45 : 1);
  const m = Math.hypot(dir.x, dir.y);
  if (m > 0.05) {
    const ux = dir.x / m, uy = dir.y / m;
    if (b.vx * ux + b.vy * uy < maxS) {
      const k = accel * Math.min(m, 1) * DT;
      b.vx += ux * k; b.vy += uy * k;
    }
    b.face = Math.atan2(uy, ux);
  }
  const decel = (slip ? 0.4 : floaty ? 1.2 : 2.2) * s.grip;
  const f = Math.max(0, 1 - decel * DT);
  b.vx *= f; b.vy *= f;
}

function dash(b, dir, t) {
  let dx = dir.x, dy = dir.y;
  const m = Math.hypot(dx, dy);
  if (m < 0.1) { dx = Math.cos(b.face); dy = Math.sin(b.face); }
  else { dx /= m; dy /= m; }
  b.vx += dx * DASH_POWER; b.vy += dy * DASH_POWER;
  b.face = Math.atan2(dy, dx);
  b.nextDash = t + DASH_CD;
}

// สมองบอท: วิ่งเข้าหาเป้าหมาย ชนจากด้านในให้ออกนอกเส้น และระวังขอบสนาม
function botThink(b, t) {
  if (hasFx(b, 'Frozen', t)) return { x: 0, y: 0 };
  if (!b.target || !b.target.alive || t > b.retarget || hasFx(b.target, 'Invisible', t)) {
    b.target = null;
    let bd = Infinity;
    for (const o of game.balls) {
      if (o !== b && o.alive && enemy(o, b) && !hasFx(o, 'Invisible', t)) {
        const d = Math.hypot(o.x - b.x, o.y - b.y) + Math.random() * 10;
        if (d < bd) { bd = d; b.target = o; }
      }
    }
    b.retarget = t + 2 + Math.random() * 2;
  }
  let dx = 0, dy = 0;
  const dc = Math.hypot(b.x, b.y);
  if (b.target) {
    const o = b.target, oc = Math.hypot(o.x, o.y);
    let ax = o.x, ay = o.y;
    if (oc > 1) { ax -= (o.x / oc) * 2; ay -= (o.y / oc) * 2; }
    dx = ax - b.x; dy = ay - b.y;
    const m = Math.hypot(dx, dy);
    if (m > 0.1) { dx /= m; dy /= m; }
    const dist = Math.hypot(o.x - b.x, o.y - b.y);
    if (dist < 20 && dist > 6 && t >= b.nextDash && Math.random() < 0.05) {
      dash(b, { x: dx, y: dy }, t);
      b.nextDash += Math.random() * 1.5;
    }
  } else if (dc > 1) { dx = -b.x / dc; dy = -b.y / dc; }
  // สนามแก้ว: ถ้าข้างหน้าเป็นรู ให้หักหลบเข้ากลาง
  if (game.tiles && dc > 0.1) {
    const ahead = tileUnder(b.x + dx * 5, b.y + dy * 5);
    if (!ahead || ahead.broken || ahead.crack) { dx = -b.x / dc; dy = -b.y / dc; }
  }
  const edge = dc / game.ring;
  if (edge > 0.75 && dc > 0.1) {
    const w = clamp((edge - 0.75) / 0.25, 0, 1) * b.skill;
    dx = dx * (1 - w) - (b.x / dc) * w * 1.5;
    dy = dy * (1 - w) - (b.y / dc) * w * 1.5;
    const m = Math.hypot(dx, dy);
    if (m > 0.01) { dx /= m; dy /= m; }
  }
  return { x: dx, y: dy };
}

function fightTick(t) {
  const g = game;
  const elapsed = t - g.t0;

  // ผู้เล่นที่ออกจากเกมกลางคัน = ตกรอบ
  for (const b of g.balls) if (b.alive && b.owner && !players.has(b.owner)) eliminate(b, t);

  let alive = g.balls.filter(b => b.alive);
  if (fightOver(alive)) return finishFight(t, alive);

  // ขนาด + การบังคับ + แดช + ไอเท็ม
  for (const b of alive) {
    b.r = ballRadius(b, t);
    const s = stats(b, t);
    const frozen = hasFx(b, 'Frozen', t);
    let dir;
    if (b.owner) {
      const p = players.get(b.owner);
      dir = frozen ? { x: 0, y: 0 } : p.input;
      if (p.dash && !frozen && t >= b.nextDash) dash(b, dir, t);
      if (p.useItem && p.item) { const it = p.item; setItem(p, null); useItem(b, it, t); }
    } else {
      dir = botThink(b, t);
    }
    moveBall(b, dir, s);
  }

  // แม่เหล็ก (ผลักออก) และ Whirl (ดูดเข้ากลาง)
  for (const b of alive) {
    if (hasFx(b, 'Magnet', t)) {
      for (const o of alive) {
        if (o === b) continue;
        const dx = o.x - b.x, dy = o.y - b.y, d = Math.hypot(dx, dy);
        if (d < 16 && d > 0.1) { o.vx += (dx / d) * 140 * DT; o.vy += (dy / d) * 140 * DT; }
      }
    }
    if (b.etype === 'Whirl') {
      if (!b.nextWhirl) b.nextWhirl = t + 6;
      if (t >= b.nextWhirl) {
        b.whirlUntil = t + 1.5;
        b.nextWhirl = t + 10;
        msg('🌀 ' + b.name + ' pulls everyone to the center!', 1.5);
      }
      if (t < b.whirlUntil) {
        for (const o of alive) {
          if (o === b) continue;
          const d = Math.hypot(o.x, o.y);
          if (d > 1) { o.vx -= (o.x / d) * 70 * DT; o.vy -= (o.y / d) * 70 * DT; }
        }
      }
    }
  }

  // สนามหมุน: พาบอลไหลไปตามการหมุน ยิ่งใกล้ขอบยิ่งแรง
  if (g.mode === 'Spin') {
    if (!g.nextFlip) g.nextFlip = t + SPIN_FLIP;
    if (t >= g.nextFlip) { g.nextFlip = t + SPIN_FLIP; g.spinDir *= -1; msg('🔄 The arena changed direction!', 1.5); }
    const w = SPIN_SPEED * g.spinDir;
    g.spinAngle += w * DT;
    for (const b of alive) {
      const d = Math.hypot(b.x, b.y);
      b.vx += (-w * b.y * 1.6 + (d > 0.1 ? (b.x / d) * w * w * d * 0.6 : 0)) * DT;
      b.vy += (w * b.x * 1.6 + (d > 0.1 ? (b.y / d) * w * w * d * 0.6 : 0)) * DT;
    }
  }

  // เคลื่อนที่
  for (const b of alive) { b.x += b.vx * DT; b.y += b.vy * DT; }

  // ชนกัน
  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) {
      const a = alive[i], b = alive[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), rs = a.r + b.r;
      if (d >= rs || d < 0.0001) continue;
      const nx = dx / d, ny = dy / d;
      const sa = stats(a, t), sb = stats(b, t);
      const ma = a.r * a.r * sa.grip, mb = b.r * b.r * sb.grip;
      const ov = rs - d;
      a.x -= nx * ov * (mb / (ma + mb)); a.y -= ny * ov * (mb / (ma + mb));
      b.x += nx * ov * (ma / (ma + mb)); b.y += ny * ov * (ma / (ma + mb));
      const key = a.id + '_' + b.id;
      if ((g.pairCd.get(key) || 0) > t) continue;
      g.pairCd.set(key, t + 0.3);
      const va = Math.max(a.vx * nx + a.vy * ny, 0);
      const vb = Math.max(-(b.vx * nx + b.vy * ny), 0);
      a.vx -= nx * va; a.vy -= ny * va;
      b.vx += nx * vb; b.vy += ny * vb;
      const floaty = g.arena === 'Space' ? 1.3 : 1;
      if (!hasFx(b, 'Shield', t)) {
        const m = (8 + va * 0.7) * sa.power / sb.grip * floaty;
        b.vx += nx * m; b.vy += ny * m;
      }
      if (!hasFx(a, 'Shield', t)) {
        const m = (8 + vb * 0.7) * sb.power / sa.grip * floaty;
        a.vx -= nx * m; a.vy -= ny * m;
      }
      a.hit = b.hit = t;
      if (va + vb > 20) crackAt((a.x + b.x) / 2, (a.y + b.y) / 2, t);
    }
  }

  // กล่องไอเท็ม
  if (g.mode !== 'NoItem') {
    if (t >= g.nextItem) {
      g.nextItem = t + ITEM_INTERVAL;
      if (g.items.length < MAX_ITEMS) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * g.ring * 0.8;
        g.items.push({ id: ++g.itemSeq, x: Math.cos(a) * r, y: Math.sin(a) * r });
      }
    }
    g.items = g.items.filter(it => {
      for (const b of alive) {
        if (!b.alive || Math.hypot(b.x - it.x, b.y - it.y) > b.r + 2) continue;
        const item = pick(ITEMS);
        if (b.owner) {
          const p = players.get(b.owner);
          if (p && !p.item) { setItem(p, item); return false; }
        } else { useItem(b, item, t); return false; }
      }
      return true;
    });
  }

  // ระเบิดตก
  if (g.mode === 'Bomb' && t >= g.nextBomb) {
    g.nextBomb = t + 1.3;
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * g.ring;
    g.bombs.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, at: t + 1.6 });
  }
  g.bombs = g.bombs.filter(bm => {
    if (t < bm.at) return true;
    for (const b of alive) {
      if (b.alive && !hasFx(b, 'Star', t) && !hasFx(b, 'Shield', t) && Math.hypot(b.x - bm.x, b.y - bm.y) < 6 + b.r) eliminate(b, t);
    }
    crackAt(bm.x, bm.y, t);
    return false;
  });

  // กระจกแตก
  if (g.tiles) for (const tile of g.tiles.values()) if (tile.crack && !tile.broken && t >= tile.crack) tile.broken = true;

  // เส้นแดงหด
  if (elapsed > SHRINK_AFTER) {
    if (!g.shrinkMsg) { g.shrinkMsg = true; msg('⚠️ The red ring is shrinking!', 2); }
    g.ring = Math.max(MIN_RING, g.ring - 0.6 * DT);
  }

  // ออกนอกเส้น / ตกกระจก
  for (const b of alive) {
    if (!b.alive) continue;
    const d = Math.hypot(b.x, b.y);
    const tile = tileUnder(b.x, b.y);
    const fell = g.tiles && (!tile || tile.broken);
    if (d > g.ring || fell) {
      if (hasFx(b, 'Star', t)) {
        if (t > b.starCd && d > 0.1) {
          b.starCd = t + 0.3;
          b.vx = -(b.x / d) * 45; b.vy = -(b.y / d) * 45;
        }
      } else eliminate(b, t);
    }
  }

  alive = g.balls.filter(b => b.alive);
  if (fightOver(alive)) finishFight(t, alive);
}

function fightOver(alive) {
  if (game.mode === 'Team') return new Set(alive.map(b => b.team)).size <= 1;
  return alive.length <= 1;
}

function finishFight(t, alive) {
  phase = 'end';
  phaseEnd = t + END_TIME;
  const winner = alive[0];
  if (winner && game.mode === 'Team') {
    msg('🏆 ' + winner.team.toUpperCase() + ' TEAM WINS!', 4);
    for (const b of game.balls) if (b.owner && b.team === winner.team) { const p = players.get(b.owner); if (p) p.wins++; }
  } else if (winner) {
    msg('🏆 ' + winner.name + ' WINS!', 4);
    if (winner.owner) { const p = players.get(winner.owner); if (p) p.wins++; }
  } else msg('Draw! No one is left', 3);
  sendLobby();
}

// ---------------- ส่งสถานะ ----------------
function statusText(t) {
  if (phase === 'lobby') {
    const n = joinedPlayers().length;
    if (n === 0) return 'Waiting for players...';
    if (n + botCount < 2) return 'Need 2+ players — add bots with +';
    return 'Next round in ' + Math.max(0, Math.ceil(phaseEnd - t)) + 's';
  }
  if (!game) return '';
  const base = ARENA_NAME[game.arena] + ' · ' + MODE_NAME[game.mode];
  if (phase === 'fight') {
    const alive = game.balls.filter(b => b.alive);
    if (game.mode === 'Team') return base + ' · Red ' + alive.filter(b => b.team === 'Red').length + ' vs Blue ' + alive.filter(b => b.team === 'Blue').length;
    return base + ' · ' + alive.length + ' left';
  }
  if (phase === 'end') return 'Round over!';
  return base;
}

function broadcast(t) {
  const s = { ph: phase, st: statusText(t) };
  if (game) {
    s.ring = r1(game.ring);
    if (game.mode === 'Spin') s.sa = r2(game.spinAngle);
    s.b = game.balls.map(b => {
      const fx = {};
      for (const k in b.effects) { const left = b.effects[k] - t; if (left > 0) fx[k] = Math.ceil(left); }
      if (b.etype === 'Whirl' && t < b.whirlUntil) fx.Whirl = 1;
      return [b.id, r1(b.x), r1(b.y), r1(b.r), b.alive ? 1 : 0, r2(b.face), fx,
        b.owner ? r1(Math.max(0, b.nextDash - t)) : 0, t - b.hit < 0.25 ? 1 : 0, b.jugg ? 1 : 0];
    });
    s.it = game.items.map(i => [i.id, r1(i.x), r1(i.y)]);
    s.bo = game.bombs.map(bm => [r1(bm.x), r1(bm.y), r2(bm.at - t)]);
    if (game.tiles) {
      s.tb = []; s.tc = [];
      for (const [k, tile] of game.tiles) { if (tile.broken) s.tb.push(k); else if (tile.crack) s.tc.push(k); }
    }
  }
  io.emit('s', s);
}

// ---------------- ลูปหลัก ----------------
setInterval(() => {
  const t = now();
  tickNo++;
  try {
    if (phase === 'lobby') {
      const n = joinedPlayers().length;
      if (n === 0 || n + botCount < 2) phaseEnd = Math.max(phaseEnd, t + LOBBY_TIME);
      else if (t >= phaseEnd) startRound();
    } else if (phase === 'countdown') {
      if (t >= game.introEnd) {
        const left = Math.ceil(phaseEnd - t);
        if (left > 0 && left !== game.lastCount) { game.lastCount = left; msg(String(left), 0.9); }
      }
      if (t >= phaseEnd) { phase = 'fight'; game.t0 = t; msg('PUSH! 💥', 1.2); }
    } else if (phase === 'fight') {
      fightTick(t);
    } else if (phase === 'end') {
      if (t >= phaseEnd) endRound();
    }
    for (const p of players.values()) { p.dash = false; p.useItem = false; }
  } catch (err) {
    console.error('Game error:', err);
    endRound();
  }
  if (tickNo % SEND_EVERY === 0) broadcast(t);
}, 1000 / TICK_RATE);
