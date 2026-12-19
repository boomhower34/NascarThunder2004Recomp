// Temporarily sets every in-field driver's relationship with each local player to maximum ally or rival.
// APRP stores player-to-driver respect; AIRP stores driver-to-driver respect.

const RACE_TABLE = 0x2f32d8, FIELD_LIST = 0x2dd200, FIELD_SIZE = 0x28a553, SESSION = 0x2bb110;

export function createRaceRelationshipCheat(g, mode, isRaceSetup = () => false, log = message => g.log?.(message)) {
  if (mode !== "lucky" && mode !== "unlucky") throw new Error(`unknown relationship cheat: ${mode}`);
  const label = mode === "lucky" ? "Lucky Day" : "Unlucky Day";
  const status = mode === "lucky" ? "allies" : "rivals";
  const values = mode === "lucky" ? { RESP: 100, PRVR: 0 } : { RESP: 0, PRVR: 100 };
  const m = g.mem, db = g.db, changes = new Map(), capacities = new Map();
  let frame = 19, raceKey = null, loggedRaceKey = null, readHookRaceKey = null, waitingKey = "", lastError = "";
  const keyOf = (table, match) => `${table}:${Object.entries(match).map(([k, v]) => `${k}=${v}`).join(",")}`;
  log(`${label}: enabled; waiting for race data.`);

  function restoreOne(key, change) {
    const rows = change.table.rows;
    if (change.original) {
      const current = rows.find(r => Object.entries(change.match).every(([k, v]) => r[k] === v));
      if (current) Object.assign(current, change.original);
      else rows.push({ ...change.original });
    } else {
      const at = rows.indexOf(change.row);
      if (at >= 0) rows.splice(at, 1);
    }
    db.invalidate?.();
    changes.delete(key);
  }

  function restoreAll() {
    for (const [key, change] of [...changes]) restoreOne(key, change);
    for (const [table, capacity] of capacities) if (table.capacity === capacity.expanded) table.capacity = capacity.original;
    capacities.clear();
    raceKey = null;
    loggedRaceKey = null;
    readHookRaceKey = null;
  }

  function apply(name, table, match, values) {
    const key = keyOf(name, match);
    let change = changes.get(key);
    let row = table.rows.find(r => Object.entries(match).every(([k, v]) => r[k] === v));
    if (!change) {
      change = { table, match, row, original: row ? { ...row } : null };
      changes.set(key, change);
    } else if (change.table !== table) {
      restoreOne(key, change);
      row = table.rows.find(r => Object.entries(match).every(([k, v]) => r[k] === v));
      change = { table, match, row, original: row ? { ...row } : null };
      changes.set(key, change);
    }
    let updated = false;
    if (!row) {
      if (table.rows.length >= table.capacity) {
        const capacity = capacities.get(table) ?? { original: table.capacity, expanded: table.capacity };
        table.capacity = table.rows.length + 1;
        capacity.expanded = table.capacity;
        capacities.set(table, capacity);
      }
      row = change.original ? { ...change.original } : { ...match, ...values };
      table.rows.push(row);
      change.row = row;
      updated = true;
    }
    for (const [field, value] of Object.entries(values)) if (row[field] !== value) { row[field] = value; updated = true; }
    if (updated) db.invalidate?.();
  }

  function tickRace() {
    const rt = m.r32(RACE_TABLE), count = m.r8(FIELD_SIZE);
    const process = g.processState?.(1), session = m.r32(SESSION), setup = isRaceSetup();
    const active = process === 10 || setup;
    if (!rt || count < 2 || count > 43 || !active) {
      if (changes.size) restoreAll();
      if (active) {
        const key = `${rt}:${count}:${session}:${process}`;
        if (key !== waitingKey) {
          waitingKey = key;
          log(`${label}: race screen found; waiting for valid race data (table ${rt}, field ${count}, session ${session}, process ${process}).`);
        }
      }
      return;
    }
    waitingKey = "";

    const field = new Set(Array.from({ length: count }, (_, i) => m.r32(FIELD_LIST + i * 16)));
    const cars = db.tables.get("CARS")?.rows ?? [];
    const byCrid = new Map(cars.map(car => [car.CRID, car]));
    const drivers = [...field].map(crid => byCrid.get(crid)).filter(car => car && car.DRID >= 0);
    const players = drivers.filter(car => car.PLID >= 0);
    const aprp = db.tables.get("APRP"), airp = db.tables.get("AIRP");
    if (!aprp || !airp) throw new Error("the game database has no APRP or AIRP relationship table");
    const nextRaceKey = `${rt}:${m.r16(0x28a56c)}`;

    if (raceKey !== nextRaceKey || [...changes.values()].some(change => change.table !== aprp && change.table !== airp)) {
      restoreAll();
      raceKey = nextRaceKey;
    }

    const wanted = new Set();
    for (const player of players) for (const opponent of drivers) if (opponent.DRID !== player.DRID) {
      const playerKey = keyOf("APRP", { PLID: player.PLID, DRID: opponent.DRID });
      wanted.add(playerKey);
      apply("APRP", aprp, { PLID: player.PLID, DRID: opponent.DRID }, values);
      for (const [other, driver] of [[player.DRID, opponent.DRID], [opponent.DRID, player.DRID]]) {
        const aiKey = keyOf("AIRP", { ODID: other, DRID: driver });
        wanted.add(aiKey);
        apply("AIRP", airp, { ODID: other, DRID: driver }, { RESP: values.RESP });
      }
    }
    for (const [key, change] of [...changes]) if (!wanted.has(key)) restoreOne(key, change);
    if (!players.length || drivers.length < 2) {
      if (changes.size) restoreAll();
      if (!players.length && drivers.length > 1 && loggedRaceKey !== nextRaceKey) {
        loggedRaceKey = nextRaceKey;
        log(`${label}: couldn't identify the player car in the race field.`);
      }
      return;
    }
    if (loggedRaceKey !== nextRaceKey) {
      loggedRaceKey = nextRaceKey;
      log(`${label}: ${status} set for ${players.length} player(s) and ${drivers.length - players.length} other driver(s).`);
    }
    lastError = "";
  }

  function run() {
    try { tickRace(); }
    catch (e) {
      const message = String(e?.message ?? e);
      if (message !== lastError) { lastError = message; log(`${label}: ${message}`); }
    }
  }

  g.onBeforeRelationshipRead = () => {
    run();
    if (raceKey && readHookRaceKey !== raceKey) {
      readHookRaceKey = raceKey;
      log(`${label}: ready before the game reads race relationships.`);
    }
  };

  return {
    tick() {
      if (++frame % 20) return;
      run();
    },
  };
}
