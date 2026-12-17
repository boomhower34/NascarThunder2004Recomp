#!/usr/bin/env node
// uis-text-input-selftest.mjs — keyboard text is queued only while the UI polls the keyboard-result native.

import { createNatives } from "../src/game/uis-natives.mjs";

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };
const native = createNatives();
const poll = () => native.call({ id: 0xda, args: [], sc: { group: 0, screen: 0 } });

check(native.typeText("ignored") === false, "text outside keyboard polling is ignored");
check(poll() === 0 && native.keyboardActive(), "keyboard poll activates native text input");
check(native.typeText("Aé🙂\b") === true, "text accepted while keyboard polling is active");
check([poll(), poll(), poll(), poll(), poll(), poll()].join(",") === "65,233,55357,56898,8,0", "UTF-16 characters and Backspace are returned in order");
poll(); native.typeText("stale"); await new Promise(resolve => setTimeout(resolve, 110));
check(!native.keyboardActive() && poll() === 0, "text queued before the keyboard closes does not leak into its next session");
check(failures === 0, failures ? `${failures} checks failed` : "all checks passed");
process.exit(failures ? 1 : 0);
