// Pure game state - no rendering in here.
import { evaluateWeaponAttack, isLegalWeaponLoadout } from './character-weapon-rules.js';

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const expandCards = (deck) =>
  deck.cards.flatMap((card) => Array.from({ length: card.qty }, () => ({
    cardId: card.cardId,
    image: card.image,
    name: card.name,
    pitch: card.pitch,
    cost: card.cost,
    type: card.type,
    attackAction: card.attackAction,
    attackReaction: card.attackReaction,
    defenseReaction: card.defenseReaction,
    power: card.power,
    defense: card.defense,
    color: card.color,
    goAgain: card.goAgain,
    combatRules: card.combatRules,
    ability: card.ability,
  })));

export function newPlayer(deck, equipment) {
  return {
    deck,
    hero: deck.hero,
    equipment,
    life: deck.hero.life,
    library: shuffle(expandCards(deck)),
    hand: [],
    pitchZone: [],
    graveyard: [],
  };
}

// Draw up to n cards (a hero's intellect) from the library into the hand.
export function draw(player, n = player.hero.intellect) {
  const drawn = player.library.splice(0, n);
  player.hand.push(...drawn);
  return drawn;
}

// Equipment slots where you can only wear one piece; weapons and "other" can take several.
export const SINGLE_SLOTS = ['head', 'chest', 'arms', 'legs'];
export const SLOT_ORDER = [...SINGLE_SLOTS, 'weapon', 'other'];

export function groupBySlot(equipment) {
  const groups = {};
  for (const e of equipment) (groups[e.slot] ||= []).push(e);
  return SLOT_ORDER.filter((s) => groups[s]).map((slot) => ({ slot, items: groups[slot] }));
}

function pickRandom(items) {
  return items[Math.floor(Math.random() * items.length)];
}

export function npcPickWeapons(weapons, weaponZones = 2) {
  const choices = [];
  for (const weapon of weapons) {
    if (isLegalWeaponLoadout([weapon], weaponZones)) choices.push([weapon]);
  }
  for (let first = 0; first < weapons.length; first++) {
    for (let second = first + 1; second < weapons.length; second++) {
      const pair = [weapons[first], weapons[second]];
      if (isLegalWeaponLoadout(pair, weaponZones)) choices.push(pair);
    }
  }
  return choices.length ? pickRandom(choices) : [];
}

// NPC: one random piece per armour slot, a legal weapon loadout, and other pieces on a coin flip.
export function npcPickEquipment(equipment, weaponZones = 2) {
  const picked = [];
  for (const { slot, items } of groupBySlot(equipment)) {
    if (SINGLE_SLOTS.includes(slot)) picked.push(items[Math.floor(Math.random() * items.length)]);
    else if (slot === 'weapon') picked.push(...npcPickWeapons(items, weaponZones));
    else picked.push(...items.filter(() => Math.random() < 0.5));
  }
  return picked;
}

export function choosePitchCards(hand, resourceCost) {
  if (resourceCost <= 0) return [];
  let best = null;
  const combinations = 1 << hand.length;
  for (let mask = 1; mask < combinations; mask++) {
    const cards = hand.filter((_, index) => mask & (1 << index));
    const value = cards.reduce((sum, card) => sum + (card.pitch || 0), 0);
    if (value < resourceCost) continue;
    const opportunityCost = cards.reduce((sum, card) =>
      sum + (card.attackAction ? (card.power || 0) + (card.cost || 0) * 0.25 : 0), 0);
    const score = (value - resourceCost) * 10 + opportunityCost;
    if (!best || score < best.score) best = { cards, score };
  }
  return best?.cards ?? null;
}

