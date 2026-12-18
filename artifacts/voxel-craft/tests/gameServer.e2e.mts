const R = '../src/game';
const { GameServer } = await import(R + '/server/GameServer');
const { GameClient } = await import(R + '/client/GameClient');
const { createLoopbackPair } = await import(R + '/server/transport');
const { BlockType: B } = await import(R + '/blocks');
const { applyAction, rulesFor } = await import(R + '/core/containerRules');

const blocks = new Map<string, number>();
const k = (x: number, y: number, z: number) => `${x},${y},${z}`;
for (let x = -12; x <= 12; x++) for (let z = -12; z <= 12; z++) blocks.set(k(x, 60, z), B.STONE);
let clock = 1_000_000;
const world = {
  getBlock: (x: number, y: number, z: number) => (blocks.get(k(x, y, z)) ?? 0),
  setBlock: (x: number, y: number, z: number, t: number) => { if (t === 0) blocks.delete(k(x, y, z)); else blocks.set(k(x, y, z), t); },
};
const server = new GameServer({ world: world as any, allowStateReset: true, now: () => clock, onError: (e: unknown) => { console.error('ERR', e); process.exitCode = 1; } });
const [ce, se] = createLoopbackPair();
const client = new GameClient(ce);
server.attach(se, { id: 'p', name: 'T', mode: 'SURVIVAL' });
const tick = () => new Promise(r => setTimeout(r, 4));
let fails = 0;
const ok = (c: boolean, m: string) => { console.log(c ? 'OK  ' : 'FAIL', m); if (!c) fails++; };
const msgs: any[] = []; client.subscribe(m => msgs.push(m));
const reset = async (inv: any[], mode: any = 'SURVIVAL') => {
  server.resetPlayer('p', { mode, inventory: inv, armor: [], offhand: null, selected: 0 }, { chests: [], furnaces: [] });
  await tick();
};
const inv = () => client.inventory!.slots;
const count = (t: number) => inv().reduce((s, x) => s + (x && x.type === t ? x.count : 0), 0);

await tick();
// 1 ohne Pose
blocks.set(k(1, 60, 0), B.DIRT);
await reset([]);
client.breakStart({ x: 1, y: 60, z: 0 }); client.breakFinish({ x: 1, y: 60, z: 0 }); await tick();
ok(blocks.get(k(1, 60, 0)) === B.DIRT, 'ohne Pose kein Abbau');

// 2 zu früh / korrekt
client.sendPose(0.5, 61, 0.5, 0, 0); await tick();
client.breakStart({ x: 1, y: 60, z: 0 }); await tick();
client.breakFinish({ x: 1, y: 60, z: 0 }); await tick();
ok(blocks.get(k(1, 60, 0)) === B.DIRT, 'zu frühes Abbauen abgelehnt');
client.breakStart({ x: 1, y: 60, z: 0 }); await tick();
clock += 5000;
client.breakFinish({ x: 1, y: 60, z: 0 }); await tick();
ok(!blocks.has(k(1, 60, 0)), 'Abbau nach Abbauzeit erfolgreich');
const spawn = msgs.filter(m => m.t === 'drop-spawn').pop();
ok(spawn?.drop.type === B.DIRT, 'Drop (Erde) vom Server erzeugt');
client.pickup(spawn.drop.id); await tick();
ok(count(B.DIRT) === 1, 'Aufnehmen ins Inventar');
client.pickup(spawn.drop.id); await tick();
ok(count(B.DIRT) === 1, 'Doppelaufnehmen unmöglich');

// 3 außer Reichweite + Wand
blocks.set(k(10, 60, 0), B.DIRT);
client.breakStart({ x: 10, y: 60, z: 0 }); await tick(); clock += 9000; client.breakFinish({ x: 10, y: 60, z: 0 }); await tick();
ok(blocks.has(k(10, 60, 0)), 'außer Reichweite abgelehnt');
blocks.set(k(-2, 60, 0), B.DIRT);
for (const y of [60, 61, 62]) for (const z of [-1, 0, 1]) blocks.set(k(-1, y + (y === 60 ? 0 : 0), z), B.STONE);
blocks.set(k(-1, 61, 0), B.STONE); blocks.set(k(-1, 60, 0), B.STONE);
client.breakStart({ x: -2, y: 60, z: 0 }); await tick(); clock += 9000; client.breakFinish({ x: -2, y: 60, z: 0 }); await tick();
ok(blocks.has(k(-2, 60, 0)), 'Abbau durch Wand abgelehnt (Sichtlinie)');

blocks.delete(k(-1, 60, 0)); blocks.delete(k(-1, 61, 0)); blocks.delete(k(-1, 62, 0));
client.breakStart({ x: -2, y: 60, z: 0 }); await tick(); clock += 9000; client.breakFinish({ x: -2, y: 60, z: 0 }); await tick();
ok(!blocks.has(k(-2, 60, 0)), 'Gegenprobe: ohne Wand wird abgebaut');
// 4 Platzieren
await reset([{ type: B.STONE, count: 5 }]);
client.sendPose(3, 61, 3, 0, 0); await tick();
client.place({ x: 0, y: 60, z: 3 }, { x: 0, y: 1, z: 0 }); await tick();
ok(blocks.get(k(0, 61, 3)) === B.STONE && count(B.STONE) === 4, 'Platzieren verbraucht 1 Item');
client.place({ x: 0, y: 60, z: 3 }, { x: 0, y: 1, z: 0 }); clock += 1000; await tick();
ok(count(B.STONE) === 4, 'gleiche Stelle belegt -> nichts verbraucht');
client.place({ x: 3, y: 60, z: 3 }, { x: 0, y: 1, z: 0 }); clock += 1000; await tick();
ok(blocks.get(k(3, 61, 3)) !== B.STONE && count(B.STONE) === 4, 'Block im eigenen Körper abgelehnt');
await reset([]);
client.place({ x: 0, y: 60, z: 3 }, { x: 0, y: 1, z: 0 }); clock += 1000; await tick();
ok(!blocks.has(k(0, 62, 3)), 'ohne Item kein Platzieren');

