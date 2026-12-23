const WEAPON_RULES = {
  'Sledge of Anvilheim': { activation: 'attack', cost: 3, power: 6, summary: 'Attack for 6; once per turn.' },
  "Titan's Fist": {
    activation: 'attack',
    cost: 2,
    power: 3,
    bonus: { condition: 'pitched-cost-at-least', value: 3, power: 1 },
    summary: 'Attack for 3; gets +1 if a cost-3-or-higher card was pitched this turn.',
  },
  'Talishar, the Lost Prince': {
    activation: 'attack', cost: 2, power: 4, rustCounter: true,
    summary: 'Attack for 4 and gain a rust counter; destroys itself at 3 rust counters.',
  },
  'Plasma Barrel Shot': {
    activation: 'steam-counter-attack', cost: 2, powerPerCounter: 1,
    summary: 'Load a steam counter for 2; remove one to attack, scaling with boosts this chain.',
  },
  'Mandible Claw': {
    activation: 'attack',
    cost: 2,
    power: 3,
    goAgainCondition: 'discarded-cost-at-least',
    conditionValue: 6,
    summary: 'Attack for 3; gains Go Again if a cost-6-or-higher card was discarded this turn.',
  },
  'Reaping Blade': {
    activation: 'attack', cost: 1, power: 3, preventsLifeGain: true,
    summary: 'Attack for 3; opponents with more life cannot gain life.',
  },
  'Mark of the Huntsman': {
    activation: 'attack', cost: 2, power: 1, goAgain: true, markOnHit: true,
    summary: 'Attack for 1 with Go Again; on hit, may destroy this to mark the hero.',
  },
  'Graphene Chelicera': {
    activation: 'attack',
    cost: 1,
    power: 1,
    goAgainCondition: 'attacking-marked-hero',
    requiresMarkedHero: true,
    summary: 'Stealth attack for 1; gains Go Again against a marked hero.',
  },
  'Death Dealer': {
    activation: 'arsenal-draw', cost: 1, goAgain: true,
    summary: 'Put an arrow from hand face-up into an empty arsenal, then draw; Go Again.',
  },
  Dawnblade: {
    activation: 'attack', cost: 1, power: 3, hitCounter: true,
    summary: 'Attack for 3; its second hit each turn adds a counter, cleared if it misses the turn.',
  },
  'Searing Emberblade': {
    activation: 'attack',
    cost: 2,
    power: 3,
    goAgainCondition: 'draconic-links-at-least',
    conditionValue: 2,
    summary: 'Attack for 3; gains Go Again with at least two Draconic chain links.',
  },
  'Crucible of Aetherweave': {
    activation: 'arcane-boost', cost: 1,
    summary: 'Once per turn, boost the next arcane-damage card by 1.',
  },
  'Cosmo, Scroll of Ancestral Tapestry': {
    activation: 'attack',
    cost: 1,
    power: 0,
    requiresAura: true,
    goAgainCondition: 'aura-attack-has-counter',
    summary: 'Auras gain base attack equal to Ward; aura attacks with counters gain Go Again.',
  },
  'Raydn, Duskbane': {
    activation: 'attack', cost: 0, power: 0, chargedBonus: 3,
    summary: 'Attack for 0; gets +3 if charged this turn.',
  },
  'Scorpio, Comet Tail': {
    activation: 'attack', cost: 1, power: 1, requiresLightningAttack: true, arcaneOnHit: 1,
    summary: 'Requires a Lightning attack; on hit, deals 1 arcane damage to the hero.',
  },
  'Star Fall': {
    activation: 'attack',
    cost: 1,
    power: 1,
    bonus: { condition: 'lightning-played', power: 1 },
    goAgainCondition: 'lightning-played',
    summary: 'Attack for 1; if a Lightning card was played this turn, gets +1 and Go Again.',
  },
};