export function chooseNpcAttack(player, opponent, resources = 0) {
  const choices = player.hand
    .filter((card) => card.attackAction && Number.isInteger(card.cost) && Number.isFinite(card.power))
    .map((card) => {
      const pitchPlan = choosePitchCards(player.hand.filter((other) => other !== card), Math.max(0, card.cost - resources));
      if (!pitchPlan) return null;
      const lethal = (card.power || 0) >= opponent.life;
      const score = (lethal ? 1000 : 0) + (card.power || 0) - card.cost * 0.35;
      return { card, pitchPlan, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
  return choices[0] ?? null;
}

export function chooseNpcWeaponAttack(player, resources = 0, context = {}) {
  const choices = player.equipment
    .filter((weapon) => weapon.slot === 'weapon' && weapon.ability?.activation === 'attack')
    .map((weapon) => {
      const attack = evaluateWeaponAttack({ ...weapon, rules: weapon.ability }, {
        ...context,
        usedThisTurn: context.usedWeapons?.has(weapon.cardId),
      });
      if (!attack) return null;
      const pitchPlan = choosePitchCards(player.hand, Math.max(0, attack.cost - resources));
      if (!pitchPlan) return null;
      return { weapon, attack, pitchPlan };
    })
    .filter(Boolean)
    .sort((left, right) => right.attack.power - left.attack.power);
  return choices[0] ?? null;
}

export function chooseNpcDefenders(player, attackPower) {
  const lifeRatio = player.life / (player.hero.life || 1);
  const lethalBlock = attackPower - player.life + 1;
  const desiredDamage = lifeRatio > 0.65 ? 4 : lifeRatio > 0.35 ? 3 : 2;
  const targetDefense = lethalBlock > 0 ? lethalBlock : Math.max(0, attackPower - desiredDamage);
  if (targetDefense <= 0) return [];

  const candidates = [
    ...player.equipment.filter((card) => (card.defense || 0) > 0)
      .map((card) => ({ card, opportunityCost: 0.1 })),
    ...player.hand.filter((card) => (card.defense || 0) > 0)
      .map((card) => ({
        card,
        opportunityCost: card.attackAction ? (card.power || 0) * 0.6 + (card.cost || 0) * 0.2 : 0.4,
      })),
  ];
  let best = null;
  const combinations = 1 << candidates.length;
  for (let mask = 0; mask < combinations; mask++) {
    const selected = candidates.filter((_, index) => mask & (1 << index));
    const defense = selected.reduce((sum, entry) => sum + entry.card.defense, 0);
    const shortfall = Math.max(0, targetDefense - defense);
    const score = shortfall * 100 + selected.reduce((sum, entry) => sum + entry.opportunityCost, 0) +
      Math.max(0, defense - targetDefense) * 0.2;
    if (!best || score < best.score) best = { selected, score };
  }

  return best?.selected.map(({ card }) => card) ?? [];
}

export function chooseNpcReaction(player, kind, attackCost, currentPower, currentDefense, opponentLife, resources = 0) {
  const candidates = player.hand
    .filter((card) => kind === 'attack'
      ? card.attackReaction &&
        (card.name.toLowerCase() === 'pummel' || Number(card.combatRules?.attackPower) > 0 ||
          card.combatRules?.onHitDiscard) &&
        attackCost >= (Number(card.combatRules?.requiresAttackCost) ||
          (card.name.toLowerCase() === 'pummel' ? 2 : 0))
      : card.defenseReaction && Number.isInteger(card.cost))
    .map((card) => {
      const effect = Number(card.combatRules?.attackPower) ||
        (card.name.toLowerCase() === 'pummel' ? 4 : 0);
      const cost = Number.isInteger(card.cost) ? card.cost : 0;
      const defenseBonus = Number(card.combatRules?.defense) || card.defense || 0;
      const pitchPlan = choosePitchCards(player.hand.filter((other) => other !== card), Math.max(0, cost - resources));
      if (!pitchPlan) return null;
      const useful = kind === 'attack'
        ? currentPower + effect > opponentLife || effect > 0 || Boolean(card.combatRules?.onHitDiscard)
        : currentPower > currentDefense + defenseBonus;
      return useful ? { card, pitchPlan, effect } : null;
    })
    .filter(Boolean);
  return candidates[0] ?? null;
}
