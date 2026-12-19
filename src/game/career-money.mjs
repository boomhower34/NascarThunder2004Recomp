const MIN_BALANCE = -2147483648, MAX_BALANCE = 2147483647;

export function careerMoney(db, focus, change = null) {
  if (db?.tables.get("GINF")?.rows[0]?.GMOD !== 2 || focus?.group !== 9 || focus?.screen !== 0)
    throw new Error("Open your career's main menu in the game first.");
  const rows = db.tables.get("CARE")?.rows;
  if (rows?.length !== 1 || !Number.isInteger(rows[0].EARN)) throw new Error("Career bank balance is unavailable.");
  const balance = rows[0].EARN;
  if (change === null) return { balance };
  if (!Number.isSafeInteger(change) || change === 0 || Math.abs(change) > MAX_BALANCE)
    throw new Error("Enter a whole-dollar amount between 1 and 2,147,483,647.");
  const next = balance + change;
  if (next < MIN_BALANCE || next > MAX_BALANCE) throw new Error("The resulting balance is outside the game's supported range.");
  rows[0].EARN = next;
  db.invalidate();
  return { balance: next };
}