const HERO_RULES = {
  'Bravo, Flattering Showman': {
    ability: 'arsenal-crush', activationCost: 2,
    summary: 'Flip an arsenal card face up; a Crush hit gains power, Dominate, and Go Again.',
  },
  Dash: {
    ability: 'start-mechanologist-item',
    summary: 'May begin with a Mechanologist item costing 2 or less in play.',
  },
  Iyslander: {
    ability: 'ice-instant-and-frostbite',
    summary: 'Off-turn blue non-attacks from arsenal may be instants; Ice cards played off-turn create Frostbite.',
  },
  Kayo: {
    ability: 'weapon-zone-and-high-cost-bonus',
    summary: 'Limited to one 1H weapon/off-hand; attacks gain power while a cost-6 card is outside the chain.',
  },
  Viserai: {
    ability: 'runechant-on-nonattack',
    summary: 'Playing a Runeblade card after a non-attack action this turn creates a Runechant.',
  },
  'Arakni, Web of Deceit': {
    ability: 'stealth-mark-and-chaos-agent',
    summary: 'Stealth attacks against marked heroes gain power and Go Again; end phase may change Chaos Agent.',
  },
  Azalea: {
    ability: 'reload-arsenal', goAgain: true,
    summary: 'Reload an arsenal card to the deck bottom, reveal a replacement, and grant it Dominate; Go Again.',
  },
  Dorinthea: {
    ability: 'repeat-weapon-hit',
    summary: 'The first weapon hit each turn may enable another attack with that weapon.',
  },
  Enigma: {
    ability: 'spectral-shield-discount-and-token', activationCost: 2,
    summary: 'First Spectral Shield attack each turn costs 1 less; create a shield with a +1 counter.',
  },
  Fai: {
    ability: 'phoenix-flame-recursion', activationCost: 3,
    summary: 'Starts with Phoenix Flame in graveyard; once per turn can return one to hand, discounted by Draconic links.',
  },
  'Blaze, Firemind': {
    ability: 'energy-counter-arcane',
    summary: 'Gains energy counters from cards seen; can spend them to play a Wizard non-attack for arcane damage.',
  },
  Boltyn: {
    ability: 'charge-bonus-and-soul-reaction',
    summary: 'Charged attacks gain power when defended by attacks; a soul reaction can grant Go Again.',
  },
  Briar: {
    ability: 'elemental-token-triggers',
    summary: 'First attack-action hit each turn creates Embodiment of Earth; second non-attack creates Lightning.',
  },
  'Gravy Bones': {
    ability: 'gold-draw-and-watery-grave',
    summary: 'Can destroy Gold to draw then discard; blue cards entering graveyard enable watery grave plays.',
  },
  'Lyath Goldmane': {
    ability: 'crowd-boo-and-cost-modifiers', activationCost: 2,
    summary: 'Rounds up halved base costs/pitch; boos boost defending actions and create Might.',
  },
};

export function getWeaponRules(name) {
  return WEAPON_RULES[name] ?? null;
}

export function getHeroRules(name) {
  return HERO_RULES[name] ?? null;
}

export function getCardAbility(name, typebox = '') {
  if (/\bHero\b/i.test(typebox)) return getHeroRules(name);
  if (/\bWeapon\b/i.test(typebox)) return getWeaponRules(name);
  return null;
}

export function isLegalWeaponLoadout(weapons, weaponZones = 2) {
  const offHands = weapons.filter((weapon) => weapon.offHand);
  if (offHands.length > 1) return false;
  const occupiedZones = weapons.reduce((sum, weapon) => sum + (weapon.grip === '2H' ? 2 : 1), 0);
  return occupiedZones <= weaponZones;
}

export function evaluateWeaponAttack(weapon, context = {}) {
  const rules = weapon.rules;
  if (!rules || rules.activation !== 'attack') return null;
  if (context.usedThisTurn) return null;
  if (rules.requiresMarkedHero && !context.targetMarked) return null;
  if (rules.requiresLightningAttack && !context.lightningAttack) return null;
  if (rules.requiresAura && !context.aura) return null;
  const conditionMet = (condition, value) => ({
    'pitched-cost-at-least': (context.pitchedCosts || []).some((cost) => cost >= value),
    'discarded-cost-at-least': (context.discardedCost || 0) >= value,
    'draconic-links-at-least': (context.draconicLinks || 0) >= value,
    'lightning-played': Boolean(context.lightningPlayed),
    'attacking-marked-hero': Boolean(context.targetMarked),
    'aura-attack-has-counter': Boolean(context.auraHasCounter),
  })[condition] || false;
  const bonus = rules.bonus && conditionMet(rules.bonus.condition, rules.bonus.value)
    ? rules.bonus.power
    : 0;
  const goAgain = rules.goAgain ||
    (rules.goAgainCondition ? conditionMet(rules.goAgainCondition, rules.conditionValue) : false);
  return {
    cost: rules.cost,
    power: (rules.power || 0) + bonus + (context.charged ? rules.chargedBonus || 0 : 0) +
      (context.powerBonus || 0),
    goAgain,
    weapon,
    weaponEffect: rules,
  };
}
