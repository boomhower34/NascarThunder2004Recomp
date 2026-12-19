// The game's music service advances its current playlist entry before starting the next one.
export function skipMusic(game) {
  const m = game.mem;
  if (m.r32(0x2d9804) !== 3 || m.r32(0x2d9808) < 2) return false;
  game.nested(0xc4c70);
  game.nested(0xc4d10);
  return true;
}