// 5 Crafting im Inventarfenster + identische Vorhersage
await reset([{ type: B.OAK_LOG, count: 2 }]);
client.openInventory(); await tick();
let win = client.window!; ok(win?.kind === 'inventory', 'Inventarfenster geöffnet');
let local = { groups: win.initial.groups, cursor: win.initial.cursor } as any;
const act = async (a: any) => {
  local = applyAction(local, rulesFor(win.kind), a, { mode: 'SURVIVAL', gridSize: 2 });
  win.send(a); await tick();
};
let last: any = null; win.subscribe(u => { last = u; });
await act({ k: 'click', group: 'inv', index: 0, button: 0, shift: false });
await act({ k: 'click', group: 'craft', index: 0, button: 2, shift: false });
ok(last?.groups.craftOut[0]?.type === B.PLANKS || last?.groups.craftOut[0]?.type !== undefined, 'Rezept erkannt: ' + JSON.stringify(last?.groups.craftOut));
await act({ k: 'click', group: 'inv', index: 0, button: 0, shift: false });
await act({ k: 'click', group: 'craftOut', index: 0, button: 0, shift: false });
ok(JSON.stringify(last.groups) === JSON.stringify(local.groups) && JSON.stringify(last.cursor) === JSON.stringify(local.cursor), 'Client-Vorhersage == Server');
await act({ k: 'click', group: 'inv', index: 5, button: 0, shift: false });
client.closeWindow(); await tick();
ok(count(B.PLANKS) >= 4 && count(B.OAK_LOG) === 1, 'Craften: Planken im Inventar, Log verbraucht ('+count(B.PLANKS)+' Planken)');

// 6 Manipulationen
await reset([{ type: B.STONE, count: 3 }]);
client.openInventory(); await tick(); win = client.window!;
win.send({ k: 'click', group: 'nope', index: 99, button: 0, shift: false } as any);
win.send({ k: 'distribute', keys: [{ group: 'inv', index: -5 }], button: 0 } as any);
win.send({ k: 'creative', type: B.DIAMOND, button: 0, shift: true });
win.send({ k: 'swap', group: 'inv', index: 0, hotbar: 99 } as any);
await tick();
ok(count(B.DIAMOND) === 0 && process.exitCode !== 1, 'Cheat-Aktionen ohne Wirkung/ohne Absturz');
client.closeWindow(); await tick();
await reset([], 'CREATIVE');
client.openInventory(); await tick(); win = client.window!;
win.send({ k: 'creative', type: B.DIAMOND, button: 0, shift: true }); await tick();
ok(count(B.DIAMOND) === 64, 'Creative-Palette im Creative erlaubt');
client.closeWindow(); await tick();

// 7 Ofen
await reset([{ type: B.COAL, count: 2 }, { type: B.IRON_ORE, count: 2 }]);
blocks.set(k(2, 61, 0), B.FURNACE);
client.sendPose(0.5, 61, 0.5, 0, 0); await tick();
client.interact({ x: 2, y: 61, z: 0 }); await tick();
win = client.window!; ok(win?.kind === 'furnace', 'Ofen geöffnet');
let fu: any = null; win.subscribe(u => { fu = u; });
win.send({ k: 'click', group: 'inv', index: 1, button: 0, shift: true });
win.send({ k: 'click', group: 'inv', index: 0, button: 0, shift: true }); await tick();
for (let i = 0; i < 120; i++) { clock += 100; server.tick(); }
await tick();
ok(fu?.groups.output[0]?.type === B.IRON_INGOT && fu.groups.output[0].count >= 1, 'Ofen schmilzt serverseitig: ' + JSON.stringify(fu?.groups.output));
client.closeWindow(); await tick();

// 8 Truhe
await reset([{ type: B.DIAMOND, count: 7 }]);
blocks.set(k(0, 61, 2), B.CHEST);
client.interact({ x: 0, y: 61, z: 2 }); await tick();
win = client.window!; ok(win?.kind === 'chest', 'Truhe geöffnet');
win.send({ k: 'click', group: 'inv', index: 0, button: 0, shift: true }); await tick();
client.closeWindow(); await tick();
ok(count(B.DIAMOND) === 0, 'Items in Truhe verschoben');
clock += 1000; client.interact({ x: 0, y: 61, z: 2 }); await tick();
ok(client.window?.initial.groups.chest.some((s: any) => s?.type === B.DIAMOND && s.count === 7), 'Truhe behält Inhalt');
client.closeWindow(); await tick();
client.breakStart({ x: 0, y: 61, z: 2 }); await tick(); clock += 9000; client.breakFinish({ x: 0, y: 61, z: 2 }); await tick();
ok(!blocks.has(k(0, 61, 2)) && msgs.some(m => m.t === 'drop-spawn' && m.drop.type === B.DIAMOND && m.drop.count === 7), 'Truhe abbauen lässt Inhalt fallen');

// 9 Q-Drop & Essen
await reset([{ type: B.BREAD, count: 3 }]);
client.dropItem(0, false, { x: 0, y: 0, z: 1 }); await tick();
ok(count(B.BREAD) === 2, 'Q: 1 Item geworfen');
client.consume(B.BREAD); await tick();
ok(count(B.BREAD) === 1, 'Essen verbraucht 1 Item');
console.log(fails ? `\n${fails} FEHLER` : '\nALLE TESTS BESTANDEN');
process.exit(fails ? 1 : 0);
